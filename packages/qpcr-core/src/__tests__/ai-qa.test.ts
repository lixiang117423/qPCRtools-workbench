import { beforeEach, describe, expect, it } from 'vitest';
import {
  AI_PROVIDER_PRESETS,
  AiPrivacyViolationError,
  answerLocalGroundedQuestion,
  askAiQuestion,
  assembleGroundedContext,
  buildModelListCandidates,
  buildOfflineModuleBrief,
  buildProjectDossier,
  buildRetrievedEvidence,
  buildSuggestedQuestions,
  calculateExpression,
  calculateStandardCurves,
  cleanBaseUrl,
  createDefaultAiSettings,
  createDemoWorkbenchProject,
  enrichAndSortModels,
  evaluateReferenceStability,
  extractJsonObject,
  fetchProviderModels,
  inferProtocol,
  inferWorkbenchActions,
  interpretModuleWithAi,
  maskApiKey,
  mergeAiSettingsUpdate,
  resetCatalogMemoryCache,
  resolveEffectiveProvider,
  runMiqeDiagnostics,
  serializeProject,
  stripThinkingTags,
  testProviderConnection,
  toPublicSettingsView,
  assertNoRawTracesOrSecrets,
  type AiHttpRequest,
  type AiHttpResponse,
  type AiHttpTransport,
  type QpcrAiWorkspaceInput,
} from '../index.js';

function buildWorkspaceInput(preset: 'rice_stress' | 'high_throughput_384'): QpcrAiWorkspaceInput {
  const project = createDemoWorkbenchProject(preset);
  const expressionPlate =
    project.plates.find((p) => p.id === project.activeExpressionPlateId) ??
    project.plates.find((p) => p.kind === 'expression') ??
    null;
  const standardCurvePlate =
    project.plates.find((p) => p.id === project.activeStandardCurvePlateId) ??
    project.plates.find((p) => p.kind === 'standard_curve') ??
    null;
  const standardCurves = standardCurvePlate
    ? calculateStandardCurves(standardCurvePlate.wells, project.standardCurveConfig)
    : [];
  const expressionResult = expressionPlate
    ? calculateExpression(expressionPlate.wells, project.analysisConfig, project.geneLibrary)
    : null;
  const refStability = expressionPlate
    ? evaluateReferenceStability(expressionPlate.wells, project.geneLibrary)
    : null;
  const diagnostics = runMiqeDiagnostics({
    expressionPlate,
    standardCurvePlate,
    standardCurves,
    analysisConfig: project.analysisConfig,
    expressionResult,
  });

  return {
    project,
    expressionPlate,
    standardCurvePlate,
    standardCurves,
    expressionResult,
    refStability,
    kineticsReport: null,
    diagnostics,
  };
}

