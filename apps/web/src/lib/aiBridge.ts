import {
  askAiQuestion,
  createDefaultAiSettings,
  fetchProviderModels,
  interpretModuleWithAi,
  mergeAiSettingsUpdate,
  resolveEffectiveProvider,
  testProviderConnection,
  toPublicSettingsView,
  type AiChatRequest,
  type AiChatResponse,
  type AiHttpRequest,
  type AiHttpResponse,
  type AiHttpTransport,
  type AiInterpretRequest,
  type AiInterpretResponse,
  type AiModelListRequest,
  type AiModelListResponse,
  type AiSettingsPublicView,
  type AiSettingsStored,
  type AiSettingsUpdateRequest,
  type AiTestConnectionRequest,
  type AiTestConnectionResponse,
  type ModelsDevCacheAdapter,
  type QpcrAiWorkspaceInput,
} from '@qpcrtools/core';
import { isTauriDesktop } from './platform';

const STORAGE_SETTINGS_KEY = 'qpcrtools.ai.settings.v1';
const STORAGE_MODELS_CACHE_KEY = 'qpcrtools.ai.models_dev_cache.v1';

async function invokeTauri<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!window.__TAURI_INTERNALS__?.invoke) {
    throw new Error('Tauri runtime unavailable');
  }
  return window.__TAURI_INTERNALS__.invoke<T>(cmd, args);
}

/** 统一跨平台 AI HTTP 传输层：Tauri Rust 原生代理 > Vite 开发代理 > 静态浏览器直连 */
export function createPlatformAiTransport(): AiHttpTransport {
  return async (req: AiHttpRequest): Promise<AiHttpResponse> => {
    if (isTauriDesktop()) {
      return invokeTauri<AiHttpResponse>('ai_http_request', {
        url: req.url,
        method: req.method,
        headers: req.headers ?? {},
        body: req.body ?? null,
        timeoutMs: req.timeoutMs ?? 60_000,
      });
    }

    const isViteDev = Boolean((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV);
    if (isViteDev) {
      try {
        const proxyResp = await fetch('/__ai_proxy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: req.url,
            method: req.method,
            headers: req.headers ?? {},
            body: req.body,
            timeoutMs: req.timeoutMs ?? 60_000,
          }),
        });
        if (proxyResp.ok) {
          return (await proxyResp.json()) as AiHttpResponse;
        }
        if (proxyResp.status !== 404) {
          const errText = await proxyResp.text();
          throw new Error(errText || `Dev proxy HTTP ${proxyResp.status}`);
        }
      } catch (err) {
        // 代理报错时若为 502 网络错误直接抛出；仅在未挂载代理时降级直连
        if (err instanceof Error && !err.message.includes('404')) {
          throw err;
        }
      }
    }

    // 静态浏览器部署直连（对 Anthropic 自动补齐浏览器直连许可头）
    const headers: Record<string, string> = { ...(req.headers ?? {}) };
    if (req.url.toLowerCase().includes('api.anthropic.com')) {
      headers['anthropic-dangerous-direct-browser-access'] = 'true';
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), req.timeoutMs ?? 60_000);
    try {
      const resp = await fetch(req.url, {
        method: req.method,
        headers,
        body: req.method === 'POST' ? req.body : undefined,
        signal: controller.signal,
      });
      const body = await resp.text();
      return { status: resp.status, ok: resp.ok, body };
    } finally {
      window.clearTimeout(timer);
    }
  };
}

/** 读取本地持久化全局 AI 设置（绝不进入 .qpcrproj 工程文件） */
export async function loadStoredAiSettings(): Promise<AiSettingsStored> {
  try {
    let raw: string | null = null;
    if (isTauriDesktop()) {
      raw = await invokeTauri<string | null>('load_ai_settings');
    } else if (typeof window !== 'undefined' && window.localStorage) {
      raw = window.localStorage.getItem(STORAGE_SETTINGS_KEY);
    }
    if (!raw) return createDefaultAiSettings();
    const parsed = JSON.parse(raw) as Partial<AiSettingsStored>;
    return {
      ...createDefaultAiSettings(),
      ...parsed,
      providers: parsed.providers && typeof parsed.providers === 'object' ? parsed.providers : {},
    };
  } catch {
    return createDefaultAiSettings();
  }
}

