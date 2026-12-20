import type {
  AiProviderConfig,
  AiProviderPreset,
  AiSettingsPublicView,
  AiSettingsStored,
  AiSettingsUpdateRequest,
  ProviderProtocol,
  SavedProviderProfile,
  SavedProviderPublicView,
} from './types.js';

/** 16 家内置 AI 供应商预设（国内 / 国际 / 本地网关 / 自定义，对齐 GeneKin v0.7.1） */
export const AI_PROVIDER_PRESETS: readonly AiProviderPreset[] = [
  {
    providerId: 'deepseek',
    displayName: 'DeepSeek',
    displayNameZh: 'DeepSeek (深度求索)',
    category: 'china',
    protocol: 'openai_compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-flash',
    recommendedModels: [
      'deepseek-flash',
      'deepseek-v4-pro',
      'deepseek-v4-flash',
      'deepseek-chat',
      'deepseek-reasoner',
    ],
    requiresApiKey: true,
    keyPlaceholder: 'sk-...',
  },
  {
    providerId: 'qwen',
    displayName: 'Qwen (Alibaba DashScope)',
    displayNameZh: '通义千问 (阿里云百炼)',
    category: 'china',
    protocol: 'openai_compatible',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen4-35b-a3b',
    recommendedModels: [
      'qwen4-35b-a3b',
      'qwen3.8-omni-flash',
      'qwen3.5-27b',
      'qwen-plus',
      'qwen-max',
    ],
    requiresApiKey: true,
    keyPlaceholder: 'sk-...',
  },
  {
    providerId: 'zhipu',
    displayName: 'Zhipu GLM',
    displayNameZh: '智谱清言 (GLM)',
    category: 'china',
    protocol: 'openai_compatible',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-5.4',
    recommendedModels: ['glm-5.4', 'glm-5.3', 'glm-5.3-flash', 'glm-5.2', 'glm-4.7'],
    requiresApiKey: true,
    keyPlaceholder: '...',
  },
  {
    providerId: 'moonshot',
    displayName: 'Moonshot (Kimi)',
    displayNameZh: '月之暗面 (Kimi)',
    category: 'china',
    protocol: 'openai_compatible',
    baseUrl: 'https://api.moonshot.cn/v1',
    defaultModel: 'kimi-k3.1-pro',
    recommendedModels: [
      'kimi-k3.1-pro',
      'kimi-k3.1-pro-highspeed',
      'kimi-k3',
      'kimi-k2.7-code',
    ],
    requiresApiKey: true,
    keyPlaceholder: 'sk-...',
  },
  {
    providerId: 'doubao',
    displayName: 'Volcengine Ark (Doubao)',
    displayNameZh: '字节豆包 (火山方舟)',
    category: 'china',
    protocol: 'openai_compatible',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    defaultModel: 'doubao-seed-2-2-turbo-261215',
    recommendedModels: [
      'doubao-seed-2-2-turbo-261215',
      'deepseek-v4-1-flash-261214',
      'glm-5-4-261123',
    ],
    requiresApiKey: true,
    keyPlaceholder: '...',
  },
  {
    providerId: 'siliconflow',
    displayName: 'SiliconFlow',
    displayNameZh: '硅基流动 (SiliconFlow)',
    category: 'china',
    protocol: 'openai_compatible',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'deepseek-ai/DeepSeek-V4.1-Flash',
    recommendedModels: [
      'deepseek-ai/DeepSeek-V4.1-Flash',
      'zai-org/GLM-5.3',
      'Qwen/Qwen3.8-27B',
    ],
    requiresApiKey: true,
    keyPlaceholder: 'sk-...',
  },
  {
    providerId: 'minimax',
    displayName: 'MiniMax',
    displayNameZh: 'MiniMax',
    category: 'china',
    protocol: 'openai_compatible',
    baseUrl: 'https://api.minimax.io/v1',
    defaultModel: 'MiniMax-M4',
    recommendedModels: ['MiniMax-M4', 'MiniMax-M4-Highspeed', 'MiniMax-M3.1-Flash'],
    requiresApiKey: true,
    keyPlaceholder: 'eyJ...',
  },
  {
    providerId: 'openai',
    displayName: 'OpenAI',
    displayNameZh: 'OpenAI (GPT)',
    category: 'global',
    protocol: 'openai_compatible',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-6.3-astra',
    recommendedModels: [
      'gpt-6.3-astra',
      'gpt-6.2-astra',
      'gpt-6-luna',
      'gpt-5.4',
      'gpt-4.1-mini',
    ],
    requiresApiKey: true,
    keyPlaceholder: 'sk-...',
  },
  {
    providerId: 'anthropic',
    displayName: 'Anthropic (Claude)',
    displayNameZh: 'Anthropic (Claude)',
    category: 'global',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-5-5',
    recommendedModels: [
      'claude-sonnet-5-5',
      'claude-opus-5-5',
      'claude-haiku-5-5',
      'claude-sonnet-4-5',
    ],
    requiresApiKey: true,
    keyPlaceholder: 'sk-ant-...',
  },
  {
    providerId: 'gemini',
    displayName: 'Google Gemini',
    displayNameZh: 'Google Gemini',
    category: 'global',
    protocol: 'openai_compatible',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-helium',
    recommendedModels: [
      'gemini-helium',
      'gemini-4-neon',
      'gemini-4-hydrogen',
      'gemini-3.6-flash',
      'gemini-2.5-flash',
    ],
    requiresApiKey: true,
    keyPlaceholder: 'AIza...',
  },
  {
    providerId: 'openrouter',
    displayName: 'OpenRouter',
    displayNameZh: 'OpenRouter (聚合网关)',
    category: 'global',
    protocol: 'openai_compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'google/gemini-helium',
    recommendedModels: [
      'google/gemini-helium',
      'anthropic/claude-sonnet-5-5',
      'openai/gpt-6.3-astra',
      'deepseek/deepseek-v4-pro',
    ],
    requiresApiKey: true,
    keyPlaceholder: 'sk-or-...',
  },
  {
    providerId: 'groq',
    displayName: 'Groq',
    displayNameZh: 'Groq (高速推理)',
    category: 'global',
    protocol: 'openai_compatible',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'qwen/qwen3.8-27b',
    recommendedModels: [
      'qwen/qwen3.8-27b',
      'openai/gpt-oss-120b',
      'llama-3.3-70b-versatile',
    ],
    requiresApiKey: true,
    keyPlaceholder: 'gsk_...',
  },
  {
    providerId: 'xai',
    displayName: 'xAI (Grok)',
    displayNameZh: 'xAI (Grok)',
    category: 'global',
    protocol: 'openai_compatible',
    baseUrl: 'https://api.x.ai/v1',
    defaultModel: 'grok-4.7',
    recommendedModels: ['grok-4.7', 'grok-4.6', 'grok-4.5'],
    requiresApiKey: true,
    keyPlaceholder: 'xai-...',
  },
  {
    providerId: 'magpie',
    displayName: 'Magpie Local Gateway',
    displayNameZh: 'Magpie 本地网关',
    category: 'local',
    protocol: 'openai_compatible',
    baseUrl: 'http://127.0.0.1:3425/v1',
    defaultModel: '',
    recommendedModels: [],
    requiresApiKey: false,
    keyPlaceholder: '(默认留空；若开启网关鉴权则填 Gateway Key)',
  },
  {
    providerId: 'ollama',
    displayName: 'Ollama / LM Studio (Local)',
    displayNameZh: '本地 Ollama / LM Studio',
    category: 'local',
    protocol: 'openai_compatible',
    baseUrl: 'http://127.0.0.1:11434/v1',
    defaultModel: 'qwen2.5:14b',
    recommendedModels: ['qwen2.5:14b', 'deepseek-r1:14b', 'llama3.1:8b'],
    requiresApiKey: false,
    keyPlaceholder: '(本地模型可留空)',
  },
  {
    providerId: 'custom',
    displayName: 'Custom OpenAI / Relay API',
    displayNameZh: '自定义兼容接口 / 中转站',
    category: 'custom',
    protocol: 'openai_compatible',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    recommendedModels: [],
    requiresApiKey: true,
    keyPlaceholder: 'sk-...',
  },
];

