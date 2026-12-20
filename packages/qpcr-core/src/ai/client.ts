import {
  buildCatalogIndex,
  buildModelListCandidates,
  cleanBaseUrl,
  enrichAndSortModels,
  getCatalogModelsForProvider,
  loadModelsDevCatalog,
  normalizeModelId,
} from './catalog.js';
import { getProviderPreset, inferProtocol, providerHasCredentials } from './providers.js';
import type {
  AiChatMessage,
  AiHttpTransport,
  AiLanguage,
  AiModelListResponse,
  AiModelOption,
  AiProviderConfig,
  AiTestConnectionResponse,
  ModelsDevCacheAdapter,
  ProviderProtocol,
} from './types.js';

export class AiPrivacyViolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AiPrivacyViolationError';
  }
}

export class AiHttpStatusError extends Error {
  readonly status: number;
  readonly responseBody: string;

  constructor(status: number, responseBody: string) {
    super(`HTTP ${status}: ${responseBody.slice(0, 200).trim()}`);
    this.name = 'AiHttpStatusError';
    this.status = status;
    this.responseBody = responseBody;
  }
}

const FORBIDDEN_KEYS = new Set([
  'amplificationCurve',
  'meltCurve',
  'correctedFluorescence',
  'apiKey',
  'api_key',
]);

const SECRET_PREFIX_RE = /\b(?:sk-ant-[A-Za-z0-9_-]{16,}|sk-or-v1-[A-Za-z0-9]{16,}|sk-[A-Za-z0-9_-]{24,}|AIza[0-9A-Za-z_-]{28,}|gsk_[A-Za-z0-9]{20,}|xai-[A-Za-z0-9]{20,})\b/;

/** 隐私护栏：递归审计发往外部 LLM 的载荷，严禁包含原始荧光曲线向量或 API 密钥 */
export function assertNoRawTracesOrSecrets(payload: unknown): void {
  const visit = (node: unknown, path: string): void => {
    if (node === null || node === undefined) return;
    if (typeof node === 'string') {
      if (SECRET_PREFIX_RE.test(node)) {
        throw new AiPrivacyViolationError(`Detected potential API key secret in outbound payload at ${path}`);
      }
      return;
    }
    if (Array.isArray(node)) {
      // 拦截长数值荧光向量（如 >= 30 个浮点数组成的原始扩增/熔解曲线）
      if (
        node.length >= 30 &&
        node.every((x) => typeof x === 'number') &&
        /(fluorescence|cycles|temperatures|trace|curve)/i.test(path)
      ) {
        throw new AiPrivacyViolationError(`Detected raw fluorescence numeric vector at ${path}`);
      }
      for (let i = 0; i < node.length; i += 1) {
        visit(node[i], `${path}[${i}]`);
      }
      return;
    }
    if (typeof node === 'object') {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        if (FORBIDDEN_KEYS.has(k)) {
          throw new AiPrivacyViolationError(`Forbidden field "${k}" blocked by privacy guardrail at ${path}.${k}`);
        }
        visit(v, `${path}.${k}`);
      }
    }
  };
  visit(payload, '$');
}

/** 剥离推理模型输出的 <think>...</think>（含被 max_tokens 截断的未闭合 <think> 块） */
export function stripThinkingTags(rawText: string): string {
  let text = rawText.replace(/<think>[\s\S]*?<\/think>/g, '');
  const openIdx = text.indexOf('<think>');
  if (openIdx !== -1) {
    text = text.slice(0, openIdx);
  }
  return text.trim();
}

/** 容错解析模型返回的 JSON 对象（自动剥离 <think> 与 ```json 代码围栏） */
export function extractJsonObject(rawText: string): Record<string, unknown> {
  let text = stripThinkingTags(rawText);
  const fence = text.match(/```(?:json)?\s*(\{[\s\S]*\})\s*```/);
  if (fence) {
    text = fence[1].trim();
  }
  try {
    const parsed = JSON.parse(text) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // 尝试提取最外层花括号子串
  }
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start !== -1 && end > start) {
    const parsed = JSON.parse(text.slice(start, end + 1)) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  }
  throw new Error('LLM response did not contain a valid JSON object.');
}

/** 多协议统一 LLM 客户端（OpenAI 兼容 / Anthropic 原生 / Google Gemini 原生） */
export class AiLlmClient {
  readonly config: AiProviderConfig;
  readonly protocol: ProviderProtocol;
  private readonly transport: AiHttpTransport;