/** 保存持久化全局 AI 设置（Tauri 写入 0600 ~/.qpcrtools/ai-settings.json，Web 写入独立 localStorage 键） */
export async function saveStoredAiSettings(settings: AiSettingsStored): Promise<void> {
  const json = JSON.stringify(settings, null, 2);
  if (isTauriDesktop()) {
    await invokeTauri<boolean>('save_ai_settings', { jsonData: json });
    return;
  }
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(STORAGE_SETTINGS_KEY, json);
  }
}

export function createModelsDevCacheAdapter(): ModelsDevCacheAdapter {
  return {
    load: async () => {
      try {
        if (isTauriDesktop()) {
          const res = await invokeTauri<{ mtimeMs: number; data: string } | null>(
            'load_models_dev_cache'
          );
          if (!res?.data) return null;
          const parsed = JSON.parse(res.data) as Record<string, unknown>;
          return { mtimeMs: res.mtimeMs, data: parsed };
        }
        if (typeof window !== 'undefined' && window.localStorage) {
          const raw = window.localStorage.getItem(STORAGE_MODELS_CACHE_KEY);
          if (!raw) return null;
          const parsed = JSON.parse(raw) as { mtimeMs?: number; data?: Record<string, unknown> };
          if (parsed && typeof parsed.mtimeMs === 'number' && parsed.data) {
            return { mtimeMs: parsed.mtimeMs, data: parsed.data };
          }
        }
      } catch {
        return null;
      }
      return null;
    },
    save: async (data: Record<string, unknown>) => {
      try {
        if (isTauriDesktop()) {
          await invokeTauri<boolean>('save_models_dev_cache', {
            jsonData: JSON.stringify(data),
          });
          return;
        }
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.setItem(
            STORAGE_MODELS_CACHE_KEY,
            JSON.stringify({ mtimeMs: Date.now(), data })
          );
        }
      } catch {
        // 忽略缓存配额或权限异常
      }
    },
  };
}

export async function getAiSettingsPublicView(): Promise<AiSettingsPublicView> {
  const stored = await loadStoredAiSettings();
  return toPublicSettingsView(stored);
}

export async function saveAiSettingsPatch(
  patch: AiSettingsUpdateRequest
): Promise<AiSettingsPublicView> {
  const stored = await loadStoredAiSettings();
  const updated = mergeAiSettingsUpdate(stored, patch);
  await saveStoredAiSettings(updated);
  return toPublicSettingsView(updated);
}

export async function runTestAiConnection(
  req: AiTestConnectionRequest
): Promise<AiTestConnectionResponse> {
  const stored = await loadStoredAiSettings();
  const effective = resolveEffectiveProvider(stored, {
    providerName: req.providerName,
    protocol: req.protocol,
    baseUrl: req.baseUrl,
    model: req.model,
    apiKey: req.apiKey !== undefined ? req.apiKey : undefined,
  });
  return testProviderConnection(effective, createPlatformAiTransport(), req.language ?? 'zh');
}

export async function runFetchAiModels(req: AiModelListRequest): Promise<AiModelListResponse> {
  const stored = await loadStoredAiSettings();
  const effective = resolveEffectiveProvider(stored, {
    providerName: req.providerName,
    protocol: req.protocol,
    baseUrl: req.baseUrl,
    apiKey: req.apiKey !== undefined ? req.apiKey : undefined,
  });
  return fetchProviderModels(
    effective,
    createPlatformAiTransport(),
    createModelsDevCacheAdapter(),
    req.language ?? 'zh'
  );
}

export async function runGroundedAiChat(
  input: QpcrAiWorkspaceInput,
  req: AiChatRequest
): Promise<AiChatResponse> {
  const stored = await loadStoredAiSettings();
  const effective = req.provider ?? resolveEffectiveProvider(stored);
  return askAiQuestion(input, req, effective, createPlatformAiTransport());
}

export async function runGroundedAiBrief(
  input: QpcrAiWorkspaceInput,
  req: AiInterpretRequest
): Promise<AiInterpretResponse> {
  const stored = await loadStoredAiSettings();
  const effective = req.provider ?? resolveEffectiveProvider(stored);
  return interpretModuleWithAi(input, req, effective, createPlatformAiTransport());
}
