import React, { useState } from 'react';
import {
  Beaker,
  Clock,
  Dna,
  FileText,
  Grid3X3,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { DEMO_PRESET_CATALOG } from '@qpcrtools/core';
import { useWorkbenchStore } from '../../store/workbenchStore';
import { t } from '../../i18n';

export const LeftSidebarRail: React.FC = () => {
  const project = useWorkbenchStore((s) => s.project);
  const locale = useWorkbenchStore((s) => s.locale);
  const setActivePlate = useWorkbenchStore((s) => s.setActivePlate);
  const loadDemoPreset = useWorkbenchStore((s) => s.loadDemoPreset);
  const restoreSnapshot = useWorkbenchStore((s) => s.restoreSnapshot);
  const updateNotes = useWorkbenchStore((s) => s.updateNotes);
  const [section, setSection] = useState<'explorer' | 'notes'>('explorer');

  const geneEntries = Object.values(project.geneLibrary);

  return (
    <aside
      className="w-64 shrink-0 flex flex-col border-r overflow-hidden select-none"
      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
    >
      {/* 顶部小切换 */}
      <div
        className="flex border-b text-[13px] font-medium"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <button
          type="button"
          onClick={() => setSection('explorer')}
          className="flex-1 py-2 text-center border-b-2 transition-colors"
          style={{
            borderColor: section === 'explorer' ? 'var(--accent)' : 'transparent',
            color: section === 'explorer' ? 'var(--accent)' : 'var(--text-muted)',
          }}
        >
          {t(locale, 'plates')}
        </button>
        <button
          type="button"
          onClick={() => setSection('notes')}
          className="flex-1 py-2 text-center border-b-2 transition-colors flex items-center justify-center gap-1"
          style={{
            borderColor: section === 'notes' ? 'var(--accent)' : 'transparent',
            color: section === 'notes' ? 'var(--accent)' : 'var(--text-muted)',
          }}
        >
          <FileText className="w-3.5 h-3.5" />
          <span>{t(locale, 'notes')}</span>
        </button>
      </div>

      {section === 'notes' ? (
        <div className="flex-1 p-2.5 flex flex-col">
          <textarea
            value={project.notes}
            onChange={(e) => updateNotes(e.target.value)}
            placeholder="Write experiment notes in Markdown..."
            className="flex-1 w-full resize-none rounded-md border p-2.5 text-[13px] font-mono outline-none"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          />
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-2.5 space-y-4">
          {/* 1. 孔板列表 */}
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider mb-1.5 px-1" style={{ color: 'var(--text-muted)' }}>
              {t(locale, 'plates')} ({project.plates.length})
            </div>
            <div className="space-y-1">
              {project.plates.map((plate) => {
                const active =
                  plate.id === project.activeExpressionPlateId ||
                  plate.id === project.activeStandardCurvePlateId;
                return (
                  <button
                    key={plate.id}
                    type="button"
                    onClick={() => setActivePlate(plate.id)}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-md text-left text-[13px] transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                      color: active ? 'var(--accent)' : 'var(--text-primary)',
                    }}
                  >
                    {plate.kind === 'standard_curve' ? (
                      <TrendingUp className="w-4 h-4 shrink-0" />
                    ) : (
                      <Grid3X3 className="w-4 h-4 shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{plate.name}</div>
                      <div className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        {plate.format}-well · {plate.wells.length} wells
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. 基因与扩增效率库 */}
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider mb-1.5 px-1 flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
              <Dna className="w-3.5 h-3.5" />
              <span>{t(locale, 'geneLibrary')} ({geneEntries.length})</span>
            </div>
            {geneEntries.length === 0 ? (
              <div className="px-2 py-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                No custom efficiencies yet (default E = 100%)
              </div>
            ) : (
              <div className="space-y-1">
                {geneEntries.map((g) => {
                  const pct = g.efficiency * 100;
                  const ok = pct >= 90 && pct <= 110;
                  return (
                    <div
                      key={g.gene}
                      className="flex items-center justify-between px-2.5 py-1.5 rounded text-[13px]"
                      style={{ backgroundColor: 'var(--bg-elevated)' }}
                    >
                      <span className="italic truncate font-medium">{g.gene}</span>
                      <span
                        className="tabular-nums text-xs font-medium px-1.5 py-0.5 rounded"
                        style={{
                          backgroundColor: ok ? 'var(--success-soft)' : 'var(--warning-soft)',
                          color: ok ? 'var(--success)' : 'var(--warning)',
                        }}
                      >
                        {pct.toFixed(1)}%
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3. 分析快照历史 */}
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider mb-1.5 px-1 flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
              <Clock className="w-3.5 h-3.5" />
              <span>{t(locale, 'snapshots')} ({project.snapshots.length})</span>
            </div>
            {project.snapshots.length === 0 ? (
              <div className="px-2 py-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                No saved snapshots
              </div>
            ) : (
              <div className="space-y-1">
                {project.snapshots.map((snap) => (
                  <button
                    key={snap.id}
                    type="button"
                    onClick={() => restoreSnapshot(snap.id)}
                    className="w-full text-left px-2.5 py-1.5 rounded text-xs border hover:opacity-90"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="font-medium truncate">{snap.label}</div>
                    <div className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {snap.createdAt.slice(11, 19)} · {snap.significantCount} sig
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 4. 内置示例工程（按 96-Well / 384-Well 清晰分组） */}
          <div className="pt-2 border-t space-y-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="text-xs font-semibold uppercase tracking-wider px-1 flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
              <Sparkles className="w-3.5 h-3.5" />
              <span>{t(locale, 'examples')}</span>
            </div>
            {([96, 384] as const).map((fmt) => {
              const items = DEMO_PRESET_CATALOG.filter((d) => d.format === fmt);
              return (
                <div key={fmt} className="space-y-1">
                  <div className="px-1 flex items-center justify-between text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                    <span>{fmt}-Well Plate</span>
                    <span className="px-1.5 py-0.5 rounded tabular-nums" style={{ backgroundColor: 'var(--bg-elevated)' }}>
                      {fmt}
                    </span>
                  </div>
                  {items.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => loadDemoPreset(item.id)}
                      className="w-full flex items-start gap-2 px-2.5 py-1.5 rounded-md text-left border hover:opacity-90"
                      style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-elevated)' }}
                    >
                      <Beaker className="w-3.5 h-3.5 mt-0.5 shrink-0" style={{ color: 'var(--accent)' }} />
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-medium truncate">{item.title}</div>
                        <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                          {item.subtitle}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </aside>
  );
};