  constructor(config: AiProviderConfig, transport: AiHttpTransport) {
    this.config = config;
    this.protocol = inferProtocol(config.providerName, config.baseUrl, config.protocol);
    this.transport = transport;
  }

  async chatText(
    systemPrompt: string,
    messages: AiChatMessage[],
    options?: { expectJson?: boolean; timeoutMs?: number }
  ): Promise<string> {
    const expectJson = options?.expectJson ?? false;
    const timeoutMs = options?.timeoutMs ?? 60_000;
    assertNoRawTracesOrSecrets({ system: systemPrompt, messages });

    if (this.protocol === 'anthropic') {
      return this.callAnthropic(systemPrompt, messages, timeoutMs);
    }
    if (this.protocol === 'gemini') {
      return this.callGeminiNative(systemPrompt, messages, expectJson, timeoutMs);
    }
    return this.callOpenAiCompatible(systemPrompt, messages, expectJson, timeoutMs);
  }

  async chatJson(systemPrompt: string, userPrompt: string, timeoutMs = 60_000): Promise<Record<string, unknown>> {
    const messages: AiChatMessage[] = [{ role: 'user', content: userPrompt }];
    const raw = await this.chatText(systemPrompt, messages, { expectJson: true, timeoutMs });
    try {
      return extractJsonObject(raw);
    } catch {
      // 思考型模型在强制 json_object 下偶发空输出或截断，自动降级重发一次
      const rawRetry = await this.chatText(systemPrompt, messages, { expectJson: false, timeoutMs });
      return extractJsonObject(rawRetry);
    }
  }

  private async callOpenAiCompatible(
    systemPrompt: string,
    messages: AiChatMessage[],
    expectJson: boolean,
    timeoutMs: number
  ): Promise<string> {
    const base = this.config.baseUrl.trim().replace(/\/+$/, '');
    const endpoint = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.config.apiKey.trim()) {
      headers.Authorization = `Bearer ${this.config.apiKey.trim()}`;
    }
    if (base.toLowerCase().includes('openrouter.ai')) {
      headers['HTTP-Referer'] = 'https://qpcrtools.local';
      headers['X-Title'] = 'qPCRtools Workbench';
    }

    const lowModel = this.config.model.toLowerCase();
    const bodyObj: Record<string, unknown> = {
      model: this.config.model,
      messages: [{ role: 'system', content: systemPrompt }, ...messages],
    };
    const isReasoningModel = ['o1-', 'o3-', 'o4-', 'reasoner'].some((tag) => lowModel.includes(tag));
    if (!isReasoningModel) {
      bodyObj.temperature = this.config.temperature;
    }
    if (expectJson && !lowModel.includes('reasoner')) {
      bodyObj.response_format = { type: 'json_object' };
    }

    let resp = await this.transport({
      url: endpoint,
      method: 'POST',
      headers,
      body: JSON.stringify(bodyObj),
      timeoutMs,
    });
    if (resp.status === 400 && 'response_format' in bodyObj) {
      delete bodyObj.response_format;
      resp = await this.transport({
        url: endpoint,
        method: 'POST',
        headers,
        body: JSON.stringify(bodyObj),
        timeoutMs,
      });
    }
    if (!resp.ok) {
      throw new AiHttpStatusError(resp.status, resp.body);
    }

    const data = JSON.parse(resp.body) as {
      choices?: Array<{ message?: { content?: unknown } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (content === null || content === undefined) return '';
    if (Array.isArray(content)) {
      return content
        .map((part) => {
          if (part && typeof part === 'object') {
            const p = part as Record<string, unknown>;
            if ((p.type ?? 'text') === 'text') return String(p.text ?? '');
          }
          return '';
        })
        .join('');
    }
    return String(content);
  }

  private async callAnthropic(
    systemPrompt: string,
    messages: AiChatMessage[],
    timeoutMs: number
  ): Promise<string> {
    const base = this.config.baseUrl.trim().replace(/\/+$/, '');
    const endpoint = base.endsWith('/messages') ? base : `${base}/messages`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'x-api-key': this.config.apiKey.trim(),
      'anthropic-version': '2023-06-01',
    };
    const bodyObj = {
      model: this.config.model,
      max_tokens: 2048,
      temperature: Math.min(1.0, this.config.temperature),
      system: systemPrompt,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
    };

    const resp = await this.transport({
      url: endpoint,
      method: 'POST',
      headers,
      body: JSON.stringify(bodyObj),
      timeoutMs,
    });
    if (!resp.ok) {
      throw new AiHttpStatusError(resp.status, resp.body);
    }
    const data = JSON.parse(resp.body) as { content?: Array<{ type?: string; text?: string }> };
    return (data.content ?? [])
      .filter((b) => b && b.type === 'text')
      .map((b) => String(b.text ?? ''))
      .join('');
  }

