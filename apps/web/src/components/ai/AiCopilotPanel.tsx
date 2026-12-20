import React, { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  GripVertical,
  MessageSquare,
  PanelRight,
  PictureInPicture2,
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

const LAYOUT_STORAGE_KEY = 'qpcrtools.ai.panel_layout.v1';
const DEFAULT_DOCKED_WIDTH = 400;
const MIN_PANEL_WIDTH = 320;
const MIN_FLOAT_HEIGHT = 340;
const DEFAULT_FLOAT_WIDTH = 460;
const DEFAULT_FLOAT_HEIGHT = 620;

interface FloatingRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

type ResizeDirection = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

function getMaxDockedWidth(): number {
  if (typeof window === 'undefined') return 960;
  return Math.max(420, Math.min(960, Math.floor(window.innerWidth * 0.72)));
}

function clampFloatingRect(rect: FloatingRect): FloatingRect {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
  const maxW = Math.max(MIN_PANEL_WIDTH, vw - 32);
  const maxH = Math.max(MIN_FLOAT_HEIGHT, vh - 64);
  const width = Math.max(MIN_PANEL_WIDTH, Math.min(maxW, Math.round(rect.width)));
  const height = Math.max(MIN_FLOAT_HEIGHT, Math.min(maxH, Math.round(rect.height)));
  const x = Math.max(12, Math.min(vw - width - 12, Math.round(rect.x)));
  const y = Math.max(52, Math.min(vh - Math.min(height, 120) - 12, Math.round(rect.y)));
  return { x, y, width, height };
}

function loadSavedLayout(): { dockedWidth: number; floating: boolean; rect: FloatingRect } {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
  const fallbackRect = clampFloatingRect({
    x: vw - DEFAULT_FLOAT_WIDTH - 24,
    y: Math.max(60, vh - DEFAULT_FLOAT_HEIGHT - 48),
    width: DEFAULT_FLOAT_WIDTH,
    height: DEFAULT_FLOAT_HEIGHT,
  });
  try {
    const raw = window.localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (!raw) return { dockedWidth: DEFAULT_DOCKED_WIDTH, floating: false, rect: fallbackRect };
    const parsed = JSON.parse(raw) as Partial<{
      dockedWidth: number;
      floating: boolean;
      x: number;
      y: number;
      width: number;
      height: number;
    }>;
    const dockedWidth =
      typeof parsed.dockedWidth === 'number' && Number.isFinite(parsed.dockedWidth)
        ? Math.max(MIN_PANEL_WIDTH, Math.min(getMaxDockedWidth(), Math.round(parsed.dockedWidth)))
        : DEFAULT_DOCKED_WIDTH;
    const rect =
      typeof parsed.x === 'number' &&
      typeof parsed.y === 'number' &&
      typeof parsed.width === 'number' &&
      typeof parsed.height === 'number'
        ? clampFloatingRect({
            x: parsed.x,
            y: parsed.y,
            width: parsed.width,
            height: parsed.height,
          })
        : fallbackRect;
    return { dockedWidth, floating: Boolean(parsed.floating), rect };
  } catch {
    return { dockedWidth: DEFAULT_DOCKED_WIDTH, floating: false, rect: fallbackRect };
  }
}

function saveLayout(dockedWidth: number, floating: boolean, rect: FloatingRect): void {
  try {
    window.localStorage.setItem(
      LAYOUT_STORAGE_KEY,
      JSON.stringify({
        dockedWidth: Math.round(dockedWidth),
        floating,
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      })
    );
  } catch {
    // 忽略隐私模式或配额异常
  }
}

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

  const aiPanelWidth = useWorkbenchStore((s) => s.aiPanelWidth);
  const aiPanelFloating = useWorkbenchStore((s) => s.aiPanelFloating);
  const setAiCopilotOpen = useWorkbenchStore((s) => s.setAiCopilotOpen);
  const setAiPanelWidth = useWorkbenchStore((s) => s.setAiPanelWidth);
  const setAiPanelFloating = useWorkbenchStore((s) => s.setAiPanelFloating);
  const setAiSettingsModalOpen = useWorkbenchStore((s) => s.setAiSettingsModalOpen);
  const askAiQuestion = useWorkbenchStore((s) => s.askAiQuestion);
  const clearAiChat = useWorkbenchStore((s) => s.clearAiChat);
  const refreshAiBrief = useWorkbenchStore((s) => s.refreshAiBrief);

  const [tab, setTab] = useState<'chat' | 'brief'>('chat');
  const [input, setInput] = useState('');
  const [floatRect, setFloatRect] = useState<FloatingRect>(() => loadSavedLayout().rect);
  const [isDragging, setIsDragging] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);
  const floatRectRef = useRef<FloatingRect>(floatRect);
  const dockedWidthRef = useRef<number>(aiPanelWidth);

  useEffect(() => {
    floatRectRef.current = floatRect;
  }, [floatRect]);

  useEffect(() => {
    dockedWidthRef.current = aiPanelWidth;
  }, [aiPanelWidth]);

  // 视口缩放时自动收敛停靠宽度与浮动坐标，防止面板越界
  useEffect(() => {
    const onResize = () => {
      const maxW = getMaxDockedWidth();
      if (dockedWidthRef.current > maxW) {
        setAiPanelWidth(maxW);
      }
      setFloatRect((prev) => clampFloatingRect(prev));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [setAiPanelWidth]);

  // 组件卸载时兜底恢复全局鼠标样式
  useEffect(() => {
    return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, []);

  const startDockedWidthDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const startX = e.clientX;
      const startW = dockedWidthRef.current;
      const maxW = getMaxDockedWidth();
      setIsDragging(true);
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      const onMove = (ev: PointerEvent) => {
        const nextW = Math.max(MIN_PANEL_WIDTH, Math.min(maxW, startW + (startX - ev.clientX)));
        dockedWidthRef.current = nextW;
        setAiPanelWidth(nextW);
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        setIsDragging(false);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        saveLayout(dockedWidthRef.current, false, floatRectRef.current);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [setAiPanelWidth]
  );

  const resetDockedWidth = useCallback(() => {
    dockedWidthRef.current = DEFAULT_DOCKED_WIDTH;
    setAiPanelWidth(DEFAULT_DOCKED_WIDTH);
    saveLayout(DEFAULT_DOCKED_WIDTH, false, floatRectRef.current);
  }, [setAiPanelWidth]);

  const startFloatingMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, input, select, textarea, a')) return;
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const startRect = floatRectRef.current;
    setIsDragging(true);
    document.body.style.cursor = 'grabbing';
    document.body.style.userSelect = 'none';

    const onMove = (ev: PointerEvent) => {
      const next = clampFloatingRect({
        ...startRect,
        x: startRect.x + (ev.clientX - startX),
        y: startRect.y + (ev.clientY - startY),
      });
      floatRectRef.current = next;
      setFloatRect(next);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setIsDragging(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      saveLayout(dockedWidthRef.current, true, floatRectRef.current);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }, []);

  const startFloatingResize = useCallback((dir: ResizeDirection, e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const startRect = floatRectRef.current;
    const cursorMap: Record<ResizeDirection, string> = {
      n: 'ns-resize',
      s: 'ns-resize',
      e: 'ew-resize',
      w: 'ew-resize',
      ne: 'nesw-resize',
      sw: 'nesw-resize',
      nw: 'nwse-resize',
      se: 'nwse-resize',
    };
    setIsDragging(true);
    document.body.style.cursor = cursorMap[dir];
    document.body.style.userSelect = 'none';

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      let { x, y, width, height } = startRect;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const maxW = Math.max(MIN_PANEL_WIDTH, vw - 32);
      const maxH = Math.max(MIN_FLOAT_HEIGHT, vh - 64);

      if (dir.includes('e')) {
        width = Math.max(MIN_PANEL_WIDTH, Math.min(maxW, startRect.width + dx));
      }
      if (dir.includes('w')) {
        const rightEdge = startRect.x + startRect.width;
        const proposedW = Math.max(MIN_PANEL_WIDTH, Math.min(maxW, startRect.width - dx));
        x = Math.max(12, rightEdge - proposedW);
        width = rightEdge - x;
      }
      if (dir.includes('s')) {
        height = Math.max(MIN_FLOAT_HEIGHT, Math.min(maxH, startRect.height + dy));
      }
      if (dir.includes('n')) {
        const bottomEdge = startRect.y + startRect.height;
        const proposedH = Math.max(MIN_FLOAT_HEIGHT, Math.min(maxH, startRect.height - dy));
        y = Math.max(52, bottomEdge - proposedH);
        height = bottomEdge - y;
      }

      const clamped = clampFloatingRect({ x, y, width, height });
      floatRectRef.current = clamped;
      setFloatRect(clamped);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setIsDragging(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      saveLayout(dockedWidthRef.current, true, floatRectRef.current);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }, []);

  const handleToggleFloating = () => {
    const nextFloating = !aiPanelFloating;
    if (nextFloating) {
      const aligned = clampFloatingRect({
        ...floatRectRef.current,
        width: Math.max(floatRectRef.current.width, dockedWidthRef.current),
      });
      floatRectRef.current = aligned;
      setFloatRect(aligned);
    }
    setAiPanelFloating(nextFloating);
    saveLayout(dockedWidthRef.current, nextFloating, floatRectRef.current);
  };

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
      data-testid="ai-copilot-panel"
      className={
        aiPanelFloating
          ? 'fixed z-40 flex flex-col rounded-xl border shadow-2xl'
          : 'relative flex shrink-0 flex-col border-l'
      }
      style={
        aiPanelFloating
          ? {
              left: `${floatRect.x}px`,
              top: `${floatRect.y}px`,
              width: `${floatRect.width}px`,
              height: `${floatRect.height}px`,
              backgroundColor: 'var(--bg-surface)',
              borderColor: isDragging ? 'var(--accent)' : 'var(--border-strong)',
            }
          : {
              width: `${aiPanelWidth}px`,
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }
      }
    >
      {/* 停靠模式：左侧宽度拖拽条（支持实时拉伸与双击复位） */}
      {!aiPanelFloating && (
        <div
          data-testid="ai-resize-handle-left"
          role="separator"
          aria-orientation="vertical"
          aria-label={t(locale, 'aiResizeHandleTitle')}
          title={t(locale, 'aiResizeHandleTitle')}
          onPointerDown={startDockedWidthDrag}
          onDoubleClick={resetDockedWidth}
          className="group absolute -left-1.5 top-0 bottom-0 z-20 flex w-3 cursor-col-resize items-center justify-center select-none"
        >
          <div
            className="h-full w-0.5 transition-colors"
            style={{
              backgroundColor: isDragging ? 'var(--accent)' : 'transparent',
            }}
          />
          <div
            className="pointer-events-none absolute flex h-9 w-2.5 items-center justify-center rounded-full opacity-0 transition-opacity group-hover:opacity-100"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              border: '1px solid var(--border-strong)',
              color: 'var(--text-muted)',
              opacity: isDragging ? 1 : undefined,
            }}
          >
            <GripVertical className="w-2.5 h-2.5" />
          </div>
        </div>
      )}

      {/* 浮动模式：四边 + 四角全向缩放热区 */}
      {aiPanelFloating && (
        <>
          <div
            data-testid="ai-float-resize-w"
            onPointerDown={(e) => startFloatingResize('w', e)}
            className="absolute -left-1.5 top-3 bottom-3 z-20 w-3 cursor-ew-resize"
          />
          <div
            data-testid="ai-float-resize-e"
            onPointerDown={(e) => startFloatingResize('e', e)}
            className="absolute -right-1.5 top-3 bottom-3 z-20 w-3 cursor-ew-resize"
          />
          <div
            data-testid="ai-float-resize-n"
            onPointerDown={(e) => startFloatingResize('n', e)}
            className="absolute left-3 right-3 -top-1.5 z-20 h-3 cursor-ns-resize"
          />
          <div
            data-testid="ai-float-resize-s"
            onPointerDown={(e) => startFloatingResize('s', e)}
            className="absolute left-3 right-3 -bottom-1.5 z-20 h-3 cursor-ns-resize"
          />
          <div
            data-testid="ai-float-resize-nw"
            onPointerDown={(e) => startFloatingResize('nw', e)}
            className="absolute -left-1.5 -top-1.5 z-30 h-3.5 w-3.5 cursor-nwse-resize"
          />
          <div
            data-testid="ai-float-resize-ne"
            onPointerDown={(e) => startFloatingResize('ne', e)}
            className="absolute -right-1.5 -top-1.5 z-30 h-3.5 w-3.5 cursor-nesw-resize"
          />
          <div
            data-testid="ai-float-resize-sw"
            onPointerDown={(e) => startFloatingResize('sw', e)}
            className="absolute -left-1.5 -bottom-1.5 z-30 h-3.5 w-3.5 cursor-nesw-resize"
          />
          <div
            data-testid="ai-float-resize-se"
            onPointerDown={(e) => startFloatingResize('se', e)}
            className="absolute -right-1.5 -bottom-1.5 z-30 h-4 w-4 cursor-nwse-resize"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-1 bottom-1 z-10 h-2.5 w-2.5 border-r-2 border-b-2 opacity-50"
            style={{ borderColor: 'var(--text-muted)' }}
          />
        </>
      )}

      <div className={`flex flex-1 min-h-0 flex-col overflow-hidden ${aiPanelFloating ? 'rounded-xl' : ''}`}>
        {/* 头部标题 + 隐私徽章 + 浮动/停靠切换 + 关闭 */}
        <div
          className="px-3 pt-3 pb-2 space-y-2 border-b"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div
            data-testid="ai-copilot-titlebar"
            onPointerDown={aiPanelFloating ? startFloatingMove : undefined}
            title={aiPanelFloating ? t(locale, 'aiDragMoveTitle') : undefined}
            className={`flex items-center justify-between gap-2 ${aiPanelFloating ? 'cursor-grab active:cursor-grabbing select-none' : ''}`}
          >
            <div className="flex items-center gap-1.5 text-xs font-semibold min-w-0">
              <Sparkles className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
              <span className="truncate">{t(locale, 'aiTitle')}</span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <span
                className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                {t(locale, 'privacyBadge')}
              </span>
              <button
                type="button"
                data-testid="ai-toggle-float-btn"
                onClick={handleToggleFloating}
                className="rounded p-1 hover:opacity-80"
                style={{ color: aiPanelFloating ? 'var(--accent)' : 'var(--text-muted)' }}
                title={aiPanelFloating ? t(locale, 'aiDockBtn') : t(locale, 'aiFloatBtn')}
              >
                {aiPanelFloating ? (
                  <PanelRight className="w-3.5 h-3.5" />
                ) : (
                  <PictureInPicture2 className="w-3.5 h-3.5" />
                )}
              </button>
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
      </div>
    </aside>
  );
};
