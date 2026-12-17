import React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, Info, Wrench } from 'lucide-react';
import { useWorkbenchStore } from '../../store/workbenchStore';
import { t } from '../../i18n';

export const DiagnosticsBar: React.FC = () => {
  const diagnostics = useWorkbenchStore((s) => s.derived.diagnostics);
  const expanded = useWorkbenchStore((s) => s.diagnosticsExpanded);
  const locale = useWorkbenchStore((s) => s.locale);
  const setExpanded = useWorkbenchStore((s) => s.setDiagnosticsExpanded);
  const applyQuickFix = useWorkbenchStore((s) => s.applyQuickFix);

  const errCount = diagnostics.filter((d) => d.severity === 'error').length;
  const warnCount = diagnostics.filter((d) => d.severity === 'warning').length;
  const infoCount = diagnostics.filter((d) => d.severity === 'info').length;

  return (
    <footer
      className="shrink-0 border-t select-none"
      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
    >
      {/* 折叠状态底栏 */}
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        className="w-full h-9 px-3 flex items-center justify-between text-[13px] hover:opacity-90"
      >
        <div className="flex items-center gap-3">
          <span className="font-semibold text-xs" style={{ color: 'var(--text-secondary)' }}>
            {t(locale, 'diagnostics')}
          </span>
          {diagnostics.length === 0 ? (
            <span className="inline-flex items-center gap-1 text-xs" style={{ color: 'var(--success)' }}>
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{t(locale, 'noDiagnostics')}</span>
            </span>
          ) : (
            <div className="flex items-center gap-2 tabular-nums text-xs">
              {errCount > 0 && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-medium" style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}>
                  <AlertCircle className="w-3 h-3" /> {errCount} Error
                </span>
              )}
              {warnCount > 0 && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-medium" style={{ backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }}>
                  <AlertTriangle className="w-3 h-3" /> {warnCount} Warning
                </span>
              )}
              {infoCount > 0 && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-medium" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
                  <Info className="w-3 h-3" /> {infoCount} Info
                </span>
              )}
            </div>
          )}
        </div>
        <span style={{ color: 'var(--text-muted)' }}>
          {expanded ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
        </span>
      </button>

      {/* 展开后的诊断详情列表 */}
      {expanded && diagnostics.length > 0 && (
        <div
          className="max-h-44 overflow-y-auto border-t px-3 py-2 space-y-1.5"
          style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-elevated)' }}
        >
          {diagnostics.map((d) => (
            <div
              key={d.id}
              className="flex items-start justify-between gap-3 p-2.5 rounded-md border text-[13px]"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-medium">
                  {d.severity === 'error' ? (
                    <AlertCircle className="w-4 h-4 shrink-0" style={{ color: 'var(--danger)' }} />
                  ) : d.severity === 'warning' ? (
                    <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: 'var(--warning)' }} />
                  ) : (
                    <Info className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
                  )}
                  <span>{d.title}</span>
                  <span className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    [{d.code}]
                  </span>
                </div>
                <div className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                  {d.message}
                </div>
              </div>
              {d.quickFix && (
                <button
                  type="button"
                  onClick={() => applyQuickFix(d.quickFix!)}
                  className="shrink-0 flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium border hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--accent-soft)',
                    borderColor: 'var(--accent)',
                    color: 'var(--accent)',
                  }}
                >
                  <Wrench className="w-3 h-3" />
                  <span>{d.quickFix.label}</span>
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </footer>
  );
};