describe('AI Providers, Catalog & Privacy Guardrails', () => {
  beforeEach(() => {
    resetCatalogMemoryCache();
  });

  it('registers all 16 GeneKin-aligned provider presets and infers protocols accurately', () => {
    expect(AI_PROVIDER_PRESETS).toHaveLength(16);
    expect(inferProtocol('anthropic', 'https://api.anthropic.com/v1')).toBe('anthropic');
    expect(inferProtocol('gemini', 'https://generativelanguage.googleapis.com/v1beta/openai')).toBe(
      'openai_compatible'
    );
    expect(inferProtocol('gemini', 'https://generativelanguage.googleapis.com/v1beta')).toBe('gemini');
    expect(inferProtocol('deepseek', 'https://api.deepseek.com/v1')).toBe('openai_compatible');
    expect(maskApiKey('sk-1234567890abcdef')).toBe('sk-1...cdef');
    expect(maskApiKey('short')).toBe('sh***rt');
    expect(maskApiKey('')).toBe('');
  });

  it('merges settings safely without leaking raw API keys in public views or .qpcrproj', () => {
    const base = createDefaultAiSettings();
    const updated = mergeAiSettingsUpdate(base, {
      activeProvider: 'deepseek',
      temperature: 0.3,
      providers: {
        deepseek: {
          baseUrl: 'https://api.deepseek.com/v1',
          model: 'deepseek-flash',
          apiKey: 'sk-secret-test-key-1234567890',
        },
      },
    });

    // 留空 apiKey 再次保存应保留原密钥
    const kept = mergeAiSettingsUpdate(updated, {
      providers: { deepseek: { model: 'deepseek-chat' } },
    });
    expect(kept.providers.deepseek.apiKey).toBe('sk-secret-test-key-1234567890');
    expect(kept.providers.deepseek.model).toBe('deepseek-chat');

    const pub = toPublicSettingsView(kept);
    expect(pub.configured).toBe(true);
    expect(pub.providers.deepseek.hasApiKey).toBe(true);
    expect(pub.providers.deepseek.maskedApiKey).toBe('sk-s...7890');
    expect(JSON.stringify(pub)).not.toContain('sk-secret-test-key-1234567890');

    // clearApiKey 显式清除
    const cleared = mergeAiSettingsUpdate(kept, {
      providers: { deepseek: { clearApiKey: true } },
    });
    expect(cleared.providers.deepseek.apiKey).toBe('');
    expect(toPublicSettingsView(cleared).configured).toBe(false);

    // 确认 .qpcrproj 序列化不含任何 AI 凭据字段
    const projJson = serializeProject(createDemoWorkbenchProject('rice_stress'));
    expect(projJson).not.toContain('apiKey');
    expect(projJson).not.toContain('sk-secret');
  });

  it('cleans URLs, builds Magpie-style probe candidates, filters non-chat models and sorts by release date', () => {
    expect(cleanBaseUrl('https://api.deepseek.com/v1/chat/completions/')).toBe(
      'https://api.deepseek.com/v1'
    );
    expect(cleanBaseUrl('https://api.anthropic.com/v1/messages')).toBe('https://api.anthropic.com/v1');

    const geminiCands = buildModelListCandidates(
      'https://generativelanguage.googleapis.com/v1beta/openai',
      'openai_compatible',
      'gemini'
    );
    expect(geminiCands[0]).toEqual({
      url: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000',
      mode: 'gemini_native',
    });
    expect(geminiCands[1]?.mode).toBe('openai');

    const anthCands = buildModelListCandidates('https://api.anthropic.com', 'anthropic', 'anthropic');
    expect(anthCands[0]?.url).toBe('https://api.anthropic.com/v1/models?limit=1000');

    const ollamaCands = buildModelListCandidates('http://127.0.0.1:11434/v1', 'openai_compatible', 'ollama');
    expect(ollamaCands.some((c) => c.mode === 'ollama' && c.url.endsWith('/api/tags'))).toBe(true);

    const catalogIndex = new Map([
      ['gpt-5.4', { name: 'GPT-5.4', releaseDate: '2026-08-01' }],
      ['gpt-4.1-mini', { name: 'GPT-4.1 Mini', releaseDate: '2025-04-14' }],
    ]);
    const sorted = enrichAndSortModels(
      [
        { id: 'text-embedding-3-large', name: '', releaseDate: '' },
        { id: 'whisper-1', name: '', releaseDate: '' },
        { id: 'dall-e-3', name: '', releaseDate: '' },
        { id: 'gpt-4.1-mini', name: '', releaseDate: '' },
        { id: 'gpt-5.4', name: '', releaseDate: '' },
      ],
      { recommended: ['gpt-4.1-mini'], catalogIndex, filterNonChat: true }
    );
    expect(sorted.map((m) => m.id)).toEqual(['gpt-5.4', 'gpt-4.1-mini']);
    expect(sorted[0].name).toBe('GPT-5.4');
  });

  it('strips closed and truncated <think> blocks and extracts fenced JSON reliably', () => {
    expect(stripThinkingTags('<think>internal reasoning</think>\nFinal answer')).toBe('Final answer');
    expect(stripThinkingTags('Prefix <think>truncated without closing tag')).toBe('Prefix');
    expect(
      extractJsonObject('<think>step</think>\n```json\n{"summary":"ok","keyFindings":["a"]}\n```')
    ).toEqual({ summary: 'ok', keyFindings: ['a'] });
  });

  it('blocks raw fluorescence traces and API keys via privacy guardrail', () => {
    expect(() =>
      assertNoRawTracesOrSecrets({ well: 'A01', amplificationCurve: { cycles: [1, 2], fluorescence: [10, 20] } })
    ).toThrow(AiPrivacyViolationError);
    expect(() =>
      assertNoRawTracesOrSecrets({ meltCurve: { temperatures: [65], fluorescence: [100] } })
    ).toThrow(AiPrivacyViolationError);
    expect(() =>
      assertNoRawTracesOrSecrets({ note: 'leaked sk-ant-abcdefghijklmnopqrstuvwxyz123456' })
    ).toThrow(AiPrivacyViolationError);
    expect(() =>
      assertNoRawTracesOrSecrets({ gene: 'OsPR1a', foldChange: 12.34, adjP: 0.0012 })
    ).not.toThrow();
  });
});