const PROVIDER_PRESET_MAP = new Map<string, AiProviderPreset>(
  AI_PROVIDER_PRESETS.map((p) => [p.providerId, p])
);

export function listProviderPresets(): AiProviderPreset[] {
  return [...AI_PROVIDER_PRESETS];
}

export function getProviderPreset(providerId: string): AiProviderPreset | undefined {
  return PROVIDER_PRESET_MAP.get(providerId.trim().toLowerCase());
}

/** 结合显式声明、供应商 ID 与端点 URL 自动推断真实调用协议 */
export function inferProtocol(
  providerName: string,
  baseUrl: string,
  explicitProtocol?: ProviderProtocol | string | null
): ProviderProtocol {
  if (
    explicitProtocol === 'openai_compatible' ||
    explicitProtocol === 'anthropic' ||
    explicitProtocol === 'gemini'
  ) {
    return explicitProtocol;
  }
  const lowName = providerName.trim().toLowerCase();
  const lowUrl = baseUrl.trim().toLowerCase();
  if (lowName === 'anthropic' || lowUrl.includes('api.anthropic.com')) {
    return 'anthropic';
  }
  if (
    (lowUrl.includes('generativelanguage.googleapis.com') && !lowUrl.includes('/openai')) ||
    (lowName === 'gemini' && !lowUrl.includes('/openai') && lowUrl.length > 0)
  ) {
    return 'gemini';
  }
  const preset = getProviderPreset(lowName);
  if (preset) return preset.protocol;
  return 'openai_compatible';
}