  private async callGeminiNative(
    systemPrompt: string,
    messages: AiChatMessage[],
    expectJson: boolean,
    timeoutMs: number
  ): Promise<string> {
    const base = cleanBaseUrl(this.config.baseUrl);
    const modelId = normalizeModelId(this.config.model);
    let endpoint = `${base}/models/${modelId}:generateContent`;
    const apiKey = this.config.apiKey.trim();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey) {
      headers['x-goog-api-key'] = apiKey;
      endpoint = appendQueryParam(endpoint, 'key', encodeURIComponent(apiKey));
    }

    const generationConfig: Record<string, unknown> = {
      temperature: this.config.temperature,
    };
    if (expectJson) {
      generationConfig.responseMimeType = 'application/json';
    }
    const bodyObj = {
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: messages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      })),
      generationConfig,
    };

    const resp = await this.transport({
      url: endpoint,
      method: 'POST',
      headers,
      body: JSON.stringify(bodyObj),
      timeoutMs,
    });
    if (!resp.ok) {
      throw new AiHttpStatusError(resp.status, resp.body);
    }
    const data = JSON.parse(resp.body) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const parts = data.candidates?.[0]?.content?.parts ?? [];
    return parts.map((p) => String(p.text ?? '')).join('');
  }
}

/** 发送极简无数据探活请求验证供应商 Base URL、模型名与 API Key 是否可用 */
export async function testProviderConnection(
  provider: AiProviderConfig,
  transport: AiHttpTransport,
  language: AiLanguage = 'zh'
): Promise<AiTestConnectionResponse> {
  const isEn = language === 'en';
  const t0 = Date.now();
  const protocol = inferProtocol(provider.providerName, provider.baseUrl, provider.protocol);
  if (!providerHasCredentials(provider)) {
    return {
      ok: false,
      providerName: provider.providerName,
      protocol,
      model: provider.model,
      latencyMs: 0,
      message: isEn
        ? 'API Key is required (except local Ollama / Magpie).'
        : '未填写 API Key（本地 Ollama / Magpie 除外）。',
      replyPreview: '',
    };
  }
  try {
    const client = new AiLlmClient(provider, transport);
    const reply = await client.chatText(
      "You are a connectivity test assistant. Reply with 'OK' in one word.",
      [{ role: 'user', content: 'ping' }],
      { expectJson: false, timeoutMs: 20_000 }
    );
    const latencyMs = Math.max(1, Date.now() - t0);
    return {
      ok: true,
      providerName: provider.providerName,
      protocol,
      model: provider.model,
      latencyMs,
      message: isEn ? 'Connected' : '连接成功',
      replyPreview: stripThinkingTags(reply).slice(0, 80),
    };
  } catch (err) {
    const latencyMs = Math.max(1, Date.now() - t0);
    return {
      ok: false,
      providerName: provider.providerName,
      protocol,
      model: provider.model,
      latencyMs,
      message: err instanceof Error ? err.message.slice(0, 220) : String(err).slice(0, 220),
      replyPreview: '',
    };
  }
}