describe('Grounded qPCR Dossier & Local Zero-Hallucination QA Engine', () => {
  it('assembles accurate grounded dossier on rice_stress and high_throughput_384 demos with zero raw traces', () => {
    const rice = buildWorkspaceInput('rice_stress');
    const dossier = buildProjectDossier(rice, 'strict_summary');
    const ctx = assembleGroundedContext(rice, 'expression', 'strict_summary');

    expect(() => assertNoRawTracesOrSecrets(dossier)).not.toThrow();
    expect(ctx.citations.length).toBeGreaterThanOrEqual(4);
    expect(Array.isArray(dossier.standardCurves)).toBe(true);
    expect((dossier.standardCurves as unknown[]).length).toBe(rice.standardCurves.length);
    expect(dossier.refStability).toBeTruthy();

    const ht384 = buildWorkspaceInput('high_throughput_384');
    const dossier384 = buildProjectDossier(ht384, 'strict_summary');
    expect((dossier384.plateSummary as Record<string, unknown>).format).toBe(384);
  });

  it('answers 8+ bilingual qPCR questions locally with verified numbers and natural-language actions', () => {
    const rice = buildWorkspaceInput('rice_stress');
    const ctx = assembleGroundedContext(rice, 'expression', 'strict_summary');
    const firstGene = rice.expressionResult?.summary[0]?.gene ?? 'OsPR1a';

    const questions: Array<{ q: string; lang: 'zh' | 'en'; expectSubstr: string }> = [
      { q: '本次工程一共有多少个基因和分组？', lang: 'zh', expectSubstr: '孔板规模' },
      { q: '哪些基因表达变化最显著？', lang: 'zh', expectSubstr: '相对表达量' },
      { q: `请详细说明基因 ${firstGene} 的表达量`, lang: 'zh', expectSubstr: firstGene },
      { q: 'A01 孔位的 Cq 值是多少？', lang: 'zh', expectSubstr: 'A01' },
      { q: '推荐哪组内参基因？geNorm M 值是多少？', lang: 'zh', expectSubstr: 'geNorm M' },
      { q: '标准曲线扩增效率和 R² 合格吗？', lang: 'zh', expectSubstr: '扩增效率' },
      { q: '当前数据有哪些 MIQE 2.0 质控问题？', lang: 'zh', expectSubstr: 'MIQE 2.0' },
      { q: 'What statistical test and assumption checks were used?', lang: 'en', expectSubstr: 'Statistical Method' },
    ];

    for (const item of questions) {
      const retrieved = buildRetrievedEvidence(item.q, rice, ctx);
      const ans = answerLocalGroundedQuestion(item.q, rice, ctx, retrieved, item.lang);
      expect(ans.trim().length).toBeGreaterThan(20);
      expect(ans).toContain(item.expectSubstr);
    }

    const actions = inferWorkbenchActions('请切换为 SuperPlot 并使用 Nature 配色，统计方法改为 Wilcoxon 并用 BH 校正', rice);
    expect(actions).toEqual([
      { tool: 'update_chart_style', patch: { chartType: 'superplot', palette: 'nature' } },
      { tool: 'update_analysis_config', patch: { statMethod: 'wilcoxon', pAdjustMethod: 'bh' } },
    ]);

    const suggestions = buildSuggestedQuestions(rice, 'zh');
    expect(suggestions).toHaveLength(4);
  });

  it('generates offline module briefs across scopes', () => {
    const rice = buildWorkspaceInput('rice_stress');
    for (const scope of ['plate', 'standard_curve', 'ref_genes', 'expression', 'kinetics'] as const) {
      const brief = buildOfflineModuleBrief(rice, scope, 'zh');
      expect(brief.mode).toBe('offline_deterministic_fallback');
      expect(brief.summary.length).toBeGreaterThan(10);
      expect(brief.citations.length).toBeGreaterThan(0);
    }
  });
});

