import React, { useEffect, useMemo, useState } from 'react';
import { Ban, CheckCircle2, Download, Pencil, Search } from 'lucide-react';
import {
  exportPlateLayoutCsv,
  plateDimensions,
  SCIENTIFIC_PALETTES,
  uniqueOrdered,
  type WellRecord,
  type WellRole,
} from '@qpcrtools/core';
import { useWorkbenchStore, type PlateColorMode } from '../../store/workbenchStore';
import { saveTextFile } from '../../lib/platform';
import { t } from '../../i18n';

const ROW_LETTERS = 'ABCDEFGHIJKLMNOP';

type SplitMode = 'split' | 'plate_only' | 'table_only';
type ZoomMode = 'compact' | 'standard' | 'large';
type RoleFilter = 'all' | 'active' | 'excluded' | 'controls';

export const PlateView: React.FC = () => {
  const plate = useWorkbenchStore((s) => s.derived.expressionPlate);
  const locale = useWorkbenchStore((s) => s.locale);
  const plateColorMode = useWorkbenchStore((s) => s.plateColorMode);
  const selectedWellIds = useWorkbenchStore((s) => s.selectedWellIds);
  const setPlateColorMode = useWorkbenchStore((s) => s.setPlateColorMode);
  const toggleWellSelection = useWorkbenchStore((s) => s.toggleWellSelection);
  const setSelectedWellIds = useWorkbenchStore((s) => s.setSelectedWellIds);
  const setInspectorTab = useWorkbenchStore((s) => s.setInspectorTab);
  const setPlateFormat = useWorkbenchStore((s) => s.setPlateFormat);
  const updateWellsBatch = useWorkbenchStore((s) => s.updateWellsBatch);
  const updateWellsIndividual = useWorkbenchStore((s) => s.updateWellsIndividual);
  const showToast = useWorkbenchStore((s) => s.showToast);

  const [filterText, setFilterText] = useState('');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [splitMode, setSplitMode] = useState<SplitMode>('split');
  const [inlineEdit, setInlineEdit] = useState(false);
  const [zoom, setZoom] = useState<ZoomMode>(plate?.format === 384 ? 'compact' : 'standard');
  const [hoveredWell, setHoveredWell] = useState<WellRecord | null>(null);

  // 鼠标拖拽矩形框选状态
  const [dragAnchor, setDragAnchor] = useState<{ r: number; c: number } | null>(null);
  const [dragCurrent, setDragCurrent] = useState<{ r: number; c: number } | null>(null);

  useEffect(() => {
    setZoom(plate?.format === 384 ? 'compact' : 'standard');
  }, [plate?.id, plate?.format]);

  useEffect(() => {
    if (!dragAnchor) return;
    const onMouseUp = () => {
      if (plate && dragAnchor && dragCurrent) {
        const rMin = Math.min(dragAnchor.r, dragCurrent.r);
        const rMax = Math.max(dragAnchor.r, dragCurrent.r);
        const cMin = Math.min(dragAnchor.c, dragCurrent.c);
        const cMax = Math.max(dragAnchor.c, dragCurrent.c);
        if (rMin !== rMax || cMin !== cMax) {
          const ids = plate.wells
            .filter((w) => w.row >= rMin && w.row <= rMax && w.col >= cMin && w.col <= cMax)
            .map((w) => w.well);
          if (ids.length > 0) {
            setSelectedWellIds(ids);
            setInspectorTab('well');
          }
        }
      }
      setDragAnchor(null);
      setDragCurrent(null);
    };
    window.addEventListener('mouseup', onMouseUp);
    return () => window.removeEventListener('mouseup', onMouseUp);
  }, [dragAnchor, dragCurrent, plate, setSelectedWellIds, setInspectorTab]);

  const { rows, cols } = plateDimensions(plate?.format ?? 96);

  const wellMap = useMemo(() => {
    const m = new Map<string, WellRecord>();
    for (const w of plate?.wells ?? []) m.set(`${w.row}_${w.col}`, w);
    return m;
  }, [plate]);

  const { minCq, maxCq, groupColors, geneColors } = useMemo(() => {
    const wells = plate?.wells ?? [];
    const cqs = wells.filter((w) => !w.excluded && w.cq !== null).map((w) => w.cq as number);
    const groups = uniqueOrdered(wells.map((w) => w.group));
    const genes = uniqueOrdered(wells.map((w) => w.gene));
    const pal = SCIENTIFIC_PALETTES.okabe_ito;
    const gMap: Record<string, string> = {};
    groups.forEach((g, i) => {
      gMap[g] = pal[i % pal.length];
    });
    const geneMap: Record<string, string> = {};
    genes.forEach((g, i) => {
      geneMap[g] = pal[i % pal.length];
    });
    return {
      minCq: cqs.length > 0 ? Math.min(...cqs) : 15,
      maxCq: cqs.length > 0 ? Math.max(...cqs) : 35,
      groupColors: gMap,
      geneColors: geneMap,
    };
  }, [plate]);

  if (!plate) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm" style={{ color: 'var(--text-muted)' }}>
        No expression plate loaded. Click Import to load Cq data.
      </div>
    );
  }

  const getWellFill = (w?: WellRecord): string => {
    if (!w) return 'transparent';
    if (w.excluded) return 'var(--danger-soft)';
    if (plateColorMode === 'role') {
      if (w.role === 'ntc' || w.role === 'no_rt') return '#f59e0b';
      if (w.role === 'standard') return '#6366f1';
      if (w.role === 'positive_ctrl') return '#8b5cf6';
      return '#0f766e';
    }
    if (plateColorMode === 'group') return groupColors[w.group] ?? '#94a3b8';
    if (plateColorMode === 'gene') return geneColors[w.gene] ?? '#94a3b8';
    if (w.cq === null) return '#cbd5e1';
    const ratio = (w.cq - minCq) / Math.max(1e-6, maxCq - minCq);
    const r = Math.round(15 + (250 - 15) * ratio);
    const g = Math.round(118 + (204 - 118) * ratio);
    const b = Math.round(110 + (21 - 110) * ratio);
    return `rgb(${r}, ${g}, ${b})`;
  };

  const selectWells = (ids: string[], append: boolean) => {
    if (ids.length === 0) return;
    if (append) {
      const merged = Array.from(new Set([...selectedWellIds, ...ids]));
      setSelectedWellIds(merged);
    } else {
      setSelectedWellIds(ids);
    }
    setInspectorTab('well');
  };

  const selectRow = (r: number, append: boolean) => {
    const ids = plate.wells.filter((w) => w.row === r).map((w) => w.well);
    selectWells(ids, append);
  };

  const selectCol = (c: number, append: boolean) => {
    const ids = plate.wells.filter((w) => w.col === c).map((w) => w.well);
    selectWells(ids, append);
  };

  // 384 孔四象限快选（对应 4 块 96 孔子板：Q1 偶行偶列、Q2 偶行奇列、Q3 奇行偶列、Q4 奇行奇列）
  const selectQuadrant = (q: 1 | 2 | 3 | 4, append: boolean) => {
    const rowMod = q <= 2 ? 0 : 1;
    const colMod = q === 1 || q === 3 ? 0 : 1;
    const ids = plate.wells
      .filter((w) => w.row % 2 === rowMod && w.col % 2 === colMod)
      .map((w) => w.well);
    selectWells(ids, append);
  };

  const isInDragBox = (r: number, c: number): boolean => {
    if (!dragAnchor || !dragCurrent) return false;
    return (
      r >= Math.min(dragAnchor.r, dragCurrent.r) &&
      r <= Math.max(dragAnchor.r, dragCurrent.r) &&
      c >= Math.min(dragAnchor.c, dragCurrent.c) &&
      c <= Math.max(dragAnchor.c, dragCurrent.c)
    );
  };

  const is384 = plate.format === 384;
  const cellHeightClass = zoom === 'compact' ? 'h-7' : zoom === 'large' ? 'h-11' : 'h-9';
  const colMinPx = zoom === 'compact' ? (is384 ? 30 : 38) : zoom === 'large' ? 48 : 38;
  const showGeneInsideWell = zoom !== 'compact' || !is384;

  const selectedSet = new Set(selectedWellIds);
  const filteredWells = plate.wells.filter((w) => {
    if (roleFilter === 'active' && w.excluded) return false;
    if (roleFilter === 'excluded' && !w.excluded) return false;
    if (roleFilter === 'controls' && w.role === 'unknown') return false;
    if (!filterText.trim()) return true;
    const q = filterText.toLowerCase();
    return (
      w.well.toLowerCase().includes(q) ||
      w.gene.toLowerCase().includes(q) ||
      w.group.toLowerCase().includes(q) ||
      w.role.toLowerCase().includes(q)
    );
  });

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {/* 孔板顶部工具栏 */}
      <div
        className="px-3 py-2 border-b flex flex-wrap items-center justify-between gap-2 shrink-0"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">{plate.name}</span>
          <div className="inline-flex rounded border overflow-hidden text-xs" style={{ borderColor: 'var(--border-subtle)' }}>
            {([96, 384] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => setPlateFormat(plate.id, fmt)}
                className="px-2 py-0.5 tabular-nums font-medium"
                style={{
                  backgroundColor: plate.format === fmt ? 'var(--accent)' : 'var(--bg-elevated)',
                  color: plate.format === fmt ? '#FFFFFF' : 'var(--text-secondary)',
                }}
              >
                {fmt}
              </button>
            ))}
          </div>
          <span className="text-xs px-2 py-0.5 rounded tabular-nums" style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}>
            {plate.wells.length} wells
          </span>

          {/* 视图分屏切换 */}
          <div className="inline-flex rounded border overflow-hidden text-xs" style={{ borderColor: 'var(--border-subtle)' }}>
            {(
              [
                ['split', 'Split'],
                ['plate_only', 'Plate'],
                ['table_only', 'Table'],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => setSplitMode(m)}
                className="px-2 py-0.5 font-medium"
                style={{
                  backgroundColor: splitMode === m ? 'var(--accent-soft)' : 'transparent',
                  color: splitMode === m ? 'var(--accent)' : 'var(--text-secondary)',
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {/* 缩放切换 */}
          {splitMode !== 'table_only' && (
            <div className="inline-flex rounded border overflow-hidden text-xs" style={{ borderColor: 'var(--border-subtle)' }}>
              {(['compact', 'standard', 'large'] as ZoomMode[]).map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => setZoom(z)}
                  className="px-2 py-0.5 capitalize"
                  style={{
                    backgroundColor: zoom === z ? 'var(--accent-soft)' : 'transparent',
                    color: zoom === z ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  {z === 'compact' ? 'S' : z === 'standard' ? 'M' : 'L'}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* 384 孔象限快选 */}
          {is384 && splitMode !== 'table_only' && (
            <div className="flex items-center gap-1 pr-2 border-r" style={{ borderColor: 'var(--border-subtle)' }}>
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Quad:</span>
              {([1, 2, 3, 4] as const).map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={(e) => selectQuadrant(q, e.metaKey || e.ctrlKey || e.shiftKey)}
                  className="px-1.5 py-0.5 rounded text-xs border font-medium hover:opacity-80"
                  style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-elevated)' }}
                  title={`Select 96-well Quadrant Q${q} (Cmd/Ctrl to append)`}
                >
                  Q{q}
                </button>
              ))}
            </div>
          )}

          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {t(locale, 'colorBy')}:
          </span>
          {(['cq', 'group', 'gene', 'role'] as PlateColorMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setPlateColorMode(mode)}
              className="px-2 py-0.5 rounded text-xs font-medium border uppercase"
              style={{
                backgroundColor: plateColorMode === mode ? 'var(--accent-soft)' : 'transparent',
                borderColor: plateColorMode === mode ? 'var(--accent)' : 'var(--border-subtle)',
                color: plateColorMode === mode ? 'var(--accent)' : 'var(--text-secondary)',
              }}
            >
              {mode}
            </button>
          ))}

          {selectedWellIds.length > 0 && (
            <div className="flex items-center gap-1 pl-2 border-l" style={{ borderColor: 'var(--border-subtle)' }}>
              <button
                type="button"
                onClick={() =>
                  updateWellsBatch(plate.id, selectedWellIds, {
                    excluded: true,
                    excludeReason: 'Manually excluded from plate canvas',
                  })
                }
                className="flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium"
                style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
              >
                <Ban className="w-3.5 h-3.5" />
                <span>{t(locale, 'excludeSelected')} ({selectedWellIds.length})</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  updateWellsBatch(plate.id, selectedWellIds, {
                    excluded: false,
                    excludeReason: '',
                  })
                }
                className="flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium"
                style={{ backgroundColor: 'var(--success-soft)', color: 'var(--success)' }}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{t(locale, 'restoreSelected')}</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedWellIds([])}
                className="px-1.5 py-0.5 rounded text-xs"
                style={{ color: 'var(--text-muted)' }}
              >
                Clear
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 上半区：交互式 96/384 孔板画布（分屏模式下限高并内部滚动，绝不挤死下方明细表） */}
      {splitMode !== 'table_only' && (
        <div
          className={`p-3 border-b overflow-auto select-none ${
            splitMode === 'plate_only' ? 'flex-1 min-h-0' : 'shrink-0 max-h-[56%]'
          }`}
          style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-elevated)' }}
        >
          <div className="inline-block min-w-full">
            <div
              className="grid gap-1 items-center"
              style={{ gridTemplateColumns: `24px repeat(${cols}, minmax(${colMinPx}px, 1fr))` }}
            >
              <div />
              {Array.from({ length: cols }, (_, c) => (
                <button
                  key={c}
                  type="button"
                  onClick={(e) => selectCol(c, e.metaKey || e.ctrlKey || e.shiftKey)}
                  className="text-center text-[11px] font-semibold tabular-nums py-0.5 rounded hover:opacity-80"
                  style={{ color: 'var(--text-muted)' }}
                  title={`Select column ${c + 1}`}
                >
                  {c + 1}
                </button>
              ))}

              {Array.from({ length: rows }, (_, r) => (
                <React.Fragment key={r}>
                  <button
                    type="button"
                    onClick={(e) => selectRow(r, e.metaKey || e.ctrlKey || e.shiftKey)}
                    className="text-right pr-1.5 text-[11px] font-semibold rounded hover:opacity-80"
                    style={{ color: 'var(--text-muted)' }}
                    title={`Select row ${ROW_LETTERS[r]}`}
                  >
                    {ROW_LETTERS[r]}
                  </button>
                  {Array.from({ length: cols }, (_, c) => {
                    const w = wellMap.get(`${r}_${c}`);
                    const isSel = w ? selectedSet.has(w.well) : false;
                    const inDrag = isInDragBox(r, c);
                    return (
                      <button
                        key={`${r}_${c}`}
                        type="button"
                        disabled={!w}
                        onMouseDown={(e) => {
                          if (!w || e.button !== 0) return;
                          setDragAnchor({ r, c });
                          setDragCurrent({ r, c });
                        }}
                        onMouseEnter={() => {
                          setHoveredWell(w ?? null);
                          if (dragAnchor) setDragCurrent({ r, c });
                        }}
                        onMouseLeave={() => setHoveredWell(null)}
                        onClick={(e) => w && toggleWellSelection(w.well, e.metaKey || e.ctrlKey || e.shiftKey)}
                        className={`${cellHeightClass} rounded border flex flex-col items-center justify-center transition-transform hover:scale-[1.03] disabled:opacity-25 disabled:hover:scale-100 relative`}
                        style={{
                          backgroundColor: getWellFill(w),
                          borderColor:
                            isSel || inDrag
                              ? 'var(--accent)'
                              : w?.excluded
                                ? 'var(--danger)'
                                : 'var(--border-subtle)',
                          boxShadow: isSel || inDrag ? '0 0 0 2px var(--accent)' : 'none',
                        }}
                      >
                        {w && (
                          <>
                            <span
                              className="text-[10.5px] font-semibold tabular-nums leading-none"
                              style={{
                                color: w.excluded ? 'var(--danger)' : '#0f172a',
                                textDecoration: w.excluded ? 'line-through' : 'none',
                              }}
                            >
                              {w.cq !== null ? w.cq.toFixed(1) : 'ND'}
                            </span>
                            {showGeneInsideWell && (
                              <span className="text-[9.5px] truncate max-w-[92%] leading-tight mt-0.5 opacity-90 text-slate-900">
                                {plateColorMode === 'group' ? w.group : w.gene}
                              </span>
                            )}
                          </>
                        )}
                      </button>
                    );
                  })}
                </React.Fragment>
              ))}
            </div>
          </div>

          {/* 悬停状态栏 */}
          <div className="mt-2 min-h-5 text-xs flex items-center justify-between" style={{ color: 'var(--text-secondary)' }}>
            {hoveredWell ? (
              <span className="tabular-nums">
                <strong>{hoveredWell.well}</strong> · <em>{hoveredWell.gene}</em> · Group: {hoveredWell.group} · BioRep {hoveredWell.bioRep} / TechRep {hoveredWell.techRep} · Cq ={' '}
                {hoveredWell.cq !== null ? hoveredWell.cq.toFixed(3) : 'Undetermined'} ({hoveredWell.role})
                {hoveredWell.excluded ? ` [EXCLUDED: ${hoveredWell.excludeReason || 'Manual'}]` : ''}
              </span>
            ) : (
              <span>
                Click well / row header / column header, or drag across wells to select a block (Cmd/Ctrl+Click to append).
              </span>
            )}
          </div>
        </div>
      )}

      {/* 下半区：联动孔级明细表 */}
      {splitMode !== 'plate_only' && (
        <div className="flex-1 flex flex-col min-h-0" style={{ backgroundColor: 'var(--bg-surface)' }}>
          <div className="px-3 py-2 border-b flex flex-wrap items-center justify-between gap-2 shrink-0" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="flex items-center gap-2">
              <span className="text-[13px] font-medium">Well Records ({filteredWells.length})</span>
              <div className="inline-flex rounded border overflow-hidden text-xs" style={{ borderColor: 'var(--border-subtle)' }}>
                {(
                  [
                    ['all', 'All'],
                    ['active', 'Active'],
                    ['excluded', 'Excluded'],
                    ['controls', 'Controls'],
                  ] as const
                ).map(([f, label]) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setRoleFilter(f)}
                    className="px-2 py-0.5"
                    style={{
                      backgroundColor: roleFilter === f ? 'var(--accent-soft)' : 'transparent',
                      color: roleFilter === f ? 'var(--accent)' : 'var(--text-secondary)',
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setInlineEdit((v) => !v)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors"
                style={{
                  backgroundColor: inlineEdit ? 'var(--accent)' : 'var(--bg-elevated)',
                  borderColor: inlineEdit ? 'var(--accent)' : 'var(--border-subtle)',
                  color: inlineEdit ? '#FFFFFF' : 'var(--text-primary)',
                }}
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>{inlineEdit ? 'Editing Table (ON)' : 'Inline Edit'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const csv = exportPlateLayoutCsv(plate);
                  const safe = plate.name.replace(/[^\w.-]+/g, '_').slice(0, 36) || 'plate';
                  saveTextFile(`${safe}_layout.csv`, csv, 'text/csv;charset=utf-8').then((ok) => {
                    if (ok) showToast(`Saved ${safe}_layout.csv`);
                  });
                }}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-md border text-xs font-medium"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                title="Export full well metadata & Cq layout CSV"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Layout CSV</span>
              </button>
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-2" style={{ color: 'var(--text-muted)' }} />
                <input
                  type="text"
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  placeholder="Filter well, gene, group..."
                  className="pl-8 pr-2.5 py-1.5 text-[13px] rounded-md border outline-none w-52"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
            </div>
          </div>
          <div className="flex-1 overflow-auto">
            <table className="w-full text-[13px] border-collapse">
              <thead className="sticky top-0 z-10" style={{ backgroundColor: 'var(--bg-elevated)' }}>
                <tr className="border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                  <th className="text-left px-3 py-2 font-semibold">Well</th>
                  <th className="text-left px-3 py-2 font-semibold">Gene</th>
                  <th className="text-left px-3 py-2 font-semibold">Group</th>
                  <th className="text-left px-3 py-2 font-semibold">BioRep</th>
                  <th className="text-left px-3 py-2 font-semibold">TechRep</th>
                  {inlineEdit && <th className="text-left px-3 py-2 font-semibold">Sample</th>}
                  <th className="text-left px-3 py-2 font-semibold">Role</th>
                  {inlineEdit && <th className="text-left px-3 py-2 font-semibold">Factor2</th>}
                  {inlineEdit && <th className="text-left px-3 py-2 font-semibold">Block</th>}
                  <th className="text-right px-3 py-2 font-semibold">Cq</th>
                  <th className="text-left px-3 py-2 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredWells.map((w) => {
                  const isSel = selectedSet.has(w.well);
                  const cellInputCls = 'w-full min-w-[64px] px-1.5 py-0.5 rounded border text-xs outline-none';
                  const cellInputStyle = {
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  };
                  return (
                    <tr
                      key={w.well}
                      onClick={(e) => toggleWellSelection(w.well, e.metaKey || e.ctrlKey || e.shiftKey)}
                      className="border-b cursor-pointer transition-colors"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        backgroundColor: isSel ? 'var(--accent-soft)' : 'transparent',
                        opacity: w.excluded ? 0.55 : 1,
                      }}
                    >
                      <td className="px-3 py-1.5 tabular-nums font-medium">{w.well}</td>
                      {inlineEdit ? (
                        <>
                          <td className="px-2 py-1" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="text"
                              value={w.gene}
                              onChange={(e) => updateWellsIndividual(plate.id, { [w.well]: { gene: e.target.value } })}
                              className={cellInputCls}
                              style={cellInputStyle}
                            />
                          </td>
                          <td className="px-2 py-1" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="text"
                              value={w.group}
                              onChange={(e) => updateWellsIndividual(plate.id, { [w.well]: { group: e.target.value } })}
                              className={cellInputCls}
                              style={cellInputStyle}
                            />
                          </td>
                          <td className="px-2 py-1" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="text"
                              value={w.bioRep}
                              onChange={(e) => updateWellsIndividual(plate.id, { [w.well]: { bioRep: e.target.value } })}
                              className="w-16 px-1.5 py-0.5 rounded border text-xs tabular-nums outline-none"
                              style={cellInputStyle}
                            />
                          </td>
                          <td className="px-2 py-1" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="text"
                              value={w.techRep}
                              onChange={(e) => updateWellsIndividual(plate.id, { [w.well]: { techRep: e.target.value } })}
                              className="w-14 px-1.5 py-0.5 rounded border text-xs tabular-nums outline-none"
                              style={cellInputStyle}
                            />
                          </td>
                          <td className="px-2 py-1" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="text"
                              value={w.sampleName ?? ''}
                              onChange={(e) =>
                                updateWellsIndividual(plate.id, { [w.well]: { sampleName: e.target.value || undefined } })
                              }
                              className={cellInputCls}
                              style={cellInputStyle}
                            />
                          </td>
                          <td className="px-2 py-1" onClick={(e) => e.stopPropagation()}>
                            <select
                              value={w.role}
                              onChange={(e) => updateWellsIndividual(plate.id, { [w.well]: { role: e.target.value as WellRole } })}
                              className="px-1.5 py-0.5 rounded border text-xs outline-none"
                              style={cellInputStyle}
                            >
                              <option value="unknown">unknown</option>
                              <option value="standard">standard</option>
                              <option value="ntc">ntc</option>
                              <option value="no_rt">no_rt</option>
                              <option value="positive_ctrl">positive_ctrl</option>
                              <option value="irc">irc</option>
                              <option value="empty">empty</option>
                            </select>
                          </td>
                          <td className="px-2 py-1" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="text"
                              value={w.factor2 ?? ''}
                              onChange={(e) =>
                                updateWellsIndividual(plate.id, { [w.well]: { factor2: e.target.value || undefined } })
                              }
                              className="w-20 px-1.5 py-0.5 rounded border text-xs outline-none"
                              style={cellInputStyle}
                            />
                          </td>
                          <td className="px-2 py-1" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="text"
                              value={w.blockId ?? ''}
                              onChange={(e) =>
                                updateWellsIndividual(plate.id, { [w.well]: { blockId: e.target.value || undefined } })
                              }
                              className="w-20 px-1.5 py-0.5 rounded border text-xs outline-none"
                              style={cellInputStyle}
                            />
                          </td>
                          <td className="px-2 py-1 text-right" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="number"
                              step="0.01"
                              value={w.cq ?? ''}
                              placeholder="ND"
                              onChange={(e) => {
                                const v = e.target.value.trim();
                                const num = v === '' ? null : Number(v);
                                updateWellsIndividual(plate.id, {
                                  [w.well]: {
                                    cq: num !== null && Number.isFinite(num) ? num : null,
                                    rawCqText: v || 'Undetermined',
                                  },
                                });
                              }}
                              className="w-20 px-1.5 py-0.5 rounded border text-xs text-right tabular-nums outline-none"
                              style={cellInputStyle}
                            />
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="px-3 py-1.5 italic">{w.gene}</td>
                          <td className="px-3 py-1.5">{w.group}</td>
                          <td className="px-3 py-1.5 tabular-nums">{w.bioRep}</td>
                          <td className="px-3 py-1.5 tabular-nums">{w.techRep}</td>
                          <td className="px-3 py-1.5">{w.role}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{w.cq !== null ? w.cq.toFixed(3) : 'Undet.'}</td>
                        </>
                      )}
                      <td className="px-3 py-1.5">
                        {w.excluded ? (
                          <span className="text-xs px-1.5 py-0.5 rounded" style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}>
                            Excluded
                          </span>
                        ) : (
                          <span className="text-xs px-1.5 py-0.5 rounded" style={{ backgroundColor: 'var(--success-soft)', color: 'var(--success)' }}>
                            Active
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
