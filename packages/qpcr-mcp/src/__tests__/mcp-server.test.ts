import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(import.meta.dirname, '../../../..');
const serverScript = path.join(repoRoot, 'packages/qpcr-mcp/dist/server.js');
const scratchDir = path.join(repoRoot, 'packages/qpcr-mcp/.test-artifacts');

class McpTestClient {
  private proc = spawn(process.execPath, [serverScript], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  private pending = new Map<number, (msg: Record<string, unknown>) => void>();
  private nextId = 1;

  constructor() {
    const rl = readline.createInterface({ input: this.proc.stdout });
    rl.on('line', (line) => {
      if (!line.trim()) return;
      const msg = JSON.parse(line) as Record<string, unknown>;
      const id = msg.id as number | undefined;
      if (id !== undefined && this.pending.has(id)) {
        const resolve = this.pending.get(id)!;
        this.pending.delete(id);
        resolve(msg);
      }
    });
  }

  request(method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${method}`)), 10000);
      this.pending.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
      this.proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  }

  notify(method: string, params?: Record<string, unknown>): void {
    this.proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
  }

  close(): void {
    this.proc.stdin.end();
    this.proc.kill();
  }
}

describe('@qpcrtools/mcp stdio JSON-RPC 2.0 server', () => {
  it('completes initialize, tools/list, resources/read, and full raw-Cq -> edit -> quantify -> export pipeline', async () => {
    expect(fs.existsSync(serverScript)).toBe(true);
    fs.mkdirSync(scratchDir, { recursive: true });
    const projPath = path.join(scratchDir, 'mcp_e2e_test.qpcrproj');
    const htmlPath = path.join(scratchDir, 'mcp_e2e_report.html');

    const client = new McpTestClient();
    try {
      const init = await client.request('initialize', {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'vitest-mcp-client', version: '1.0.0' },
      });
      const initRes = init.result as Record<string, unknown>;
      expect((initRes.serverInfo as Record<string, string>).name).toBe('qpcrtools-mcp');
      client.notify('notifications/initialized');

      const toolsResp = await client.request('tools/list');
      const tools = ((toolsResp.result as Record<string, unknown>).tools as Array<{ name: string }>);
      expect(tools.map((t) => t.name)).toContain('qpcr_parse_plate');
      expect(tools.map((t) => t.name)).toContain('qpcr_edit_wells');
      expect(tools.map((t) => t.name)).toContain('qpcr_quantify_expression');
      expect(tools).toHaveLength(8);

      const resList = await client.request('resources/list');
      expect(((resList.result as Record<string, unknown>).resources as unknown[]).length).toBe(3);

      const resRead = await client.request('resources/read', { uri: 'qpcr://methods' });
      const resContents = (resRead.result as Record<string, unknown>).contents as Array<{ text: string }>;
      expect(resContents[0].text).toContain('delta_delta_ct');

      // 1. Parse raw Cq-only CSV into a new .qpcrproj
      const rawCsv = [
        'Position,Cq',
        'A01,18.2', 'A02,18.3', 'A03,18.1', 'A04,18.25', 'A05,18.22', 'A06,18.28',
        'A07,18.18', 'A08,18.24', 'A09,18.19', 'A10,18.21', 'A11,18.27', 'A12,18.20',
        'B01,24.1', 'B02,24.2', 'B03,24.0', 'B04,24.15', 'B05,24.05', 'B06,24.25',
        'B07,21.1', 'B08,21.2', 'B09,21.0', 'B10,21.15', 'B11,21.05', 'B12,21.25',
      ].join('\n');

      const parseCall = await client.request('tools/call', {
        name: 'qpcr_parse_plate',
        arguments: { content: rawCsv, plateName: 'MCP_Raw_Plate', outputProjectPath: projPath },
      });
      const parseData = JSON.parse(((parseCall.result as { content: Array<{ text: string }> }).content[0].text));
      expect(parseData.wellCount).toBe(24);
      expect(fs.existsSync(projPath)).toBe(true);

      // 2. Edit wells using autoReplicateSeries
      for (const [range, gene, group] of [
        ['A01:A06', 'Actin', 'Ctrl'],
        ['A07:A12', 'Actin', 'Treated'],
        ['B01:B06', 'OsPR1', 'Ctrl'],
        ['B07:B12', 'OsPR1', 'Treated'],
      ]) {
        const editCall = await client.request('tools/call', {
          name: 'qpcr_edit_wells',
          arguments: {
            projectPath: projPath,
            range,
            autoReplicateSeries: { startBioRep: 1, techRepsPerBioRep: 2, gene, group },
          },
        });
        expect((editCall.result as { isError: boolean }).isError).toBe(false);
      }

      // 3. Quantify expression
      const quantCall = await client.request('tools/call', {
        name: 'qpcr_quantify_expression',
        arguments: {
          projectPath: projPath,
          analysisConfig: {
            method: 'delta_delta_ct',
            referenceGenes: ['Actin'],
            controlGroup: 'Ctrl',
            statMethod: 'welch_t',
            statScale: 'log2_dct',
          },
          saveConfigToProject: true,
        },
      });
      const quantData = JSON.parse(((quantCall.result as { content: Array<{ text: string }> }).content[0].text));
      const trtSummary = quantData.expressionResult.summary.find(
        (r: { gene: string; group: string }) => r.gene === 'OsPR1' && r.group === 'Treated'
      );
      expect(trtSummary.mean).toBeGreaterThan(7);
      expect(trtSummary.adjustedPValue).toBeLessThan(0.01);

      // 4. Design planner
      const designCall = await client.request('tools/call', {
        name: 'qpcr_design_planner',
        arguments: {
          poisson: { meanCopies: 10, efficiency: 1.0, nTechReps: 3 },
          power: { targetLog2Fc: 1.0, bioSdLog2: 0.5, alpha: 0.05, targetPower: 0.8 },
        },
      });
      const designData = JSON.parse(((designCall.result as { content: Array<{ text: string }> }).content[0].text));
      expect(designData.power.nPerGroup).toBe(6);

      // 5. Export HTML report
      const exportCall = await client.request('tools/call', {
        name: 'qpcr_export_report',
        arguments: { projectPath: projPath, format: 'html', outputPath: htmlPath },
      });
      const exportData = JSON.parse(((exportCall.result as { content: Array<{ text: string }> }).content[0].text));
      expect(exportData.bytes).toBeGreaterThan(1000);
      expect(fs.existsSync(htmlPath)).toBe(true);
    } finally {
      client.close();
    }
  });
});
