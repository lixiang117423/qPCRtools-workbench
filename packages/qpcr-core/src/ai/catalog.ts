import type {
  AiHttpTransport,
  AiModelOption,
  ModelsDevCacheAdapter,
} from './types.js';

export const MODELS_DEV_URL = 'https://models.dev/api.json';
export const MODELS_DEV_TTL_MS = 24 * 3600 * 1000;
const MODELS_DEV_FAIL_COOLDOWN_MS = 5 * 60 * 1000;

/** providerId -> models.dev 供应商键（按优先级排列） */
export const PROVIDER_TO_MODELS_DEV: Record<string, readonly string[]> = {
  deepseek: ['deepseek'],
  qwen: ['alibaba-cn', 'alibaba'],
  zhipu: ['zhipuai', 'zhipuai-coding-plan'],
  moonshot: ['moonshotai-cn', 'moonshotai'],
  doubao: ['volcengine'],
  siliconflow: ['siliconflow-cn', 'siliconflow'],
  minimax: ['minimax-cn', 'minimax'],
  openai: ['openai'],
  anthropic: ['anthropic'],
  gemini: ['google'],
  openrouter: ['openrouter'],
  groq: ['groq'],
  xai: ['xai'],
};

const NON_CHAT_SUBSTRINGS: readonly string[] = [
  'embed',
  'rerank',
  '-tts',
  'tts-',
  'speech',
  'transcribe',
  'transcription',
  'whisper',
  'dall-e',
  'sora',
  'flux',
  'sdxl',
  'wanx',
  'wan2',
  'cogview',
  'hidream',
  'imagine',
  'moderation',
  'realtime',
  '-audio',
  'audio-',
  '-live',
  'robotics',
  'computer-use',
  'deep-research',
  '-batch',
  'imagen',
  'veo-',
  'nano-banana',
  'image-preview',
  'image-gen',
  '-image',
  '-video',
  'video-',
  'babbage',
  'davinci',
  'text-similarity',
  'text-search',
  'code-search',
];

const NON_CHAT_EXACT = new Set<string>(['aqa', 'tts-1', 'tts-1-hd', 'whisper-1']);
const VERSION_SUFFIX_RE = /\/v\d+(?:alpha\d*|beta\d*)?$/i;
const TRAILING_ENDPOINT_RE = /\/(?:chat\/completions|completions|messages|responses|models|embeddings)$/i;

let catalogMem: Record<string, unknown> | null = null;
let catalogMemAt = 0;
let lastFetchFailAt = 0;

/** 仅用于测试重置进程内目录缓存 */
export function resetCatalogMemoryCache(): void {
  catalogMem = null;
  catalogMemAt = 0;
  lastFetchFailAt = 0;
}

/** 清洗模型调用 ID：去除空白与 Google 风格的 `models/` 前缀 */
export function normalizeModelId(rawId: string): string {
  let mid = rawId.trim();
  if (mid.startsWith('models/')) {
    mid = mid.slice('models/'.length).trim();
  }
  return mid;
}

/** 提取不含供应商前缀的裸模型 ID */
export function bareModelId(modelId: string): string {
  const clean = normalizeModelId(modelId).toLowerCase();
  const slashIdx = clean.lastIndexOf('/');
  return slashIdx >= 0 ? clean.slice(slashIdx + 1) : clean;
}

/** 判断模型 ID 是否为常规文本对话模型（对齐 Magpie / GeneKin 过滤规则） */
export function isTextChatModel(modelId: string): boolean {
  const low = normalizeModelId(modelId).toLowerCase();
  if (!low) return false;
  const bare = bareModelId(low);
  if (NON_CHAT_EXACT.has(bare) || NON_CHAT_EXACT.has(low)) return false;
  return !NON_CHAT_SUBSTRINGS.some((token) => low.includes(token));
}

/** 剥离用户误粘贴的尾部具体接口路径（如 /chat/completions、/messages、/models） */
export function cleanBaseUrl(baseUrl: string): string {
  let url = baseUrl.trim().replace(/\/+$/, '');
  for (;;) {
    const updated = url.replace(TRAILING_ENDPOINT_RE, '').replace(/\/+$/, '');
    if (updated === url) break;
    url = updated;
  }
  return url;
}

