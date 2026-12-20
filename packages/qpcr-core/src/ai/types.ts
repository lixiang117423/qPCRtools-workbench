import type {
  AnalysisConfig,
  ChartStyleConfig,
  ExpressionAnalysisResult,
  PlateData,
  PlateKineticsReport,
  QcDiagnostic,
  QpcrProject,
  RefStabilityReport,
  StandardCurveResult,
} from '../types/index.js';

export type ProviderProtocol = 'openai_compatible' | 'anthropic' | 'gemini';
export type ProviderCategory = 'china' | 'global' | 'local' | 'custom';
export type AiPrivacyPolicy = 'strict_summary' | 'standard_metadata';
export type AiLanguage = 'zh' | 'en';
export type AiWorkbenchViewScope =
  | 'global'
  | 'plate'
  | 'kinetics'
  | 'standard_curve'
  | 'ref_genes'
  | 'expression'
  | 'design';

export interface AiProviderPreset {
  providerId: string;
  displayName: string;
  displayNameZh: string;
  category: ProviderCategory;
  protocol: ProviderProtocol;
  baseUrl: string;
  defaultModel: string;
  recommendedModels: string[];
  requiresApiKey: boolean;
  keyPlaceholder: string;
  docsHint?: string;
}

export interface AiProviderConfig {
  providerName: string;
  protocol: ProviderProtocol;
  baseUrl: string;
  model: string;
  /** 运行时密钥，严禁写入 .qpcrproj 工程文件与日志 */
  apiKey: string;
  temperature: number;
  privacyPolicy: AiPrivacyPolicy;
}

export interface SavedProviderProfile {
  providerName: string;
  protocol: ProviderProtocol;
  baseUrl: string;
  model: string;
  apiKey: string;
}

export interface SavedProviderPublicView {
  providerName: string;
  protocol: ProviderProtocol;
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  maskedApiKey: string;
}

export interface AiSettingsStored {
  activeProvider: string;
  temperature: number;
  privacyPolicy: AiPrivacyPolicy;
  providers: Record<string, SavedProviderProfile>;
  updatedAt: string;
}

export interface AiSettingsPublicView {
  activeProvider: string;
  temperature: number;
  privacyPolicy: AiPrivacyPolicy;
  configured: boolean;
  activeModel: string;
  activeBaseUrl: string;
  activeProtocol: ProviderProtocol;
  providers: Record<string, SavedProviderPublicView>;
  updatedAt: string;
}

export interface ProviderProfilePatch {
  protocol?: ProviderProtocol;
  baseUrl?: string;
  model?: string;
  apiKey?: string;
  clearApiKey?: boolean;
}

export interface AiSettingsUpdateRequest {
  activeProvider?: string;
  temperature?: number;
  privacyPolicy?: AiPrivacyPolicy;
  providers?: Record<string, ProviderProfilePatch>;
}

export interface AiModelOption {
  id: string;
  name: string;
  releaseDate: string;
}

export interface AiModelListRequest {
  providerName: string;
  protocol?: ProviderProtocol;
  baseUrl?: string;
  apiKey?: string;
  language?: AiLanguage;
}

export interface AiModelListResponse {
  ok: boolean;
  providerName: string;
  protocol: ProviderProtocol;
  source: 'live_api' | 'catalog_sync' | 'preset_fallback';
  models: string[];
  modelItems: AiModelOption[];
  defaultModel: string;
  message: string;
}

export interface AiTestConnectionRequest {
  providerName: string;
  protocol?: ProviderProtocol;
  baseUrl?: string;
  model?: string;
  apiKey?: string;
  language?: AiLanguage;
}

export interface AiTestConnectionResponse {
  ok: boolean;
  providerName: string;
  protocol: ProviderProtocol;
  model: string;
  latencyMs: number;
  message: string;
  replyPreview: string;
}

export interface EvidenceCitation {
  refId: string;
  module: string;
  label: string;
  value: string | number | boolean;
}

export interface AiGroundedContext {
  projectId: string;
  projectName: string;
  scope: AiWorkbenchViewScope;
  privacyPolicy: AiPrivacyPolicy;
  facts: Record<string, unknown>;
  citations: EvidenceCitation[];
  guardrailWarnings: string[];
  generatedAt: string;
}

export interface AiChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export type AiToolAction =
  | { tool: 'update_chart_style'; patch: Partial<ChartStyleConfig> }
  | { tool: 'update_analysis_config'; patch: Partial<AnalysisConfig> }
  | {
      tool: 'switch_view';
      view: 'plate' | 'kinetics' | 'standard_curve' | 'ref_genes' | 'expression' | 'design';
    };

export interface AiChatRequest {
  question: string;
  scope?: AiWorkbenchViewScope;
  language?: AiLanguage;
  history?: AiChatMessage[];
  provider?: AiProviderConfig | null;
}

export interface AiChatResponse {
  answer: string;
  mode: 'live_llm' | 'local_grounded_qa';
  providerUsed: string;
  modelUsed: string;
  citations: EvidenceCitation[];
  matchedGenes: Array<Record<string, unknown>>;
  suggestedQuestions: string[];
  toolActions: AiToolAction[];
  warning?: string | null;
}

export interface AiInterpretRequest {
  scope?: AiWorkbenchViewScope;
  question?: string;
  language?: AiLanguage;
  provider?: AiProviderConfig | null;
}

export interface AiPriorityGeneItem {
  gene: string;
  reason: string;
}

export interface AiInterpretResponse {
  scope: AiWorkbenchViewScope;
  mode: 'live_llm' | 'offline_deterministic_fallback';
  summary: string;
  keyFindings: string[];
  priorityGenes: AiPriorityGeneItem[];
  limitations: string[];
  citations: EvidenceCitation[];
  toolActions: AiToolAction[];
}

export interface QpcrAiWorkspaceInput {
  project: QpcrProject;
  expressionPlate: PlateData | null;
  standardCurvePlate: PlateData | null;
  standardCurves: StandardCurveResult[];
  expressionResult: ExpressionAnalysisResult | null;
  refStability: RefStabilityReport | null;
  kineticsReport: PlateKineticsReport | null;
  diagnostics: QcDiagnostic[];
}

export interface AiHttpRequest {
  url: string;
  method: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

export interface AiHttpResponse {
  status: number;
  ok: boolean;
  body: string;
}

export type AiHttpTransport = (req: AiHttpRequest) => Promise<AiHttpResponse>;

export interface ModelsDevCacheEntry {
  mtimeMs: number;
  data: Record<string, unknown>;
}

export interface ModelsDevCacheAdapter {
  load: () => Promise<ModelsDevCacheEntry | null>;
  save: (data: Record<string, unknown>) => Promise<void>;
}
