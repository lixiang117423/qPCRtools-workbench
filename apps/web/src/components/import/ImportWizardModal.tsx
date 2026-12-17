import React, { useState } from 'react';
import { FileSpreadsheet, Upload, X } from 'lucide-react';
import {
  IMPORT_SNIPPET_SAMPLES,
  inferPlateFormat,
  parseExcelBytes,
  parseInstrumentText,
  parseRdmlBytes,
  parseRdesTsv,
  type ColumnMapping,
  type InstrumentParsePreview,
} from '@qpcrtools/core';
import { useWorkbenchStore } from '../../store/workbenchStore';

export const ImportWizardModal: React.FC = () => {
  const open = useWorkbenchStore((s) => s.importModalOpen);
  const setOpen = useWorkbenchStore((s) => s.setImportModalOpen);
  const addPlate = useWorkbenchStore((s) => s.addPlate);
  const setActiveView = useWorkbenchStore((s) => s.setActiveView);
  const setInspectorTab = useWorkbenchStore((s) => s.setInspectorTab);
  const showToast = useWorkbenchStore((s) => s.showToast);

  const [rawText, setRawText] = useState('');
  const [plateName, setPlateName] = useState('Imported_Plate');
  const [plateKind, setPlateKind] = useState<'expression' | 'standard_curve'>('expression');
  const [preview, setPreview] = useState<InstrumentParsePreview | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});

  if (!open) return null;

  const parseText = (text: string, customMap?: ColumnMapping) => {
    setRawText(text);
    const res = parseInstrumentText(text, customMap);
    setPreview(res);
    setMapping(customMap ?? res.suggestedMapping);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPlateName(file.name.replace(/\.[^.]+$/, ''));
    if (/\.(rdml|xml)$/i.test(file.name)) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const rdmlRes = await parseRdmlBytes(bytes);
      setPreview({
        instrument: 'rdml_v13',
        headerRowIndex: 0,
        headers: ['Well', 'Sample', 'Target', 'Cq', 'Curves'],
        suggestedMapping: {},
        sampleRows: rdmlRes.wells.slice(0, 6).map((w) => ({
          Well: w.well,
          Sample: w.sampleName ?? `${w.group}_${w.bioRep}`,
          Target: w.gene,
          Cq: w.cq !== null ? w.cq.toFixed(2) : 'Undetermined',
          Curves: `${w.amplificationCurve?.cycles.length ?? 0} cyc / ${w.meltCurve?.temperatures.length ?? 0} melt`,
        })),
        wells: rdmlRes.wells,
        warnings: rdmlRes.warnings,
      });
      setMapping({});
    } else if (/\.(xlsx|xls)$/i.test(file.name)) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const wb = parseExcelBytes(bytes);
      const firstSheet = wb.sheetNames[0];
      if (firstSheet) parseText(wb.csvBySheet[firstSheet]);
    } else {
      const text = await file.text();
      const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
      if (firstLine.includes('\t') && /^well\t+sample\t+sample type\t+target/i.test(firstLine.trim())) {
        const rdesRes = parseRdesTsv(text);
        setPreview({
          instrument: 'rdes_tsv',
          headerRowIndex: 0,
          headers: ['Well', 'Sample', 'Target', 'Cq', 'Curves'],
          suggestedMapping: {},
          sampleRows: rdesRes.wells.slice(0, 6).map((w) => ({
            Well: w.well,
            Sample: w.sampleName ?? `${w.group}_${w.bioRep}`,
            Target: w.gene,
            Cq: w.cq !== null ? w.cq.toFixed(2) : 'Undetermined',
            Curves: `${w.amplificationCurve?.cycles.length ?? 0} cyc / ${w.meltCurve?.temperatures.length ?? 0} melt`,
          })),
          wells: rdesRes.wells,
          warnings: rdesRes.warnings,
        });
        setMapping({});
      } else {
        parseText(text);
      }
    }
  };

  const handleImport = () => {
    if (!preview || preview.wells.length === 0) return;
    addPlate({
      id: `plate_${Date.now()}`,
      name: plateName.trim() || 'Imported_Plate',
      kind: plateKind,
      format: inferPlateFormat(preview.wells),
      instrument: preview.instrument,
      importedAt: new Date().toISOString(),
      wells: preview.wells,
    });
    const needsAnnotation = preview.wells.some((w) => w.gene === 'Unassigned' || w.group === 'Unassigned');
    setActiveView('plate');
    if (needsAnnotation) {
      setInspectorTab('well');
      showToast('Imported raw Cq plate — select wells or enable Inline Edit to assign Gene/Group/BioRep/TechRep.');
    }
    setOpen(false);
    setPreview(null);
    setRawText('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="Multi-Instrument qPCR Import Wizard">
      <div
        className="w-full max-w-3xl rounded-xl border shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-strong)' }}
      >
        <div className="px-4 py-3 border-b flex items-center justify-between" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="flex items-center gap-2 font-semibold text-[15px]">
            <FileSpreadsheet className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <span>Multi-Instrument qPCR Import Wizard</span>
          </div>
          <button type="button" onClick={() => setOpen(false)} className="p-1 rounded hover:opacity-75">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-3 text-[13px]">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs mb-1" style={{ color: 'var(--text-muted)' }}>
                Plate Name
              </label>
              <input
                type="text"
                value={plateName}
                onChange={(e) => setPlateName(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-md border"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              />
            </div>
            <div>
              <label className="block text-xs mb-1" style={{ color: 'var(--text-muted)' }}>
                Plate Type
              </label>
              <select
                value={plateKind}
                onChange={(e) => setPlateKind(e.target.value as 'expression' | 'standard_curve')}
                className="w-full px-2.5 py-1.5 rounded-md border"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              >
                <option value="expression">Expression Plate</option>
                <option value="standard_curve">Standard Curve Plate</option>
              </select>
            </div>
          </div>

          <label
            className="flex flex-col items-center justify-center p-4 rounded-lg border-2 border-dashed cursor-pointer hover:opacity-90"
            style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-elevated)' }}
          >
            <Upload className="w-5 h-5 mb-1.5" style={{ color: 'var(--accent)' }} />
            <span className="font-medium">Drop or click to upload CSV, TSV, TXT, Excel (.xlsx), RDML (.rdml/.xml), or RDES (.tsv)</span>
            <span className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Auto-detects RDML v1.3, RDES raw fluorescence, Bio-Rad CFX, ABI QuantStudio, Roche LightCycler, Qiagen Rotor-Gene &amp; matrices
            </span>
            <input type="file" accept=".csv,.tsv,.txt,.xlsx,.xls,.rdml,.xml" onChange={handleFileChange} className="hidden" />
          </label>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Or paste raw table / 96 or 384-well matrix directly:
              </label>
              <div className="flex flex-wrap items-center gap-1">
                {(Object.entries(IMPORT_SNIPPET_SAMPLES) as Array<
                  [keyof typeof IMPORT_SNIPPET_SAMPLES, (typeof IMPORT_SNIPPET_SAMPLES)[keyof typeof IMPORT_SNIPPET_SAMPLES]]
                >).map(([key, sample]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setPlateName(`Demo_${key}`);
                      parseText(sample.content);
                    }}
                    className="px-2 py-0.5 rounded border text-xs hover:opacity-90"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--accent)',
                    }}
                  >
                    {sample.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setPlateName('Raw_Cq_Only_96Well');
                    parseText(
                      [
                        'Position,Cq',
                        'A01,18.21', 'A02,18.28', 'A03,18.19', 'A04,18.24', 'A05,18.30', 'A06,18.22',
                        'B01,24.15', 'B02,24.22', 'B03,24.10', 'B04,21.08', 'B05,21.14', 'B06,21.02',
                      ].join('\n')
                    );
                  }}
                  className="px-2 py-0.5 rounded border text-xs hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--accent)',
                    color: 'var(--accent)',
                  }}
                >
                  Raw Cq-Only (Well,Cq)
                </button>
              </div>
            </div>
            <textarea
              rows={4}
              value={rawText}
              onChange={(e) => parseText(e.target.value)}
              placeholder="Paste CSV/TSV or 96-well Cq matrix here..."
              className="w-full p-2 rounded-md border font-mono text-[11px]"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            />
          </div>

          {preview && (
            <div className="space-y-2 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="flex items-center justify-between">
                <span>
                  Detected format: <strong style={{ color: 'var(--accent)' }}>{preview.instrument}</strong> ({preview.wells.length} wells)
                </span>
              </div>

              {preview.warnings.length > 0 && (
                <div
                  className="rounded-md border px-2.5 py-1.5 text-xs"
                  style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--warning)', color: 'var(--text-secondary)' }}
                >
                  {preview.warnings.join(' ')}
                </div>
              )}

              {preview.headers.length > 0 && preview.instrument !== 'plate_matrix' && (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {(['well', 'cq', 'gene', 'group', 'bioRep', 'techRep', 'sampleName', 'concentration', 'factor2', 'blockId'] as const).map((field) => (
                    <div key={field}>
                      <label className="block text-xs uppercase mb-0.5" style={{ color: 'var(--text-muted)' }}>
                        {field}
                      </label>
                      <select
                        value={mapping[field] ?? ''}
                        onChange={(e) => {
                          const next = { ...mapping, [field]: e.target.value || undefined };
                          setMapping(next);
                          parseText(rawText, next);
                        }}
                        className="w-full px-2 py-1 rounded border text-[11px]"
                        style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                      >
                        <option value="">(None)</option>
                        {preview.headers.map((h) => (
                          <option key={h} value={h}>{h}</option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t flex justify-end gap-2" style={{ borderColor: 'var(--border-subtle)' }}>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="px-3 py-1.5 rounded-md border text-xs"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleImport}
            disabled={!preview || preview.wells.length === 0}
            className="px-4 py-1.5 rounded-md text-xs font-medium text-white disabled:opacity-40"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            Import Plate
          </button>
        </div>
      </div>
    </div>
  );
};