/** 返回脱敏后的密钥预览（供 UI 展示已保存状态，不回显完整明文） */
export function maskApiKey(apiKey: string): string {
  const clean = apiKey.trim();
  if (!clean) return '';
  if (clean.length <= 8) {
    return clean.length >= 4 ? `${clean.slice(0, 2)}***${clean.slice(-2)}` : '****';
  }
  return `${clean.slice(0, 4)}...${clean.slice(-4)}`;
}

/** 判断给定配置是否具备可发起实时调用的凭据或本地端点 */
export function providerHasCredentials(provider: AiProviderConfig | null | undefined): boolean {
  if (!provider) return false;
  if (provider.apiKey.trim().length > 0) return true;
  const lowName = provider.providerName.trim().toLowerCase();
  const lowUrl = provider.baseUrl.trim().toLowerCase();
  return (
    lowName === 'ollama' ||
    lowName === 'magpie' ||
    lowUrl.includes('localhost') ||
    lowUrl.includes('127.0.0.1')
  );
}

export function createDefaultAiSettings(): AiSettingsStored {
  return {
    activeProvider: 'deepseek',
    temperature: 0.2,
    privacyPolicy: 'strict_summary',
    providers: {},
    updatedAt: new Date().toISOString(),
  };
}

/** 合并增量设置更新：未传 apiKey 时保留原密钥，仅当 clearApiKey=true 才清除 */
export function mergeAiSettingsUpdate(
  stored: AiSettingsStored,
  patch: AiSettingsUpdateRequest
): AiSettingsStored {
  const nextProviders: Record<string, SavedProviderProfile> = { ...stored.providers };
  if (patch.providers) {
    for (const [rawPid, profilePatch] of Object.entries(patch.providers)) {
      const pid = rawPid.trim().toLowerCase();
      if (!pid || !profilePatch) continue;
      const preset = getProviderPreset(pid);
      const prev = nextProviders[pid];
      const baseUrl =
        profilePatch.baseUrl !== undefined
          ? profilePatch.baseUrl.trim()
          : prev?.baseUrl ?? preset?.baseUrl ?? '';
      const model =
        profilePatch.model !== undefined
          ? profilePatch.model.trim()
          : prev?.model ?? preset?.defaultModel ?? '';
      const protocol = inferProtocol(pid, baseUrl, profilePatch.protocol ?? prev?.protocol);
      let apiKey = prev?.apiKey ?? '';
      if (profilePatch.clearApiKey) {
        apiKey = '';
      } else if (profilePatch.apiKey !== undefined && profilePatch.apiKey.trim().length > 0) {
        apiKey = profilePatch.apiKey.trim();
      }
      nextProviders[pid] = {
        providerName: pid,
        protocol,
        baseUrl,
        model,
        apiKey,
      };
    }
  }

  const activeProvider = patch.activeProvider?.trim().toLowerCase() || stored.activeProvider || 'deepseek';
  const rawTemp = patch.temperature !== undefined ? patch.temperature : stored.temperature;
  const temperature = Math.max(0, Math.min(1.5, Number.isFinite(rawTemp) ? rawTemp : 0.2));
  const privacyPolicy = patch.privacyPolicy ?? stored.privacyPolicy ?? 'strict_summary';

  return {
    activeProvider,
    temperature,
    privacyPolicy,
    providers: nextProviders,
    updatedAt: new Date().toISOString(),
  };
}

