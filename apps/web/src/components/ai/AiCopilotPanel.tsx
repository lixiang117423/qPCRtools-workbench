import React, { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  MessageSquare,
  RefreshCw,
  Send,
  Settings,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { buildSuggestedQuestions } from '@qpcrtools/core';
import { useWorkbenchStore } from '../../store/workbenchStore';
import { t, type Locale } from '../../i18n';

function renderRichInline(text: string): ReactNode[] {
  const tokenRe = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  const parts = text.split(tokenRe);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4 && !/^\*+$/.test(part)) {
      return (
        <strong key={idx} className="font-semibold">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2 && !/^\*+$/.test(part)) {
      return (
        <em key={idx} className="italic" style={{ fontFamily: '"Times New Roman", serif' }}>
          {part.slice(1, -1)}
        </em>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded px-1 py-0.5 font-mono text-[11px]"
          style={{ backgroundColor: 'var(--bg-elevated)' }}
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
  const cells = splitTableRow(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function renderMarkdownBlocks(rawText: string, locale: Locale): ReactNode {
  const clean = rawText.trim();
  if (!clean) {
    return (
      <p className="italic" style={{ color: 'var(--text-secondary)' }}>
        {locale === 'en'
          ? 'No text was returned by the model. Please retry or check AI settings.'
          : '模型未返回正文内容，请重试或在「AI 设置」中检查模型配置。'}
      </p>
    );
  }

  const lines = clean.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    // 代码围栏块
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push(
        <pre
          key={`code-${i}`}
          className="overflow-x-auto rounded-lg p-2 font-mono text-[11px]"
          style={{ backgroundColor: 'var(--bg-elevated)' }}
        >
          <code>{codeLines.join('\n')}</code>
        </pre>
      );
      continue;
    }

    // 标题行
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const cls = level <= 2 ? 'pt-1 text-xs font-semibold' : 'pt-0.5 text-[11px] font-semibold';
      blocks.push(
        <div key={`h-${i}`} className={cls} style={{ color: 'var(--text-primary)' }}>
          {renderRichInline(headingMatch[2])}
        </div>
      );
      i += 1;
      continue;
    }

    // 水平分隔线
    if (/^([-*_])\1{2,}$/.test(trimmed)) {
      blocks.push(
        <hr key={`hr-${i}`} className="my-1" style={{ borderColor: 'var(--border-subtle)' }} />
      );
      i += 1;
      continue;
    }

    // GFM 表格
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(lines[i]);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().includes('|')) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      blocks.push(
        <div
          key={`tbl-${i}`}
          className="overflow-x-auto rounded-lg border"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <table className="w-full border-collapse text-[11px] tabular-nums">
            <thead>
              <tr style={{ backgroundColor: 'var(--bg-elevated)' }}>
                {headers.map((h, hIdx) => (
                  <th
                    key={hIdx}
                    className="px-2 py-1 text-left font-semibold"
                    style={{
                      color: 'var(--text-primary)',
                      borderBottom: '1px solid var(--border-subtle)',
                    }}
                  >
                    {renderRichInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rIdx) => (
                <tr
                  key={rIdx}
                  style={{
                    borderBottom:
                      rIdx < rows.length - 1 ? '1px solid var(--border-subtle)' : undefined,
                  }}
                >
                  {headers.map((_, cIdx) => (
                    <td key={cIdx} className="px-2 py-1 align-top">
                      {renderRichInline(row[cIdx] ?? '')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // 无序列表
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="list-disc space-y-1 pl-4">
          {items.map((item, idx) => (
            <li key={idx}>{renderRichInline(item)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // 有序列表
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+[.)]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="list-decimal space-y-1 pl-4">
          {items.map((item, idx) => (
            <li key={idx}>{renderRichInline(item)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // 引用块
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={`bq-${i}`}
          className="border-l-2 pl-2.5 text-[11px]"
          style={{
            borderColor: 'var(--accent)',
            color: 'var(--text-secondary)',
          }}
        >
          {renderRichInline(quoteLines.join(' '))}
        </blockquote>
      );
      continue;
    }

    // 普通段落
    const paraLines: string[] = [line];
    i += 1;
    while (i < lines.length) {
      const nxt = lines[i].trim();
      if (
        !nxt ||
        nxt.startsWith('```') ||
        /^#{1,4}\s+/.test(nxt) ||
        /^[-*•]\s+/.test(nxt) ||
        /^\d+[.)]\s+/.test(nxt) ||
        nxt.startsWith('>') ||
        (nxt.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(lines[i]);
      i += 1;
    }
    blocks.push(
      <p key={`p-${i}`} className="whitespace-pre-wrap">
        {renderRichInline(paraLines.join('\n'))}
      </p>
    );
  }

  return blocks;
}

export const AiCopilotPanel: React.FC = () => {
  const project = useWorkbenchStore((s) => s.project);
  const derived = useWorkbenchStore((s) => s.derived);
  const locale = useWorkbenchStore((s) => s.locale);
  const activeView = useWorkbenchStore((s) => s.activeView);
  const aiSettings = useWorkbenchStore((s) => s.aiSettings);
  const chatTurns = useWorkbenchStore((s) => s.aiChatTurns);
  const chatLoading = useWorkbenchStore((s) => s.aiChatLoading);
  const briefResult = useWorkbenchStore((s) => s.aiBriefResult);
  const briefLoading = useWorkbenchStore((s) => s.aiBriefLoading);

  const setAiCopilotOpen = useWorkbenchStore((s) => s.setAiCopilotOpen);
  const setAiSettingsModalOpen = useWorkbenchStore((s) => s.setAiSettingsModalOpen);
  const askAiQuestion = useWorkbenchStore((s) => s.askAiQuestion);
  const clearAiChat = useWorkbenchStore((s) => s.clearAiChat);
  const refreshAiBrief = useWorkbenchStore((s) => s.refreshAiBrief);

  const [tab, setTab] = useState<'chat' | 'brief'>('chat');
  const [input, setInput] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatTurns, chatLoading]);

  const starterQuestions = useMemo(
    () =>
      buildSuggestedQuestions(
        {
          project,
          expressionPlate: derived.expressionPlate,
          standardCurvePlate: derived.standardCurvePlate,
          standardCurves: derived.standardCurves,
          expressionResult: derived.expressionResult,
          refStability: derived.refStability,
          kineticsReport: derived.kineticsReport,
          diagnostics: derived.diagnostics,
        },
        locale
      ),
    [project, derived, locale]
  );

  const handleSend = async (textOverride?: string) => {
    const q = (textOverride ?? input).trim();
    if (!q || chatLoading) return;
    if (!textOverride) setInput('');
    await askAiQuestion(q);
  };

  const cardStyle = {
    backgroundColor: 'var(--bg-surface)',
    border: '1px solid var(--border-subtle)',
  };

  return (
    <aside
      className="flex w-[380px] shrink-0 flex-col border-l overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* 头部标题 + 隐私徽章 + 关闭 */}
      <div
        className="px-3 pt-3 pb-2 space-y-2 border-b"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold">
            <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
            <span>{t(locale, 'aiTitle')}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span
              className="rounded px-1.5 py-0.5 text-[10px] font-medium"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              {t(locale, 'privacyBadge')}
            </span>
            <button
              type="button"
              onClick={() => setAiCopilotOpen(false)}
              className="rounded p-1 hover:opacity-80"
              style={{ color: 'var(--text-muted)' }}
              title={t(locale, 'closeBtn')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 紧凑型已保存 AI 供应商状态条 */}
        <div
          className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[11px]"
          style={{ backgroundColor: 'var(--bg-elevated)' }}
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <span
              className="inline-block h-2 w-2 shrink-0 rounded-full"
              style={{
                backgroundColor: aiSettings?.configured ? 'var(--success)' : 'var(--text-muted)',
              }}
            />
            <span className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>
              {aiSettings?.configured
                ? `${aiSettings.activeProvider} · ${aiSettings.activeModel}`
                : t(locale, 'aiLocalModeLabel')}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setAiSettingsModalOpen(true)}
            className="flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium border hover:opacity-85"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--accent)',
            }}
          >
            <Settings className="w-3 h-3" />
            <span>{t(locale, 'aiConfigureBtn')}</span>
          </button>
        </div>

        {/* 双页签切换：智能问答 vs 模块解读 */}
        <div className="flex items-center justify-between gap-1.5">
          <div
            className="grid flex-1 grid-cols-2 rounded-lg p-0.5 text-[11px]"
            style={{ backgroundColor: 'var(--bg-elevated)' }}
          >
            <button
              type="button"
              onClick={() => setTab('chat')}
              className="flex items-center justify-center gap-1 rounded-md py-1 font-medium transition"
              style={{
                backgroundColor: tab === 'chat' ? 'var(--bg-surface)' : 'transparent',
                color: tab === 'chat' ? 'var(--accent)' : 'var(--text-secondary)',
                boxShadow: tab === 'chat' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
              }}
            >
              <MessageSquare className="w-3 h-3" />
              <span>{t(locale, 'aiTabChat')}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('brief')}
              className="flex items-center justify-center gap-1 rounded-md py-1 font-medium transition"
              style={{
                backgroundColor: tab === 'brief' ? 'var(--bg-surface)' : 'transparent',
                color: tab === 'brief' ? 'var(--accent)' : 'var(--text-secondary)',
                boxShadow: tab === 'brief' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
              }}
            >
              <Sparkles className="w-3 h-3" />
              <span>{t(locale, 'aiTabBrief')}</span>
            </button>
          </div>
          {tab === 'chat' && chatTurns.length > 0 && (
            <button
              type="button"
              onClick={clearAiChat}
              className="rounded-md p-1.5 text-[11px] border hover:opacity-80"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
              title={t(locale, 'aiClearChatBtn')}
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* 内容区 */}
      {tab === 'chat' ? (
        <>
          <div className="flex-1 space-y-3 overflow-y-auto p-3 text-xs leading-relaxed">
            {chatTurns.length === 0 ? (
              <div className="space-y-3">
                <div
                  className="rounded-xl p-3"
                  style={{ backgroundColor: 'var(--bg-elevated)' }}
                >
                  <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {t(locale, 'aiChatWelcomeTitle')}
                  </div>
                  <p
                    className="mt-1 text-[11px] leading-relaxed"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {t(locale, 'aiChatWelcomeDesc')}
                  </p>
                </div>

                <div className="space-y-1.5">
                  {starterQuestions.map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={chatLoading}
                      onClick={() => void handleSend(q)}
                      className="block w-full rounded-lg px-2.5 py-2 text-left text-[11px] transition hover:opacity-85 disabled:opacity-40"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        border: '1px solid var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {chatTurns.map((turn) => (
                  <div
                    key={turn.id}
                    className={turn.role === 'user' ? 'flex justify-end' : 'space-y-1.5'}
                  >
                    {turn.role === 'user' ? (
                      <div
                        className="max-w-[88%] rounded-2xl rounded-tr-sm px-3 py-2 text-xs text-white"
                        style={{ backgroundColor: 'var(--accent)' }}
                      >
                        {turn.content}
                      </div>
                    ) : (
                      <div className="space-y-2 rounded-xl p-3" style={cardStyle}>
                        <div className="flex items-center justify-between gap-2 text-[10px]">
                          <span
                            className="rounded px-1.5 py-0.5 font-medium"
                            style={{
                              backgroundColor:
                                turn.mode === 'live_llm'
                                  ? 'var(--success-soft)'
                                  : 'var(--accent-soft)',
                              color:
                                turn.mode === 'live_llm' ? 'var(--success)' : 'var(--accent)',
                            }}
                          >
                            {turn.mode === 'live_llm'
                              ? t(locale, 'aiLiveBadge')
                              : t(locale, 'aiLocalBadge')}
                          </span>
                          {turn.modelUsed && (
                            <span
                              className="truncate font-mono"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {turn.modelUsed}
                            </span>
                          )}
                        </div>

                        {turn.warning && (
                          <div
                            className="flex items-start gap-1.5 rounded-md p-2 text-[11px]"
                            style={{
                              backgroundColor: 'var(--warning-soft)',
                              color: 'var(--warning)',
                            }}
                          >
                            <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                            <span>{turn.warning}</span>
                          </div>
                        )}

                        {turn.toolActions && turn.toolActions.length > 0 && (
                          <div
                            className="flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium"
                            style={{
                              backgroundColor: 'var(--success-soft)',
                              color: 'var(--success)',
                            }}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>{t(locale, 'aiAppliedActionBadge')}</span>
                          </div>
                        )}

                        <div
                          className="space-y-1.5 leading-relaxed"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {renderMarkdownBlocks(turn.content, locale)}
                        </div>

                        {turn.citations && turn.citations.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-1">
                            {turn.citations.slice(0, 6).map((c) => (
                              <span
                                key={c.refId}
                                className="rounded px-1.5 py-0.5 text-[10px] tabular-nums"
                                style={{
                                  backgroundColor: 'var(--bg-elevated)',
                                  color: 'var(--text-secondary)',
                                }}
                              >
                                {c.label}:{' '}
                                <strong style={{ color: 'var(--text-primary)' }}>
                                  {String(c.value)}
                                </strong>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
                {chatLoading && (
                  <div
                    className="rounded-xl p-3 text-[11px]"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {t(locale, 'aiSendingBtn')}
                  </div>
                )}
                <div ref={endRef} />
              </>
            )}
          </div>

          {/* 底部提问输入框 */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
            className="flex items-center gap-1.5 p-2.5 border-t"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t(locale, 'aiChatPlaceholder')}
              disabled={chatLoading}
              className="min-w-0 flex-1 rounded-lg px-2.5 py-2 text-xs border outline-none disabled:opacity-50"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
            <button
              type="submit"
              disabled={chatLoading || !input.trim()}
              className="flex shrink-0 items-center gap-1 rounded-lg px-3 py-2 text-xs font-medium text-white disabled:opacity-40"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Send className="w-3 h-3" />
              <span>{t(locale, 'aiSendBtn')}</span>
            </button>
          </form>
        </>
      ) : (
        <div className="flex-1 space-y-3 overflow-y-auto p-3 text-xs leading-relaxed">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              {t(locale, 'aiCurrentScopeLabel')}:{' '}
              <strong className="font-mono" style={{ color: 'var(--text-primary)' }}>
                {activeView}
              </strong>
            </span>
            <button
              type="button"
              disabled={briefLoading}
              onClick={() => void refreshAiBrief()}
              className="flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium text-white disabled:opacity-40"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <RefreshCw className={`w-3 h-3 ${briefLoading ? 'animate-spin' : ''}`} />
              <span>{briefLoading ? t(locale, 'interpretingBtn') : t(locale, 'aiRefreshBriefBtn')}</span>
            </button>
          </div>

          {briefResult ? (
            <div className="space-y-3">
              <div className="rounded-xl p-3" style={cardStyle}>
                <div
                  className="mb-1 flex items-center justify-between text-[11px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <span>{t(locale, 'aiSummaryTitle')}</span>
                  <span className="font-mono">{briefResult.mode}</span>
                </div>
                <p style={{ color: 'var(--text-primary)' }}>{briefResult.summary}</p>
              </div>

              {briefResult.citations.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {briefResult.citations.map((c) => (
                    <span
                      key={c.refId}
                      className="rounded-md px-2 py-1 text-[11px] tabular-nums"
                      style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                    >
                      {c.label}: {String(c.value)}
                    </span>
                  ))}
                </div>
              )}

              <div className="rounded-xl p-3" style={cardStyle}>
                <div className="mb-1.5 font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {t(locale, 'aiFindingsTitle')}
                </div>
                <ul
                  className="list-disc space-y-1 pl-4"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {briefResult.keyFindings.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>

              {briefResult.priorityGenes.length > 0 && (
                <div className="rounded-xl p-3" style={cardStyle}>
                  <div className="mb-1.5 font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {t(locale, 'aiCandidatesTitle')}
                  </div>
                  <div className="space-y-1.5">
                    {briefResult.priorityGenes.map((g) => (
                      <div
                        key={g.gene}
                        className="rounded p-2"
                        style={{ backgroundColor: 'var(--bg-elevated)' }}
                      >
                        <div className="font-mono font-semibold italic">{g.gene}</div>
                        <div style={{ color: 'var(--text-secondary)' }}>{g.reason}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="rounded-xl p-3" style={cardStyle}>
                <div className="mb-1 font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {t(locale, 'aiLimitationsTitle')}
                </div>
                <ul
                  className="list-disc space-y-1 pl-4"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {briefResult.limitations.map((lim, idx) => (
                    <li key={idx}>{lim}</li>
                  ))}
                </ul>
              </div>
            </div>
          ) : (
            <div
              className="rounded-xl p-4 text-xs leading-relaxed"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                color: 'var(--text-secondary)',
              }}
            >
              {t(locale, 'aiEmptyHint')}
            </div>
          )}
        </div>
      )}
    </aside>
  );
};