/** 判断 URL 末尾是否已包含 API 版本段（/v1、/v1beta、/v3、/v4 等） */
export function isVersionedUrl(url: string): boolean {
  return VERSION_SUFFIX_RE.test(url.replace(/\/+$/, ''));
}

export type ModelProbeMode = 'gemini_native' | 'anthropic' | 'openai' | 'ollama';

export interface ModelEndpointCandidate {
  url: string;
  mode: ModelProbeMode;
}

/** 构造 Magpie 风格的候选模型拉取端点列表 */
export function buildModelListCandidates(
  baseUrl: string,
  protocol: string,
  providerId: string
): ModelEndpointCandidate[] {
  const cleaned = cleanBaseUrl(baseUrl);
  if (!cleaned) return [];

  const low = cleaned.toLowerCase();
  const candidates: ModelEndpointCandidate[] = [];
  const seen = new Set<string>();
  const add = (url: string, mode: ModelProbeMode) => {
    const key = `${mode}|${url}`;
    if (!seen.has(key)) {
      seen.add(key);
      candidates.push({ url, mode });
    }
  };

  // 1. Google AI Studio：即便用户使用 /v1beta/openai，也优先配对原生 /v1beta/models
  if (low.includes('generativelanguage.googleapis.com') || protocol === 'gemini') {
    let geminiRoot = cleaned.replace(/\/openai\/?$/i, '').replace(/\/+$/, '');
    if (!isVersionedUrl(geminiRoot) && low.includes('generativelanguage.googleapis.com')) {
      geminiRoot = `${geminiRoot}/v1beta`;
    }
    add(`${geminiRoot}/models?pageSize=1000`, 'gemini_native');
    if (low.includes('/openai')) {
      add(`${cleaned}/models`, 'openai');
    }
    return candidates;
  }

  // 2. Anthropic 原生协议或 /anthropic 兼容端点
  if (protocol === 'anthropic' || low.endsWith('/anthropic') || low.includes('api.anthropic.com')) {
    if (isVersionedUrl(cleaned)) {
      add(`${cleaned}/models?limit=1000`, 'anthropic');
    } else {
      add(`${cleaned}/v1/models?limit=1000`, 'anthropic');
      add(`${cleaned}/models?limit=1000`, 'anthropic');
    }
    return candidates;
  }

  // 3. OpenAI 兼容 / 中转站 / 本地网关（Magpie / Ollama / LM Studio / vLLM）
  if (isVersionedUrl(cleaned) || low.endsWith('/openai')) {
    add(`${cleaned}/models`, 'openai');
    if (!isVersionedUrl(cleaned)) {
      add(`${cleaned}/v1/models`, 'openai');
    }
  } else {
    add(`${cleaned}/v1/models`, 'openai');
    add(`${cleaned}/models`, 'openai');
  }

  // 本地端口追加 Ollama 原生 /api/tags 兜底
  if (providerId.toLowerCase() === 'ollama' || low.includes('127.0.0.1') || low.includes('localhost')) {
    const ollamaRoot = cleaned.replace(/\/v\d+\/?$/i, '').replace(/\/+$/, '');
    add(`${ollamaRoot}/api/tags`, 'ollama');
  }

  return candidates;
}