function appendQueryParam(url: string, key: string, value: string): string {
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}${key}=${value}`;
}

function extractModelOption(item: unknown): AiModelOption | null {
  if (typeof item === 'string') {
    const mid = normalizeModelId(item);
    return mid ? { id: mid, name: mid, releaseDate: '' } : null;
  }
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
  const obj = item as Record<string, unknown>;
  const rawId = obj.id ?? obj.model ?? obj.name ?? '';
  const mid = normalizeModelId(String(rawId));
  if (!mid) return null;
  const rawName =
    obj.display_name ??
    obj.displayName ??
    (obj.id ? obj.name : '') ??
    '';
  let name = String(rawName).trim();
  if (name.startsWith('models/')) {
    name = name.slice('models/'.length).trim();
  }
  return { id: mid, name: name || mid, releaseDate: '' };
}

async function fetchGeminiNativeModels(
  transport: AiHttpTransport,
  url: string,
  apiKey: string
): Promise<AiModelOption[]> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'qPCRtools-Workbench',
  };
  if (apiKey) headers['x-goog-api-key'] = apiKey;

  const collected: AiModelOption[] = [];
  let nextToken = '';
  for (let page = 0; page < 10; page += 1) {
    const pageUrl = nextToken ? appendQueryParam(url, 'pageToken', encodeURIComponent(nextToken)) : url;
    const resp = await transport({ url: pageUrl, method: 'GET', headers, timeoutMs: 18_000 });
    if (!resp.ok) throw new AiHttpStatusError(resp.status, resp.body);
    const data = JSON.parse(resp.body) as Record<string, unknown>;
    const models = Array.isArray(data.models) ? data.models : [];
    for (const item of models) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const methods = Array.isArray(obj.supportedGenerationMethods)
        ? obj.supportedGenerationMethods.map(String)
        : [];
      if (methods.length > 0 && !methods.includes('generateContent')) continue;
      const mid = normalizeModelId(String(obj.name ?? obj.id ?? ''));
      if (!mid) continue;
      const disp = String(obj.displayName ?? obj.display_name ?? '').trim() || mid;
      collected.push({ id: mid, name: disp, releaseDate: '' });
    }
    const token = String(data.nextPageToken ?? '').trim();
    if (!token || token === nextToken) break;
    nextToken = token;
  }
  return collected;
}

async function fetchPagedModels(
  transport: AiHttpTransport,
  url: string,
  mode: 'anthropic' | 'openai',
  apiKey: string,
  baseUrl: string
): Promise<AiModelOption[]> {
  const baseHeaders: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'qPCRtools-Workbench',
  };
  if (baseUrl.toLowerCase().includes('openrouter.ai')) {
    baseHeaders['HTTP-Referer'] = 'https://qpcrtools.local';
    baseHeaders['X-Title'] = 'qPCRtools Workbench';
  }

  const attempts: Record<string, string>[] =
    mode === 'anthropic'
      ? [
          {
            ...baseHeaders,
            ...(apiKey ? { 'x-api-key': apiKey } : {}),
            'anthropic-version': '2023-06-01',
          },
          ...(apiKey ? [{ ...baseHeaders, Authorization: `Bearer ${apiKey}` }] : []),
        ]
      : [
          { ...baseHeaders, ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
          ...(apiKey
            ? [{ ...baseHeaders, 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }]
            : []),
        ];

  const collected: AiModelOption[] = [];
  let afterId = '';
  let activeHeaders = attempts[0];

  for (let pageIdx = 0; pageIdx < 10; pageIdx += 1) {
    const pageUrl = afterId ? appendQueryParam(url, 'after_id', encodeURIComponent(afterId)) : url;
    let resp = await transport({ url: pageUrl, method: 'GET', headers: activeHeaders, timeoutMs: 18_000 });
    if (pageIdx === 0 && (resp.status === 401 || resp.status === 403) && attempts.length > 1) {
      activeHeaders = attempts[1];
      resp = await transport({ url: pageUrl, method: 'GET', headers: activeHeaders, timeoutMs: 18_000 });
    }
    if (!resp.ok) throw new AiHttpStatusError(resp.status, resp.body);
    const data = JSON.parse(resp.body) as unknown;

    let rawList: unknown[] = [];
    if (Array.isArray(data)) {
      rawList = data;
    } else if (data && typeof data === 'object') {
      const obj = data as Record<string, unknown>;
      rawList = (Array.isArray(obj.data) ? obj.data : Array.isArray(obj.models) ? obj.models : []) as unknown[];
    } else {
      break;
    }

    for (const item of rawList) {
      const opt = extractModelOption(item);
      if (opt) collected.push(opt);
    }

    if (!data || typeof data !== 'object' || Array.isArray(data)) break;
    const obj = data as Record<string, unknown>;
    if (!obj.has_more) break;
    const lastId = String(obj.last_id ?? '').trim();
    if (!lastId || lastId === afterId) break;
    afterId = lastId;
  }
  return collected;
}

/** 自动拉取目标 AI 供应商实时可用模型（Magpie 风格多端点探测 + 分页 + models.dev 规范命名） */
export async function fetchProviderModels(
  provider: AiProviderConfig,
  transport: AiHttpTransport,
  cacheAdapter?: ModelsDevCacheAdapter | null,
  language: AiLanguage = 'zh'
): Promise<AiModelListResponse> {
  const isEn = language === 'en';
  const pid = provider.providerName.trim().toLowerCase();
  const preset = getProviderPreset(pid);
  const recommended = preset ? [...preset.recommendedModels] : [];
  const protocol = inferProtocol(pid, provider.baseUrl, provider.protocol);
  const fallbackDefault = normalizeModelId(provider.model) || preset?.defaultModel || '';

  const catalog = await loadModelsDevCatalog(transport, cacheAdapter, true);
  const catalogIndex = buildCatalogIndex(catalog, pid);
  const catalogModels = getCatalogModelsForProvider(catalog, pid);

  const presetItems = enrichAndSortModels(
    recommended.map((m) => ({ id: m, name: m, releaseDate: '' })),
    { recommended, catalogIndex, filterNonChat: false }
  );
  const fallbackItems = catalogModels.length > 0 ? catalogModels : presetItems;
  const fallbackSource = catalogModels.length > 0 ? 'catalog_sync' : 'preset_fallback';
  const fallbackIds = fallbackItems.map((m) => m.id);
  const resolvedFallbackDefault = fallbackIds.includes(fallbackDefault)
    ? fallbackDefault
    : fallbackIds[0] || fallbackDefault;

  if (!providerHasCredentials(provider)) {
    const msg =
      catalogModels.length > 0
        ? isEn
          ? 'Enter an API Key to fetch live models; showing latest models.dev catalog.'
          : '填写 API Key 后将从供应商接口实时拉取；当前展示 models.dev 最新官方目录。'
        : isEn
          ? 'Enter an API Key to fetch live available models from this provider.'
          : '填写 API Key 后将自动从供应商接口拉取最新可用模型。';
    return {
      ok: false,
      providerName: pid,
      protocol,
      source: fallbackSource,
      models: fallbackIds,
      modelItems: fallbackItems,
      defaultModel: resolvedFallbackDefault,
      message: msg,
    };
  }

  const apiKey = provider.apiKey.trim();
  const candidates = buildModelListCandidates(provider.baseUrl, protocol, pid);
  let fetchedRaw: AiModelOption[] = [];
  let lastHttpError: AiHttpStatusError | null = null;
  let lastError: Error | null = null;

  try {
    for (const cand of candidates) {
      try {
        let items: AiModelOption[] = [];
        if (cand.mode === 'gemini_native') {
          items = await fetchGeminiNativeModels(transport, cand.url, apiKey);
        } else if (cand.mode === 'ollama') {
          const resp = await transport({
            url: cand.url,
            method: 'GET',
            headers: { Accept: 'application/json' },
            timeoutMs: 12_000,
          });
          if (!resp.ok) throw new AiHttpStatusError(resp.status, resp.body);
          const data = JSON.parse(resp.body) as Record<string, unknown>;
          const rows = Array.isArray(data.models) ? data.models : [];
          for (const row of rows) {
            const opt = extractModelOption(row);
            if (opt) items.push(opt);
          }
        } else {
          items = await fetchPagedModels(transport, cand.url, cand.mode, apiKey, provider.baseUrl);
        }
        if (items.length > 0) {
          fetchedRaw = items;
          break;
        }
      } catch (err) {
        if (err instanceof AiHttpStatusError) {
          lastHttpError = err;
        } else if (err instanceof Error) {
          lastError = err;
        }
      }
    }

    const orderedItems = enrichAndSortModels(fetchedRaw, {
      recommended,
      catalogIndex,
      filterNonChat: true,
    });
    if (orderedItems.length === 0) {
      if (lastHttpError) throw lastHttpError;
      if (lastError) throw lastError;
      return {
        ok: false,
        providerName: pid,
        protocol,
        source: fallbackSource,
        models: fallbackIds,
        modelItems: fallbackItems,
        defaultModel: resolvedFallbackDefault,
        message: isEn
          ? 'Endpoint returned no models; using reference catalog.'
          : '接口未返回模型列表，已回退最新参考目录。',
      };
    }

    const orderedIds = orderedItems.map((m) => m.id);
    const chosenDefault = orderedIds.includes(fallbackDefault) ? fallbackDefault : orderedIds[0];
    return {
      ok: true,
      providerName: pid,
      protocol,
      source: 'live_api',
      models: orderedIds,
      modelItems: orderedItems,
      defaultModel: chosenDefault,
      message: isEn
        ? `Fetched ${orderedIds.length} live chat models`
        : `已实时获取 ${orderedIds.length} 个可用对话模型`,
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message.slice(0, 140) : String(err).slice(0, 140);
    return {
      ok: false,
      providerName: pid,
      protocol,
      source: fallbackSource,
      models: fallbackIds,
      modelItems: fallbackItems,
      defaultModel: resolvedFallbackDefault,
      message: isEn
        ? `Failed to fetch live models (${detail}); showing reference catalog.`
        : `拉取模型失败（${detail}），已显示最新参考目录。`,
    };
  }
}
