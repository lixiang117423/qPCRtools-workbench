#!/usr/bin/env node
import { DEMO_PRESET_CATALOG } from '@qpcrtools/core';
import { startMcpStdioServer, type McpResourceDefinition } from './protocol.js';
import { executeMcpTool, MCP_TOOLS } from './tools.js';

const RESOURCES: McpResourceDefinition[] = [
  {
    uri: 'qpcr://presets',
    name: 'Built-in Demo Presets',
    description: 'Catalog of built-in 96-well and 384-well qPCR demo projects',
    mimeType: 'application/json',
  },
  {
    uri: 'qpcr://methods',
    name: 'MIQE 2.0 Quantification & Statistical Methods',
    description: 'Supported quantification models, statistical tests, and normalization options',
    mimeType: 'application/json',
  },
  {
    uri: 'qpcr://schema/well',
    name: 'WellRecord Schema',
    description: 'Field specification for per-well qPCR metadata and raw curve payloads',
    mimeType: 'application/json',
  },
];

async function readResource(uri: string): Promise<{ mimeType: string; text: string }> {
  if (uri === 'qpcr://presets') {
    return {
      mimeType: 'application/json',
      text: JSON.stringify(DEMO_PRESET_CATALOG, null, 2),
    };
  }
  if (uri === 'qpcr://methods') {
    return {
      mimeType: 'application/json',
      text: JSON.stringify(
        {
          quantMethods: [
            'delta_delta_ct',
            'pfaffl',
            'qbase_cnrq',
            'common_base_wdct',
            'rqpcr',
            'delta_ct',
            'standard_curve_abs',
          ],
          statMethods: [
            'welch_t',
            'student_t',
            'paired_t',
            'wilcoxon',
            'anova_tukey',
            'anova_dunnett',
            'kruskal_dunn',
            'ancova',
          ],
          multifactorModels: ['two_way_anova_type2 (via factor2)', 'random_intercept_reml_lmm (via blockId)'],
          arrayNormalization: ['reference_genes', 'global_mean', 'quantile', 'rank_invariant'],
          undeterminedPolicies: ['omit', 'cap_cycles', 'mnar_mi'],
        },
        null,
        2
      ),
    };
  }
  if (uri === 'qpcr://schema/well') {
    return {
      mimeType: 'application/json',
      text: JSON.stringify(
        {
          well: 'Canonical zero-padded well ID, e.g. A01..H12 or P24',
          gene: 'Target or reference gene name',
          group: 'Primary experimental condition / treatment group',
          bioRep: 'Biological replicate identifier (string)',
          techRep: 'Technical replicate identifier (string)',
          sampleName: 'Optional sample label',
          role: 'unknown | standard | ntc | no_rt | positive_ctrl | irc | empty',
          cq: 'Numeric Cq / Ct value or null for Undetermined',
          concentration: 'Standard curve concentration / copy number (when role=standard)',
          factor2: 'Optional secondary factor for 2-Way Factorial ANOVA',
          blockId: 'Optional random block/batch/subject ID for REML LMM',
        },
        null,
        2
      ),
    };
  }
  throw new Error(`Unknown resource URI: ${uri}`);
}

startMcpStdioServer({
  name: 'qpcrtools-mcp',
  version: '2.4.0',
  tools: MCP_TOOLS,
  resources: RESOURCES,
  callTool: executeMcpTool,
  readResource,
});
