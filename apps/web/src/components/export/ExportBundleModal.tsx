import React, { useState } from 'react';
import { Download, FileCode2, FileImage, FileSpreadsheet, FileText, Globe, X } from 'lucide-react';
import {
  buildAnalysisRecordText,
  buildExcelWorkbookBytes,
  buildHtmlReport,
  buildReproducibleRScript,
  exportRdmlZipBytes,
  exportRdesTsv,
  renderExpressionSvg,
} from '@qpcrtools/core';
import { useWorkbenchStore } from '../../store/workbenchStore';
import { saveBytesFile, saveTextFile, svgToPngBytes, svgToVectorPdfBytes } from '../../lib/platform';

export const ExportBundleModal: React.FC = () => {
  const open = useWorkbenchStore((s) => s.exportModalOpen);
  const setOpen = useWorkbenchStore((s) => s.setExportModalOpen);
  const project = useWorkbenchStore((s) => s.project);
  const derived = useWorkbenchStore((s) => s.derived);
  const showToast = useWorkbenchStore((s) => s.showToast);

  const [dpi, setDpi] = useState<300 | 600>(300);
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const baseName = project.name.replace(/[^\w.-]+/g, '_').slice(0, 40) || 'qpcrtools_export';
  const exprSvg = derived.expressionResult
    ? renderExpressionSvg(derived.expressionResult, project.chartStyle)
    : '';

  const runExport = async (fn: () => Promise<void>, label: string) => {
    setBusy(true);
    try {
      await fn();
      showToast(`Exported ${label}`);
    } catch (err) {
      showToast(`Export failed: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="Publication Export Center">
      <div
        className="w-full max-w-xl rounded-xl border shadow-2xl overflow-hidden"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-strong)' }}
      >
        <div className="px-4 py-3 border-b flex items-center justify-between" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="flex items-center gap-2 font-semibold text-[15px]">
            <Download className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <span>Publication Export Center</span>
          </div>
          <button type="button" onClick={() => setOpen(false)} className="p-1 rounded hover:opacity-75">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 text-[13px]">
          <div className="flex items-center justify-between p-2.5 rounded-lg border" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
            <div className="flex items-center gap-2.5">
              <FileImage className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              <div>
                <div className="font-medium">Vector Figure (SVG / True-Vector PDF)</div>
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Exact {project.chartStyle.widthCm} × {project.chartStyle.heightCm} cm, selectable text, publication-ready
                </div>
              </div>
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={busy || !exprSvg}
                onClick={() => runExport(async () => { await saveTextFile(`${baseName}_figure.svg`, exprSvg, 'image/svg+xml'); }, 'SVG')}
                className="px-2.5 py-1 rounded border font-medium hover:opacity-90"
                style={{ borderColor: 'var(--border-strong)' }}
              >
                SVG
              </button>
              <button
                type="button"
                disabled={busy || !exprSvg}
                onClick={() =>
                  runExport(async () => {
                    const pdfBytes = await svgToVectorPdfBytes(exprSvg, project.chartStyle.widthCm, project.chartStyle.heightCm);
                    await saveBytesFile(`${baseName}_figure.pdf`, pdfBytes, 'application/pdf');
                  }, 'Vector PDF')
                }
                className="px-2.5 py-1 rounded text-white font-medium hover:opacity-90"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                PDF
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between p-2.5 rounded-lg border" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
            <div className="flex items-center gap-2.5">
              <FileImage className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              <div>
                <div className="font-medium">High-Resolution Raster PNG</div>
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  White background rasterized at selected physical DPI
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <select
                value={dpi}
                onChange={(e) => setDpi(Number(e.target.value) as 300 | 600)}
                className="px-2 py-1 rounded border text-[11px]"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <option value={300}>300 DPI</option>
                <option value={600}>600 DPI</option>
              </select>
              <button
                type="button"
                disabled={busy || !exprSvg}
                onClick={() =>
                  runExport(async () => {
                    const pngBytes = await svgToPngBytes(exprSvg, project.chartStyle.widthCm, project.chartStyle.heightCm, dpi);
                    await saveBytesFile(`${baseName}_${dpi}dpi.png`, pngBytes, 'image/png');
                  }, `PNG (${dpi} DPI)`)
                }
                className="px-2.5 py-1 rounded text-white font-medium hover:opacity-90"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                PNG
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between p-2.5 rounded-lg border" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
            <div className="flex items-center gap-2.5">
              <FileSpreadsheet className="w-4 h-4" style={{ color: 'var(--success)' }} />
              <div>
                <div className="font-medium">Multi-Sheet Excel Workbook (.xlsx)</div>
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Summary, BioRep Raw, Statistics, Standard Curves, Ref Stability, Well QC Log &amp; README
                </div>
              </div>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                runExport(async () => {
                  const bytes = await buildExcelWorkbookBytes({
                    project,
                    expressionPlate: derived.expressionPlate,
                    expressionResult: derived.expressionResult,
                    standardCurves: derived.standardCurves,
                    refStability: derived.refStability,
                    diagnostics: derived.diagnostics,
                  });
                  await saveBytesFile(`${baseName}_results.xlsx`, bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
                }, 'Excel (.xlsx)')
              }
              className="px-3 py-1 rounded text-white font-medium hover:opacity-90"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              XLSX
            </button>
          </div>

          <div className="flex items-center justify-between p-2.5 rounded-lg border" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
            <div className="flex items-center gap-2.5">
              <Globe className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              <div>
                <div className="font-medium">Self-Contained HTML Report</div>
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Apple HIG single-file report with embedded SVG figures, tables &amp; MIQE provenance
                </div>
              </div>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                runExport(async () => {
                  const html = buildHtmlReport({
                    project,
                    expressionPlate: derived.expressionPlate,
                    expressionResult: derived.expressionResult,
                    standardCurves: derived.standardCurves,
                    diagnostics: derived.diagnostics,
                  });
                  await saveTextFile(`${baseName}_report.html`, html, 'text/html;charset=utf-8');
                }, 'HTML Report')
              }
              className="px-3 py-1 rounded text-white font-medium hover:opacity-90"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              HTML
            </button>
          </div>

          <div className="flex items-center justify-between p-2.5 rounded-lg border" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
            <div className="flex items-center gap-2.5">
              <FileCode2 className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              <div>
                <div className="font-medium">Reproducibility Scripts &amp; Record</div>
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Standalone R/ggplot2 script and plain-text MIQE Analysis Record
                </div>
              </div>
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runExport(async () => {
                    await saveTextFile(`${baseName}_reproduce.R`, buildReproducibleRScript(project));
                  }, 'R Script')
                }
                className="px-2.5 py-1 rounded border font-medium"
                style={{ borderColor: 'var(--border-strong)' }}
              >
                .R
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runExport(async () => {
                    const txt = buildAnalysisRecordText({
                      project,
                      expressionPlate: derived.expressionPlate,
                      expressionResult: derived.expressionResult,
                      standardCurves: derived.standardCurves,
                      diagnostics: derived.diagnostics,
                    });
                    await saveTextFile(`${baseName}_record.txt`, txt);
                  }, 'Analysis Record')
                }
                className="px-2.5 py-1 rounded border font-medium flex items-center gap-1"
                style={{ borderColor: 'var(--border-strong)' }}
              >
                <FileText className="w-3 h-3" /> TXT
              </button>
            </div>
          </div>

          {derived.expressionPlate && (
            <div className="flex items-center justify-between p-2.5 rounded-lg border" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
              <div className="flex items-center gap-2.5">
                <FileCode2 className="w-4 h-4" style={{ color: 'var(--success)' }} />
                <div>
                  <div className="font-medium">Open Raw Fluorescence Data (RDML v1.3 / RDES)</div>
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    MIQE 2.0 compliant open-standard archive for journal submission &amp; reanalysis
                  </div>
                </div>
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runExport(async () => {
                      const bytes = exportRdmlZipBytes(
                        derived.expressionPlate!,
                        project.analysisConfig.referenceGenes,
                        derived.kineticsReport
                      );
                      await saveBytesFile(`${baseName}.rdml`, bytes, 'application/zip');
                    }, 'RDML v1.3 (.rdml)')
                  }
                  className="px-2.5 py-1 rounded text-white font-medium"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  .RDML
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runExport(async () => {
                      const tsv = exportRdesTsv(
                        derived.expressionPlate!,
                        'amplification',
                        project.analysisConfig.referenceGenes
                      );
                      await saveTextFile(`${baseName}_rdes.tsv`, tsv, 'text/tab-separated-values');
                    }, 'RDES (.tsv)')
                  }
                  className="px-2.5 py-1 rounded border font-medium"
                  style={{ borderColor: 'var(--border-strong)' }}
                >
                  RDES .TSV
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