/** 将本地完整设置转换为前端安全视图（掩码 API Key，计算当前生效供应商是否已配置） */
export function toPublicSettingsView(stored: AiSettingsStored): AiSettingsPublicView {
  const activeId = stored.activeProvider || 'deepseek';
  const activePreset = getProviderPreset(activeId);
  const activeSaved = stored.providers[activeId];

  const publicProviders: Record<string, SavedProviderPublicView> = {};
  for (const [pid, prof] of Object.entries(stored.providers)) {
    const cleanKey = (prof.apiKey || '').trim();
    publicProviders[pid] = {
      providerName: pid,
      protocol: inferProtocol(pid, prof.baseUrl, prof.protocol),
      baseUrl: prof.baseUrl,
      model: prof.model,
      hasApiKey: cleanKey.length > 0,
      maskedApiKey: maskApiKey(cleanKey),
    };
  }

  const activeBaseUrl = activeSaved?.baseUrl || activePreset?.baseUrl || '';
  const activeModel = activeSaved?.model || activePreset?.defaultModel || '';
  const activeProtocol = inferProtocol(activeId, activeBaseUrl, activeSaved?.protocol);
  const effective = resolveEffectiveProvider(stored);
  const configured =
    providerHasCredentials(effective) &&
    (Boolean(activeSaved?.apiKey?.trim()) ||
      activeId === 'ollama' ||
      activeId === 'magpie' ||
      Boolean(activeSaved && (activeBaseUrl.includes('127.0.0.1') || activeBaseUrl.includes('localhost'))));

  return {
    activeProvider: activeId,
    temperature: stored.temperature,
    privacyPolicy: stored.privacyPolicy,
    configured,
    activeModel,
    activeBaseUrl,
    activeProtocol,
    providers: publicProviders,
    updatedAt: stored.updatedAt,
  };
}

/** 解析当前有效供应商配置（支持显式请求覆盖，并自动回填已保存密钥） */
export function resolveEffectiveProvider(
  stored: AiSettingsStored,
  override?: Partial<AiProviderConfig> | null
): AiProviderConfig {
  const pid = (override?.providerName || stored.activeProvider || 'deepseek').trim().toLowerCase();
  const preset = getProviderPreset(pid);
  const saved = stored.providers[pid];
  const baseUrl = (override?.baseUrl ?? saved?.baseUrl ?? preset?.baseUrl ?? '').trim();
  const model = (override?.model ?? saved?.model ?? preset?.defaultModel ?? '').trim();
  const protocol = inferProtocol(pid, baseUrl, override?.protocol ?? saved?.protocol);
  const apiKey = (override?.apiKey !== undefined ? override.apiKey : saved?.apiKey ?? '').trim();
  const temperature = override?.temperature ?? stored.temperature ?? 0.2;
  const privacyPolicy = override?.privacyPolicy ?? stored.privacyPolicy ?? 'strict_summary';

  return {
    providerName: pid,
    protocol,
    baseUrl,
    model,
    apiKey,
    temperature,
    privacyPolicy,
  };
}
