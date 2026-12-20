import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  PlugZap,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  listProviderPresets,
  type AiModelOption,
  type AiPrivacyPolicy,
  type AiProviderPreset,
  type AiSettingsPublicView,
  type AiTestConnectionResponse,
  type ProviderProtocol,
} from '@qpcrtools/core';
import { useWorkbenchStore } from '../../store/workbenchStore';
import {
  runFetchAiModels,
  runTestAiConnection,
  saveAiSettingsPatch,
} from '../../lib/aiBridge';
import { t } from '../../i18n';

export const AiSettingsModal: React.FC = () => {
  const open = useWorkbenchStore((s) => s.aiSettingsModalOpen);
  const locale = useWorkbenchStore((s) => s.locale);
  const settings = useWorkbenchStore((s) => s.aiSettings);
  const setOpen = useWorkbenchStore((s) => s.setAiSettingsModalOpen);
  const setAiSettings = useWorkbenchStore((s) => s.setAiSettings);

  const presets = useMemo(() => listProviderPresets(), []);
  const presetMap = useMemo(
    () => new Map(presets.map((p) => [p.providerId, p])),
    [presets]
  );

  const [selectedId, setSelectedId] = useState<string>('deepseek');
  const [baseUrl, setBaseUrl] = useState<string>('');
  const [model, setModel] = useState<string>('');
  const [protocol, setProtocol] = useState<ProviderProtocol>('openai_compatible');
  const [apiKeyDraft, setApiKeyDraft] = useState<string>('');
  const [clearKeyFlag, setClearKeyFlag] = useState<boolean>(false);
  const [showKey, setShowKey] = useState<boolean>(false);
  const [temperature, setTemperature] = useState<number>(0.2);
  const [privacyPolicy, setPrivacyPolicy] = useState<AiPrivacyPolicy>('strict_summary');

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<AiTestConnectionResponse | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [fetchedModels, setFetchedModels] = useState<AiModelOption[]>([]);
  const [modelsSource, setModelsSource] = useState<'live_api' | 'catalog_sync' | 'preset_fallback'>(
    'preset_fallback'
  );
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsNote, setModelsNote] = useState<string>('');
  const [modelFilter, setModelFilter] = useState<string>('');
  const fetchSeqRef = useRef<number>(0);
  const wasOpenRef = useRef<boolean>(false);

  const toFallbackItems = useCallback((preset?: AiProviderPreset): AiModelOption[] => {
    return (preset?.recommendedModels ?? []).map((id) => ({ id, name: id, releaseDate: '' }));
  }, []);

  const runFetchModels = useCallback(
    async (
      pid: string,
      opts: {
        protocol: ProviderProtocol;
        baseUrl: string;
        apiKeyDraft: string;
        clearKeyFlag: boolean;
        savedModel?: string;
      }
    ) => {
      const seq = ++fetchSeqRef.current;
      const preset = presetMap.get(pid);
      setModelsLoading(true);
      try {
        const res = await runFetchAiModels({
          providerName: pid,
          protocol: opts.protocol,
          baseUrl: opts.baseUrl.trim() || undefined,
          apiKey: opts.clearKeyFlag ? '' : opts.apiKeyDraft.trim() || undefined,
          language: locale,
        });
        if (seq !== fetchSeqRef.current) return;
        const rawItems: AiModelOption[] =
          res.modelItems && res.modelItems.length > 0
            ? res.modelItems
            : res.models.map((id) => ({ id, name: id, releaseDate: '' }));
        const items = rawItems.length > 0 ? rawItems : toFallbackItems(preset);
        const ids = items.map((m) => m.id);
        setFetchedModels(items);
        setModelsSource(res.source);
        setModelsNote(res.message);
        if (ids.length > 0) {
          const savedM = (opts.savedModel || '').trim();
          setModel((prev) => {
            const trimmed = prev.trim();
            if (!trimmed) return res.defaultModel || ids[0];
            if (ids.includes(trimmed)) return trimmed;
            // 若当前值并非用户显式保存过的自定义模型，拉到实时/官方目录后切至最新默认模型
            if (trimmed !== savedM) {
              return res.defaultModel || ids[0];
            }
            return prev;
          });
        }
      } catch (err) {
        if (seq !== fetchSeqRef.current) return;
        setFetchedModels(toFallbackItems(preset));
        setModelsSource('preset_fallback');
        setModelsNote(err instanceof Error ? err.message : String(err));
      } finally {
        if (seq === fetchSeqRef.current) {
          setModelsLoading(false);
        }
      }
    },
    [locale, presetMap, toFallbackItems]
  );

  const syncFieldsForProvider = useCallback(
    (pid: string, currentSettings: AiSettingsPublicView | null) => {
      const preset = presetMap.get(pid);
      const saved = currentSettings?.providers?.[pid];
      setBaseUrl(saved?.baseUrl || preset?.baseUrl || '');
      setModel(saved?.model || preset?.defaultModel || '');
      setProtocol(saved?.protocol || preset?.protocol || 'openai_compatible');
      setApiKeyDraft('');
      setClearKeyFlag(false);
      setShowKey(false);
      setTestResult(null);
      setErrorMsg(null);
      setModelFilter('');
      setFetchedModels(toFallbackItems(preset));
      setModelsSource('preset_fallback');
      setModelsNote('');
    },
    [locale, presetMap, toFallbackItems]
  );

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;
    const initId = settings?.activeProvider || presets[0]?.providerId || 'deepseek';
    setSelectedId(initId);
    setTemperature(settings?.temperature ?? 0.2);
    setPrivacyPolicy(settings?.privacyPolicy ?? 'strict_summary');
    setSaveNotice(null);
    syncFieldsForProvider(initId, settings);
  }, [open, settings, presets, syncFieldsForProvider]);

  // 切换供应商、已有密钥、本地网关或输入/粘贴 API Key 时，防抖自动拉取可用模型
  useEffect(() => {
    if (!open || !selectedId) return;
    const preset = presetMap.get(selectedId);
    const saved = settings?.providers?.[selectedId];
    const hasSaved = Boolean(saved?.hasApiKey && !clearKeyFlag);
    const isLocal = Boolean(
      (preset && !preset.requiresApiKey) ||
        baseUrl.includes('127.0.0.1') ||
        baseUrl.includes('localhost')
    );
    const hasTypedKey = apiKeyDraft.trim().length >= 8;
    const delayMs = hasTypedKey ? 550 : hasSaved || isLocal ? 120 : 180;
    const timer = window.setTimeout(() => {
      void runFetchModels(selectedId, {
        protocol,
        baseUrl,
        apiKeyDraft,
        clearKeyFlag,
        savedModel: saved?.model || '',
      });
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [open, selectedId, protocol, baseUrl, apiKeyDraft, clearKeyFlag, settings, presetMap, runFetchModels]);

  if (!open) return null;

  const activePreset = presetMap.get(selectedId);
  const savedProfile = settings?.providers?.[selectedId];
  const hasSavedKey = Boolean(savedProfile?.hasApiKey && !clearKeyFlag);

  const categories: Array<{
    key: AiProviderPreset['category'];
    label: string;
    items: AiProviderPreset[];
  }> = [
    {
      key: 'china',
      label: t(locale, 'settingsCatChina'),
      items: presets.filter((p) => p.category === 'china'),
    },
    {
      key: 'global',
      label: t(locale, 'settingsCatGlobal'),
      items: presets.filter((p) => p.category === 'global'),
    },
    {
      key: 'local',
      label: t(locale, 'settingsCatLocal'),
      items: presets.filter((p) => p.category === 'local'),
    },
    {
      key: 'custom',
      label: t(locale, 'settingsCatCustom'),
      items: presets.filter((p) => p.category === 'custom'),
    },
  ];

  const handleSelectProvider = (pid: string) => {
    setSelectedId(pid);
    setSaveNotice(null);
    syncFieldsForProvider(pid, settings);
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    setErrorMsg(null);
    try {
      const res = await runTestAiConnection({
        providerName: selectedId,
        protocol,
        baseUrl: baseUrl.trim(),
        model: model.trim(),
        apiKey: clearKeyFlag ? '' : apiKeyDraft.trim() || undefined,
        language: locale,
      });
      setTestResult(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setErrorMsg(null);
    setSaveNotice(null);
    try {
      const updated = await saveAiSettingsPatch({
        activeProvider: selectedId,
        temperature,
        privacyPolicy,
        providers: {
          [selectedId]: {
            protocol,
            baseUrl: baseUrl.trim(),
            model: model.trim(),
            apiKey: apiKeyDraft.trim() ? apiKeyDraft.trim() : undefined,
            clearApiKey: clearKeyFlag,
          },
        },
      });
      setAiSettings(updated);
      setApiKeyDraft('');
      setClearKeyFlag(false);
      setSaveNotice(t(locale, 'settingsSavedToast'));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const inputStyle = {
    backgroundColor: 'var(--bg-elevated)',
    border: '1px solid var(--border-subtle)',
    color: 'var(--text-primary)',
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={() => setOpen(false)}
    >
      <div
        className="flex max-h-[86vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶栏 */}
        <div
          className="flex items-start justify-between gap-3 px-5 py-3.5 border-b"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Settings className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              <span>{t(locale, 'settingsModalTitle')}</span>
            </h2>
            <p className="mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              {t(locale, 'settingsModalDesc')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-md p-1 hover:opacity-80"
            style={{ color: 'var(--text-secondary)' }}
            title={t(locale, 'closeBtn')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 主体左右双栏 */}
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          {/* 左侧：16 家 AI 供应商分类清单 */}
          <div
            className="w-full shrink-0 overflow-y-auto p-3 md:w-64 border-b md:border-b-0 md:border-r"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="space-y-3">
              {categories.map(
                (cat) =>
                  cat.items.length > 0 && (
                    <div key={cat.key}>
                      <div
                        className="mb-1 px-1.5 text-[10px] font-semibold uppercase tracking-wide"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {cat.label}
                      </div>
                      <div className="space-y-1">
                        {cat.items.map((preset) => {
                          const isSelected = preset.providerId === selectedId;
                          const isActive = settings?.activeProvider === preset.providerId;
                          const hasKey = Boolean(settings?.providers?.[preset.providerId]?.hasApiKey);
                          return (
                            <button
                              key={preset.providerId}
                              type="button"
                              onClick={() => handleSelectProvider(preset.providerId)}
                              className="flex w-full items-center justify-between gap-1.5 rounded-lg px-2.5 py-2 text-left text-xs transition"
                              style={{
                                backgroundColor: isSelected ? 'var(--accent-soft)' : 'transparent',
                                color: isSelected ? 'var(--accent)' : 'var(--text-primary)',
                                fontWeight: isSelected ? 600 : 400,
                              }}
                            >
                              <span className="truncate">
                                {locale === 'zh' ? preset.displayNameZh : preset.displayName}
                              </span>
                              <span className="flex shrink-0 items-center gap-1">
                                {hasKey && (
                                  <span
                                    className="inline-block h-2 w-2 rounded-full"
                                    style={{ backgroundColor: 'var(--success)' }}
                                    title={t(locale, 'settingsSavedBadge')}
                                  />
                                )}
                                {isActive && (
                                  <span
                                    className="rounded px-1 py-0.5 text-[9px] font-semibold text-white"
                                    style={{ backgroundColor: 'var(--accent)' }}
                                  >
                                    {t(locale, 'settingsActiveBadge')}
                                  </span>
                                )}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )
              )}
            </div>
          </div>

          {/* 右侧：当前选中供应商配置表单 */}
          <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-semibold">
                  {activePreset
                    ? locale === 'zh'
                      ? activePreset.displayNameZh
                      : activePreset.displayName
                    : selectedId}
                </div>
                <div className="mt-0.5 font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {selectedId} · protocol: {protocol}
                </div>
              </div>
              {hasSavedKey && savedProfile?.maskedApiKey && (
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium"
                  style={{
                    backgroundColor: 'var(--success-soft)',
                    color: 'var(--success)',
                  }}
                >
                  <KeyRound className="w-3 h-3" />
                  <span>{t(locale, 'settingsSavedBadge')}:</span>
                  <code className="font-mono">{savedProfile.maskedApiKey}</code>
                </span>
              )}
            </div>

            {/* API Key */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="font-medium">{t(locale, 'settingsApiKeyLabel')}</label>
                {hasSavedKey && (
                  <button
                    type="button"
                    onClick={() => {
                      setClearKeyFlag(true);
                      setApiKeyDraft('');
                    }}
                    className="flex items-center gap-1 text-[11px] hover:underline"
                    style={{ color: 'var(--danger)' }}
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>{t(locale, 'settingsClearKeyBtn')}</span>
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type={showKey ? 'text' : 'password'}
                  value={apiKeyDraft}
                  onChange={(e) => {
                    setApiKeyDraft(e.target.value);
                    if (clearKeyFlag) setClearKeyFlag(false);
                  }}
                  placeholder={
                    hasSavedKey
                      ? t(locale, 'settingsKeyKeepHint')
                      : locale === 'en' &&
                          activePreset?.keyPlaceholder &&
                          /[\u4e00-\u9fff]/.test(activePreset.keyPlaceholder)
                        ? '(Optional for local gateway / Ollama)'
                        : activePreset?.keyPlaceholder || 'sk-...'
                  }
                  className="flex-1 rounded-lg px-3 py-2 font-mono text-xs outline-none"
                  style={inputStyle}
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  className="rounded-lg p-2 hover:opacity-80"
                  style={inputStyle}
                  title={showKey ? 'Hide' : 'Show'}
                >
                  {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            {/* 默认模型（实时获取 + models.dev 目录 + 搜索 + 自定义输入） */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <label className="font-medium">{t(locale, 'settingsModelLabel')}</label>
                  <span
                    className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                    style={{
                      backgroundColor:
                        modelsSource === 'live_api'
                          ? 'var(--success-soft)'
                          : modelsSource === 'catalog_sync'
                            ? 'var(--accent-soft)'
                            : 'var(--bg-elevated)',
                      color:
                        modelsSource === 'live_api'
                          ? 'var(--success)'
                          : modelsSource === 'catalog_sync'
                            ? 'var(--accent)'
                            : 'var(--text-secondary)',
                    }}
                  >
                    {modelsSource === 'live_api'
                      ? `${t(locale, 'settingsModelsLiveBadge')} (${fetchedModels.length})`
                      : modelsSource === 'catalog_sync'
                        ? `${t(locale, 'settingsModelsCatalogBadge')} (${fetchedModels.length})`
                        : `${t(locale, 'settingsModelsPresetBadge')} (${fetchedModels.length})`}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={modelsLoading}
                  onClick={() =>
                    void runFetchModels(selectedId, {
                      protocol,
                      baseUrl,
                      apiKeyDraft,
                      clearKeyFlag,
                      savedModel: savedProfile?.model || '',
                    })
                  }
                  className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] border hover:opacity-85 disabled:opacity-40"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--accent)',
                  }}
                >
                  <RefreshCw className={`w-3 h-3 ${modelsLoading ? 'animate-spin' : ''}`} />
                  <span>
                    {modelsLoading
                      ? t(locale, 'settingsFetchingModelsBtn')
                      : t(locale, 'settingsFetchModelsBtn')}
                  </span>
                </button>
              </div>

              {fetchedModels.length > 0 && (
                <div className="space-y-1.5">
                  {fetchedModels.length > 10 && (
                    <div className="relative">
                      <Search
                        className="w-3 h-3 pointer-events-none absolute left-2.5 top-2.5"
                        style={{ color: 'var(--text-muted)' }}
                      />
                      <input
                        value={modelFilter}
                        onChange={(e) => setModelFilter(e.target.value)}
                        placeholder={t(locale, 'settingsModelSearchPlaceholder')}
                        className="w-full rounded-lg py-1.5 pl-7 pr-2.5 text-xs outline-none"
                        style={inputStyle}
                      />
                    </div>
                  )}
                  <select
                    aria-label={t(locale, 'settingsSelectDefaultModel')}
                    value={fetchedModels.some((m) => m.id === model) ? model : '__custom__'}
                    onChange={(e) => {
                      if (e.target.value !== '__custom__') {
                        setModel(e.target.value);
                      }
                    }}
                    className="w-full rounded-lg px-2.5 py-2 font-mono text-xs outline-none"
                    style={inputStyle}
                  >
                    {!fetchedModels.some((m) => m.id === model) && model.trim() && (
                      <option value="__custom__">{model} (custom)</option>
                    )}
                    {fetchedModels
                      .filter((m) => {
                        const q = modelFilter.trim().toLowerCase();
                        return (
                          !q ||
                          m.id.toLowerCase().includes(q) ||
                          m.name.toLowerCase().includes(q)
                        );
                      })
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name && m.name.toLowerCase() !== m.id.toLowerCase()
                            ? `${m.name}  [${m.id}]`
                            : m.id}
                        </option>
                      ))}
                  </select>
                </div>
              )}

              <input
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder={
                  activePreset?.defaultModel || t(locale, 'settingsCustomModelPlaceholder')
                }
                className="w-full rounded-lg px-3 py-2 font-mono text-xs outline-none"
                style={inputStyle}
              />

              {modelsNote && (
                <div
                  className="text-[11px]"
                  style={{
                    color:
                      modelsSource === 'live_api' ? 'var(--success)' : 'var(--text-secondary)',
                  }}
                >
                  {modelsNote}
                </div>
              )}
            </div>

            {/* Base URL */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="font-medium">{t(locale, 'settingsBaseUrlLabel')}</label>
                {activePreset && baseUrl !== activePreset.baseUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setBaseUrl(activePreset.baseUrl);
                      setProtocol(activePreset.protocol);
                    }}
                    className="flex items-center gap-1 text-[11px] hover:underline"
                    style={{ color: 'var(--accent)' }}
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>{t(locale, 'settingsResetUrlBtn')}</span>
                  </button>
                )}
              </div>
              <input
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder={activePreset?.baseUrl || 'https://api.openai.com/v1'}
                className="w-full rounded-lg px-3 py-2 font-mono text-xs outline-none"
                style={inputStyle}
              />
            </div>

            {/* 协议与 Temperature */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="block font-medium">{t(locale, 'settingsProtocolLabel')}</label>
                <select
                  value={protocol}
                  onChange={(e) => setProtocol(e.target.value as ProviderProtocol)}
                  className="w-full rounded-lg px-2.5 py-2 text-xs outline-none"
                  style={inputStyle}
                >
                  <option value="openai_compatible">OpenAI Compatible (/chat/completions)</option>
                  <option value="anthropic">Anthropic Native (/v1/messages)</option>
                  <option value="gemini">Google Gemini Native (:generateContent)</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="flex items-center justify-between font-medium">
                  <span>{t(locale, 'settingsTempLabel')}</span>
                  <span className="font-mono tabular-nums">{temperature.toFixed(1)}</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.1}
                  value={temperature}
                  onChange={(e) => setTemperature(Number(e.target.value))}
                  className="mt-2 w-full"
                />
              </div>
            </div>

            {/* 隐私策略 */}
            <div
              className="space-y-1.5 rounded-xl p-3"
              style={{ backgroundColor: 'var(--bg-elevated)' }}
            >
              <div className="flex items-center gap-1.5 font-medium">
                <ShieldCheck className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                <span>{t(locale, 'settingsPrivacyLabel')}</span>
              </div>
              <select
                value={privacyPolicy}
                onChange={(e) => setPrivacyPolicy(e.target.value as AiPrivacyPolicy)}
                className="w-full rounded-lg px-2.5 py-1.5 text-xs outline-none"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                <option value="strict_summary">{t(locale, 'settingsPrivacyStrict')}</option>
                <option value="standard_metadata">{t(locale, 'settingsPrivacyMeta')}</option>
              </select>
            </div>

            {/* 反馈提示区 */}
            {testResult && (
              <div
                className="rounded-lg p-2.5 text-xs"
                style={{
                  backgroundColor: testResult.ok ? 'var(--success-soft)' : 'var(--danger-soft)',
                  color: testResult.ok ? 'var(--success)' : 'var(--danger)',
                }}
              >
                <div className="font-semibold">
                  {testResult.ok ? '✓ ' : '✕ '}
                  {testResult.message} ({testResult.latencyMs} ms · {testResult.model})
                </div>
                {testResult.replyPreview && (
                  <div className="mt-0.5 font-mono text-[11px] opacity-85">
                    {testResult.replyPreview}
                  </div>
                )}
              </div>
            )}

            {saveNotice && (
              <div
                className="flex items-center gap-1.5 rounded-lg p-2.5 text-xs font-medium"
                style={{
                  backgroundColor: 'var(--success-soft)',
                  color: 'var(--success)',
                }}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{saveNotice}</span>
              </div>
            )}

            {errorMsg && (
              <div
                className="rounded-lg p-2.5 text-xs"
                style={{
                  backgroundColor: 'var(--danger-soft)',
                  color: 'var(--danger)',
                }}
              >
                {errorMsg}
              </div>
            )}
          </div>
        </div>

        {/* 底部操作栏 */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-t"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <button
            type="button"
            disabled={testing || saving}
            onClick={() => void handleTest()}
            className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium border hover:opacity-85 disabled:opacity-40"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            <PlugZap className="w-3.5 h-3.5" />
            <span>{testing ? t(locale, 'settingsTestingBtn') : t(locale, 'settingsTestBtn')}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg px-3 py-1.5 text-xs border hover:opacity-85"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              {t(locale, 'closeBtn')}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-medium text-white disabled:opacity-40"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? t(locale, 'settingsSavingBtn') : t(locale, 'settingsSaveBtn')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