/** 获取 models.dev 目录（内存 -> 本地 24h 缓存 -> 远程拉取，失败静默降级） */
export async function loadModelsDevCatalog(
  transport: AiHttpTransport,
  cacheAdapter?: ModelsDevCacheAdapter | null,
  allowNetwork = true
): Promise<Record<string, unknown>> {
  const now = Date.now();
  if (catalogMem && now - catalogMemAt < MODELS_DEV_TTL_MS) {
    return catalogMem;
  }

  let diskEntry: { mtimeMs: number; data: Record<string, unknown> } | null = null;
  if (cacheAdapter) {
    try {
      diskEntry = await cacheAdapter.load();
    } catch {
      diskEntry = null;
    }
  }
  if (diskEntry && now - diskEntry.mtimeMs < MODELS_DEV_TTL_MS) {
    catalogMem = diskEntry.data;
    catalogMemAt = diskEntry.mtimeMs;
    return diskEntry.data;
  }

  if (allowNetwork && now - lastFetchFailAt > MODELS_DEV_FAIL_COOLDOWN_MS) {
    try {
      const resp = await transport({
        url: MODELS_DEV_URL,
        method: 'GET',
        headers: { Accept: 'application/json', 'User-Agent': 'qPCRtools-Workbench' },
        timeoutMs: 6000,
      });
      if (resp.ok && resp.body) {
        const parsed = JSON.parse(resp.body) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const obj = parsed as Record<string, unknown>;
          if (Object.keys(obj).length > 0) {
            catalogMem = obj;
            catalogMemAt = now;
            if (cacheAdapter) {
              try {
                await cacheAdapter.save(obj);
              } catch {
                // 缓存写入失败不影响主流程
              }
            }
            return obj;
          }
        }
      }
      lastFetchFailAt = now;
    } catch {
      lastFetchFailAt = now;
    }
  }

  if (diskEntry) {
    catalogMem = diskEntry.data;
    catalogMemAt = diskEntry.mtimeMs;
    return diskEntry.data;
  }
  return {};
}

function isModelsDevTextEntry(modelId: string, meta: Record<string, unknown>): boolean {
  const modalities = meta.modalities;
  if (modalities && typeof modalities === 'object' && !Array.isArray(modalities)) {
    const outputs = (modalities as Record<string, unknown>).output;
    if (Array.isArray(outputs) && outputs.length > 0 && !outputs.includes('text')) {
      return false;
    }
  }
  return isTextChatModel(modelId);
}

/** 为指定供应商构建 normalized_id -> { name, releaseDate } 查找索引 */
export function buildCatalogIndex(
  catalog: Record<string, unknown>,
  providerId: string
): Map<string, { name: string; releaseDate: string }> {
  const index = new Map<string, { name: string; releaseDate: string }>();
  if (!catalog || Object.keys(catalog).length === 0) return index;

  const preferredKeys = PROVIDER_TO_MODELS_DEV[providerId.toLowerCase()] ?? [];
  const preferredSet = new Set(preferredKeys);
  const orderedProviders: Record<string, unknown>[] = [];

  for (const [k, v] of Object.entries(catalog)) {
    if (!preferredSet.has(k) && v && typeof v === 'object' && !Array.isArray(v)) {
      orderedProviders.push(v as Record<string, unknown>);
    }
  }
  for (let i = preferredKeys.length - 1; i >= 0; i -= 1) {
    const v = catalog[preferredKeys[i]];
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      orderedProviders.push(v as Record<string, unknown>);
    }
  }

  for (const prov of orderedProviders) {
    const models = prov.models;
    if (!models || typeof models !== 'object' || Array.isArray(models)) continue;
    for (const [rawId, meta] of Object.entries(models as Record<string, unknown>)) {
      if (!meta || typeof meta !== 'object' || Array.isArray(meta)) continue;
      const metaObj = meta as Record<string, unknown>;
      const name = String(metaObj.name ?? '').trim();
      const releaseDate = String(metaObj.release_date ?? '').trim();
      if (!name && !releaseDate) continue;
      const norm = normalizeModelId(rawId).toLowerCase();
      const bare = bareModelId(rawId);
      index.set(norm, { name, releaseDate });
      if (bare && !index.has(bare)) {
        index.set(bare, { name, releaseDate });
      }
    }
  }
  return index;
}

function compareDateDesc(a: string, b: string): number {
  const da = a || '0000-00-00';
  const db = b || '0000-00-00';
  if (da === db) return 0;
  return da > db ? -1 : 1;
}