describe('Live Multi-Protocol LLM Client, Model Discovery & Graceful Fallback', () => {
  beforeEach(() => {
    resetCatalogMemoryCache();
  });

  it('handles OpenAI-compatible empty-content retry, <think> stripping, and workbench_action extraction', async () => {
    const rice = buildWorkspaceInput('rice_stress');
    let callCount = 0;
    const mockTransport: AiHttpTransport = async (req: AiHttpRequest): Promise<AiHttpResponse> => {
      callCount += 1;
      expect(req.url).toBe('https://api.deepseek.com/v1/chat/completions');
      if (callCount === 1) {
        return { status: 200, ok: true, body: JSON.stringify({ choices: [{ message: { content: null } }] }) };
      }
      return {
        status: 200,
        ok: true,
        body: JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '<think>check data</think>\n**Done**: Switched to SuperPlot with Nature palette.\n```workbench_action\n{"chartStyle":{"chartType":"superplot","palette":"nature"}}\n```',
              },
            },
          ],
        }),
      };
    };

    const provider = resolveEffectiveProvider(
      mergeAiSettingsUpdate(createDefaultAiSettings(), {
        activeProvider: 'deepseek',
        providers: { deepseek: { apiKey: 'sk-live-mock-key-0001', model: 'deepseek-flash' } },
      })
    );
    const resp = await askAiQuestion(
      rice,
      { question: 'Please summarize and switch to SuperPlot', language: 'en' },
      provider,
      mockTransport
    );

    expect(callCount).toBe(2);
    expect(resp.mode).toBe('live_llm');
    expect(resp.answer).toBe('**Done**: Switched to SuperPlot with Nature palette.');
    expect(resp.answer).not.toContain('<think>');
    expect(resp.answer).not.toContain('workbench_action');
    expect(resp.toolActions).toEqual([
      { tool: 'update_chart_style', patch: { chartType: 'superplot', palette: 'nature' } },
    ]);
  });

  it('dispatches Anthropic native and Gemini native protocols and falls back cleanly on HTTP 500', async () => {
    const rice = buildWorkspaceInput('rice_stress');
    const seenUrls: string[] = [];

    const anthropicTransport: AiHttpTransport = async (req) => {
      seenUrls.push(req.url);
      expect(req.headers?.['x-api-key']).toBe('sk-ant-mock-0001');
      return {
        status: 200,
        ok: true,
        body: JSON.stringify({ content: [{ type: 'text', text: 'OK' }] }),
      };
    };
    const anthRes = await testProviderConnection(
      {
        providerName: 'anthropic',
        protocol: 'anthropic',
        baseUrl: 'https://api.anthropic.com/v1',
        model: 'claude-sonnet-5-5',
        apiKey: 'sk-ant-mock-0001',
        temperature: 0.2,
        privacyPolicy: 'strict_summary',
      },
      anthropicTransport
    );
    expect(anthRes.ok).toBe(true);
    expect(seenUrls[0]).toBe('https://api.anthropic.com/v1/messages');

    const geminiTransport: AiHttpTransport = async (req) => {
      seenUrls.push(req.url);
      return {
        status: 200,
        ok: true,
        body: JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: '{"summary":"Gemini brief ok","keyFindings":["Finding 1"],"priorityGenes":[],"limitations":["Lim 1"]}',
                  },
                ],
              },
            },
          ],
        }),
      };
    };
    const gemBrief = await interpretModuleWithAi(
      rice,
      { scope: 'expression', language: 'en' },
      {
        providerName: 'gemini',
        protocol: 'gemini',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        model: 'gemini-helium',
        apiKey: 'AIzaMockKey123',
        temperature: 0.2,
        privacyPolicy: 'strict_summary',
      },
      geminiTransport
    );
    expect(gemBrief.mode).toBe('live_llm');
    expect(gemBrief.summary).toBe('Gemini brief ok');
    expect(seenUrls[1]).toContain('/models/gemini-helium:generateContent');

    // HTTP 500 自动降级本地零幻觉引擎（绝不返回空白气泡）
    const failingTransport: AiHttpTransport = async () => ({
      status: 500,
      ok: false,
      body: 'Upstream error',
    });
    const fallbackResp = await askAiQuestion(
      rice,
      { question: '推荐哪个内参基因？', language: 'zh' },
      {
        providerName: 'deepseek',
        protocol: 'openai_compatible',
        baseUrl: 'https://api.deepseek.com/v1',
        model: 'deepseek-flash',
        apiKey: 'sk-live-mock-key-0001',
        temperature: 0.2,
        privacyPolicy: 'strict_summary',
      },
      failingTransport
    );
    expect(fallbackResp.mode).toBe('local_grounded_qa');
    expect(fallbackResp.warning).toContain('HTTP 500');
    expect(fallbackResp.answer).toContain('geNorm M');
  });

  it('supports Gemini pageToken pagination, Anthropic dual-auth fallback, and models.dev catalog fallback', async () => {
    const geminiTransport: AiHttpTransport = async (req) => {
      if (req.url.includes('models.dev')) {
        return {
          status: 200,
          ok: true,
          body: JSON.stringify({
            google: {
              models: {
                'gemini-helium': { name: 'Gemini Helium', release_date: '2026-11-01' },
                'gemini-2.5-flash': { name: 'Gemini 2.5 Flash', release_date: '2025-06-01' },
              },
            },
          }),
        };
      }
      if (!req.url.includes('pageToken=')) {
        return {
          status: 200,
          ok: true,
          body: JSON.stringify({
            models: [
              {
                name: 'models/gemini-2.5-flash',
                displayName: 'Gemini 2.5 Flash',
                supportedGenerationMethods: ['generateContent'],
              },
              {
                name: 'models/text-embedding-004',
                displayName: 'Embedding',
                supportedGenerationMethods: ['embedContent'],
              },
            ],
            nextPageToken: 'p2',
          }),
        };
      }
      return {
        status: 200,
        ok: true,
        body: JSON.stringify({
          models: [
            {
              name: 'models/gemini-helium',
              displayName: 'Gemini Helium',
              supportedGenerationMethods: ['generateContent'],
            },
          ],
        }),
      };
    };

    const gemModels = await fetchProviderModels(
      {
        providerName: 'gemini',
        protocol: 'openai_compatible',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
        model: '',
        apiKey: 'AIzaMockKey123',
        temperature: 0.2,
        privacyPolicy: 'strict_summary',
      },
      geminiTransport
    );
    expect(gemModels.ok).toBe(true);
    expect(gemModels.source).toBe('live_api');
    expect(gemModels.models).toEqual(['gemini-helium', 'gemini-2.5-flash']);

    // Anthropic 401 -> Bearer 双鉴权降级 + has_more 分页
    resetCatalogMemoryCache();
    let anthAuthFallbackUsed = false;
    const anthTransport: AiHttpTransport = async (req) => {
      if (req.url.includes('models.dev')) return { status: 500, ok: false, body: '' };
      if (req.headers?.['x-api-key']) return { status: 401, ok: false, body: 'use bearer' };
      anthAuthFallbackUsed = true;
      if (!req.url.includes('after_id=')) {
        return {
          status: 200,
          ok: true,
          body: JSON.stringify({
            data: [{ id: 'claude-sonnet-5-5', display_name: 'Claude Sonnet 5.5' }],
            has_more: true,
            last_id: 'claude-sonnet-5-5',
          }),
        };
      }
      return {
        status: 200,
        ok: true,
        body: JSON.stringify({
          data: [{ id: 'claude-haiku-5-5', display_name: 'Claude Haiku 5.5' }],
          has_more: false,
        }),
      };
    };

    const anthModels = await fetchProviderModels(
      {
        providerName: 'anthropic',
        protocol: 'anthropic',
        baseUrl: 'https://api.anthropic.com/v1',
        model: '',
        apiKey: 'sk-ant-mock-0001',
        temperature: 0.2,
        privacyPolicy: 'strict_summary',
      },
      anthTransport
    );
    expect(anthAuthFallbackUsed).toBe(true);
    expect(anthModels.ok).toBe(true);
    expect(anthModels.models).toContain('claude-sonnet-5-5');
    expect(anthModels.models).toContain('claude-haiku-5-5');
  });
});