/** 从 models.dev 目录提取该供应商最新的文本对话模型列表（按发布日期倒序） */
export function getCatalogModelsForProvider(
  catalog: Record<string, unknown>,
  providerId: string,
  limit = 40
): AiModelOption[] {
  if (!catalog || Object.keys(catalog).length === 0) return [];
  const keys = PROVIDER_TO_MODELS_DEV[providerId.toLowerCase()] ?? [];
  const merged = new Map<string, AiModelOption>();

  for (const key of keys) {
    const prov = catalog[key];
    if (!prov || typeof prov !== 'object' || Array.isArray(prov)) continue;
    const models = (prov as Record<string, unknown>).models;
    if (!models || typeof models !== 'object' || Array.isArray(models)) continue;
    for (const [rawId, meta] of Object.entries(models as Record<string, unknown>)) {
      if (!meta || typeof meta !== 'object' || Array.isArray(meta)) continue;
      const mid = normalizeModelId(rawId);
      if (!mid || merged.has(mid)) continue;
      const metaObj = meta as Record<string, unknown>;
      if (!isModelsDevTextEntry(mid, metaObj)) continue;
      const name = String(metaObj.name ?? mid).trim() || mid;
      const releaseDate = String(metaObj.release_date ?? '').trim();
      merged.set(mid, { id: mid, name, releaseDate });
    }
  }

  const items = Array.from(merged.values());
  const penalty = (id: string) =>
    (id.includes('/') ? 1 : 0) +
    (['-exp', '-healthcare', '-legal', '-preview'].some((t) => id.toLowerCase().includes(t)) ? 1 : 0);

  items.sort((a, b) => {
    const dc = compareDateDesc(a.releaseDate, b.releaseDate);
    if (dc !== 0) return dc;
    const pc = penalty(a.id) - penalty(b.id);
    if (pc !== 0) return pc;
    return a.id.toLowerCase().localeCompare(b.id.toLowerCase());
  });
  return items.slice(0, limit);
}

/** 去重、过滤非文本模型、补全 models.dev 规范显示名并按发布日期/推荐度排序 */
export function enrichAndSortModels(
  rawItems: AiModelOption[],
  options: {
    recommended: string[];
    catalogIndex: Map<string, { name: string; releaseDate: string }>;
    filterNonChat?: boolean;
  }
): AiModelOption[] {
  const { recommended, catalogIndex, filterNonChat = true } = options;
  const dedup = new Map<string, AiModelOption>();

  for (const item of rawItems) {
    const mid = normalizeModelId(item.id);
    if (!mid) continue;
    const existing = dedup.get(mid);
    if (existing) {
      if ((!existing.name || existing.name === mid) && item.name && item.name !== mid) {
        existing.name = item.name;
      }
      if (!existing.releaseDate && item.releaseDate) {
        existing.releaseDate = item.releaseDate;
      }
      continue;
    }

    const cat = catalogIndex.get(mid.toLowerCase()) ?? catalogIndex.get(bareModelId(mid));
    let displayName = (item.name || '').trim();
    if (!displayName || displayName.toLowerCase() === mid.toLowerCase()) {
      displayName = cat?.name || mid;
    }
    const releaseDate = (item.releaseDate || '').trim() || cat?.releaseDate || '';
    dedup.set(mid, { id: mid, name: displayName, releaseDate });
  }

  let items = Array.from(dedup.values());
  if (filterNonChat) {
    const chatOnly = items.filter((m) => isTextChatModel(m.id));
    if (chatOnly.length > 0) {
      items = chatOnly;
    }
  }

  const recRank = new Map<string, number>();
  recommended.forEach((m, idx) => recRank.set(normalizeModelId(m).toLowerCase(), idx));

  items.sort((a, b) => {
    const aHasDate = a.releaseDate ? 0 : 1;
    const bHasDate = b.releaseDate ? 0 : 1;
    if (aHasDate !== bHasDate) return aHasDate - bHasDate;
    if (aHasDate === 0) {
      const dc = compareDateDesc(a.releaseDate, b.releaseDate);
      if (dc !== 0) return dc;
    }
    const ra = recRank.get(a.id.toLowerCase()) ?? 10_000;
    const rb = recRank.get(b.id.toLowerCase()) ?? 10_000;
    if (ra !== rb) return ra - rb;
    return a.id.toLowerCase().localeCompare(b.id.toLowerCase());
  });

  return items;
}
