import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  analyzePlateKinetics,
  analyzePoissonAndVarPcr,
  applyPerWellUpdates,
  buildAnalysisRecordText,
  buildAutoReplicateUpdates,
  buildDilutionSeriesUpdates,
  buildExcelWorkbookBytes,
  buildHtmlReport,
  buildMcmcQpcrScript,
  buildReproducibleRScript,
  calculateExpression,
  calculateStandardCurves,
  calculateTwoGroupPower,
  comparePlateLayoutStrategies,
  createDefaultAnalysisConfig,
  createDefaultChartStyle,
  DEFAULT_KINETICS_CONFIG,
  deserializeProject,
  evaluateReferenceStability,
  expandWellRange,
  exportPlateLayoutCsv,
  exportRdmlZipBytes,
  exportRdesTsv,
  inferPlateFormat,
  parseExcelBytes,
  parseInstrumentText,
  parseRdmlBytes,
  parseRdesTsv,
  renderExpressionSvg,
  runMiqeDiagnostics,
  serializeProject,
  type AnalysisConfig,
  type ColumnMapping,
  type KineticsConfig,
  type McmcQpcrConfig,
  type PlateData,
  type PlateLayoutPlanInput,
  type PoissonSamplingInput,
  type PowerCalcInput,
  type QpcrProject,
  type SeriesFillDirection,
  type StandardCurveConfig,
  type WellRecord,
  type WellRole,
} from '@qpcrtools/core';
import type { McpToolDefinition } from './protocol.js';

function loadProjectFromPath(projectPath: string): QpcrProject {
  const abs = path.resolve(projectPath);
  const text = fs.readFileSync(abs, 'utf8');
  return deserializeProject(text);
}

function saveProjectAtomic(projectPath: string, project: QpcrProject): string {
  const abs = path.resolve(projectPath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const updated: QpcrProject = { ...project, updatedAt: new Date().toISOString() };
  const tmpPath = `${abs}.qpcr_tmp`;
  fs.writeFileSync(tmpPath, serializeProject(updated), 'utf8');
  fs.renameSync(tmpPath, abs);
  return abs;
}

function getActivePlate(project: QpcrProject, plateId?: string, kind: 'expression' | 'standard_curve' = 'expression'): PlateData {
  if (plateId) {
    const found = project.plates.find((p) => p.id === plateId);
    if (found) return found;
  }
  const activeId = kind === 'standard_curve' ? project.activeStandardCurvePlateId : project.activeExpressionPlateId;
  const byActive = project.plates.find((p) => p.id === activeId);
  if (byActive) return byActive;
  const byKind = project.plates.find((p) => p.kind === kind);
  if (byKind) return byKind;
  if (project.plates.length > 0) return project.plates[0];
  throw new Error('No plate found in project.');
}

function sha256Hex(data: Uint8Array | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'qpcr_parse_plate',
    description:
      'Parse raw qPCR instrument output (CSV, TSV, Excel .xlsx, 96/384-well Cq matrix, RDML v1.3 .rdml/.xml, or RDES .tsv) into structured wells and optionally create or update a .qpcrproj file.',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: { type: 'string', description: 'Local path to CSV/TSV/XLSX/RDML/RDES file.' },
        content: { type: 'string', description: 'Inline raw CSV/TSV/matrix/RDES text (used if filePath is omitted).' },
        plateName: { type: 'string', description: 'Display name for the imported plate.' },
        kind: { type: 'string', enum: ['expression', 'standard_curve'], default: 'expression' },
        mapping: { type: 'object', description: 'Optional explicit column name mapping override.' },
        outputProjectPath: { type: 'string', description: 'Optional .qpcrproj path to create or append this plate into.' },
      },
    },
  },
  {
    name: 'qpcr_edit_wells',
    description:
      'Edit per-well or batch metadata (gene, group, bioRep, techRep, sampleName, role, concentration, factor2, blockId, cq, excluded) on a .qpcrproj plate. Supports wellIds, rectangular/row/col range expressions (e.g. "A01:A12", "row:B", "col:1-3"), and one-click autoReplicateSeries or autoDilutionSeries fill.',
    inputSchema: {
      type: 'object',
      required: ['projectPath'],
      properties: {
        projectPath: { type: 'string', description: 'Path to .qpcrproj file to edit.' },
        outputProjectPath: { type: 'string', description: 'Optional output .qpcrproj path (defaults to projectPath).' },
        plateId: { type: 'string', description: 'Optional plateId (defaults to active expression plate).' },
        wellIds: { type: 'array', items: { type: 'string' }, description: 'Explicit list of well IDs (e.g. ["A01","A02"]).' },
        range: { type: 'string', description: 'Well range expression (e.g. "A01:A12", "row:A-B", "col:1-3").' },
        patch: {
          type: 'object',
          description: 'Uniform fields to apply to all selected wells (gene, group, bioRep, techRep, sampleName, role, concentration, factor2, blockId, cq, excluded, excludeReason).',
        },
        autoReplicateSeries: {
          type: 'object',
          description: 'Auto-fill BioRep × TechRep sequence across selected wells.',
          properties: {
            startBioRep: { type: 'number', default: 1 },
            techRepsPerBioRep: { type: 'number', default: 3 },
            direction: { type: 'string', enum: ['row_major', 'col_major'], default: 'row_major' },
            samplePrefix: { type: 'string' },
            gene: { type: 'string' },
            group: { type: 'string' },
            role: { type: 'string' },
          },
        },
        autoDilutionSeries: {
          type: 'object',
          description: 'Auto-fill standard curve geometric dilution series across selected wells.',
          properties: {
            startConcentration: { type: 'number' },
            dilutionFactor: { type: 'number' },
            techRepsPerStep: { type: 'number', default: 3 },
            direction: { type: 'string', enum: ['row_major', 'col_major'], default: 'row_major' },
            gene: { type: 'string' },
            group: { type: 'string' },
          },
        },
      },
    },
  },
  {
    name: 'qpcr_analyze_kinetics',
    description:
      'Analyze raw amplification and melt fluorescence curves (LinRegPCR W-o-L, Richards 5P/Cy0, Savitzky-Golay FDM/SDM/TD0, hookreg, KOD/SOD, melt -dF/dT deconvolution, Ncopy) on a .qpcrproj plate.',
    inputSchema: {
      type: 'object',
      required: ['projectPath'],
      properties: {
        projectPath: { type: 'string' },
        plateId: { type: 'string' },
        kineticsConfig: { type: 'object' },
        applyCqToPlate: { type: 'boolean', default: false },
        syncEfficienciesToLibrary: { type: 'boolean', default: false },
      },
    },
  },
  {
    name: 'qpcr_standard_curve',
    description:
      'Fit OLS or WLS standard curves with quadratic nonlinearity Extra-SS F-test, LoD/LoQ, and dynamic range; optionally sync valid efficiencies to the project geneLibrary.',
    inputSchema: {
      type: 'object',
      required: ['projectPath'],
      properties: {
        projectPath: { type: 'string' },
        plateId: { type: 'string' },
        config: { type: 'object', description: 'Optional StandardCurveConfig overrides (dilution, lowestConcen, highestConcen, byMean, regressionMode).' },
        syncToGeneLibrary: { type: 'boolean', default: false },
      },
    },
  },
  {
    name: 'qpcr_ref_stability',
    description:
      'Evaluate reference gene stability using efficiency-aware geNorm, NormFinder, BestKeeper, and Comparative ΔCt 4-method geometric mean ranking.',
    inputSchema: {
      type: 'object',
      required: ['projectPath'],
      properties: {
        projectPath: { type: 'string' },
        plateId: { type: 'string' },
        useEfficiency: { type: 'boolean', default: true },
      },
    },
  },
  {
    name: 'qpcr_quantify_expression',
    description:
      'Run MIQE 2.0 relative/absolute quantification (delta_delta_ct, pfaffl, qbase_cnrq, common_base_wdct, rqpcr, delta_ct, standard_curve_abs) with IRC, array normalization, MNAR MI, Shapiro-Wilk/Levene assumption checks, pairwise/ANOVA/ANCOVA/2-Way ANOVA/REML LMM, and MIQE diagnostics.',
    inputSchema: {
      type: 'object',
      required: ['projectPath'],
      properties: {
        projectPath: { type: 'string' },
        plateId: { type: 'string' },
        analysisConfig: { type: 'object', description: 'Optional AnalysisConfig overrides.' },
        saveConfigToProject: { type: 'boolean', default: false },
      },
    },
  },
  {
    name: 'qpcr_design_planner',
    description:
      'Run MIQE 2.0 experimental design calculators: low-copy Poisson sampling / LoD95 / varPCR theoretical diagnostic, exact two-sample t-test power calculator, and Sample Maximization vs Gene Maximization plate planner.',
    inputSchema: {
      type: 'object',
      properties: {
        poisson: { type: 'object', description: 'PoissonSamplingInput (meanCopies, efficiency, nTechReps, observedCqSd, assayFloorCqSd).' },
        power: { type: 'object', description: 'PowerCalcInput (targetLog2Fc, bioSdLog2, alpha, targetPower).' },
        plateLayout: { type: 'object', description: 'PlateLayoutPlanInput (nGroups, nBioRepsPerGroup, nTechReps, nTargetGenes, nRefGenes, plateFormat, includeNtcPerGene, includeNoRtPerSample, nIrcWellsPerGene).' },
      },
    },
  },
  {
    name: 'qpcr_export_report',
    description:
      'Export publication-ready outputs from a .qpcrproj file to disk: svg, html (Apple HIG report), xlsx, rdml, rdes, r_script, mcmc_r_script, analysis_record, or layout_csv.',
    inputSchema: {
      type: 'object',
      required: ['projectPath', 'format', 'outputPath'],
      properties: {
        projectPath: { type: 'string' },
        format: {
          type: 'string',
          enum: ['svg', 'html', 'xlsx', 'rdml', 'rdes', 'r_script', 'mcmc_r_script', 'analysis_record', 'layout_csv'],
        },
        outputPath: { type: 'string' },
        mcmcConfig: { type: 'object', description: 'Optional McmcQpcrConfig when format="mcmc_r_script".' },
      },
    },
  },
];

export async function executeMcpTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  switch (name) {
    case 'qpcr_parse_plate': {
      const filePath = typeof args.filePath === 'string' ? args.filePath : undefined;
      const inlineContent = typeof args.content === 'string' ? args.content : undefined;
      if (!filePath && !inlineContent) {
        throw new Error('Provide either filePath or content.');
      }
      const kind = args.kind === 'standard_curve' ? 'standard_curve' : 'expression';
      const plateName =
        typeof args.plateName === 'string' && args.plateName.trim()
          ? args.plateName.trim()
          : filePath
            ? path.basename(filePath, path.extname(filePath))
            : 'Imported_Plate';
      const mapping = (args.mapping && typeof args.mapping === 'object' ? args.mapping : undefined) as
        | ColumnMapping
        | undefined;

      let wells: WellRecord[] = [];
      let instrument: PlateData['instrument'] = 'generic_table';
      let warnings: string[] = [];

      if (filePath) {
        const abs = path.resolve(filePath);
        if (/\.(rdml|xml)$/i.test(abs)) {
          const bytes = new Uint8Array(fs.readFileSync(abs));
          const res = await parseRdmlBytes(bytes);
          wells = res.wells;
          warnings = res.warnings;
          instrument = 'rdml_v13';
        } else if (/\.(xlsx|xls)$/i.test(abs)) {
          const bytes = new Uint8Array(fs.readFileSync(abs));
          const wb = parseExcelBytes(bytes);
          const first = wb.sheetNames[0];
          const res = parseInstrumentText(first ? wb.csvBySheet[first] : '', mapping);
          wells = res.wells;
          warnings = res.warnings;
          instrument = res.instrument;
        } else {
          const text = fs.readFileSync(abs, 'utf8');
          const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
          if (firstLine.includes('\t') && /^well\t+sample\t+sample type\t+target/i.test(firstLine.trim())) {
            const res = parseRdesTsv(text);
            wells = res.wells;
            warnings = res.warnings;
            instrument = 'rdes_tsv';
          } else {
            const res = parseInstrumentText(text, mapping);
            wells = res.wells;
            warnings = res.warnings;
            instrument = res.instrument;
          }
        }
      } else if (inlineContent) {
        const firstLine = inlineContent.split(/\r?\n/, 1)[0] ?? '';
        if (firstLine.includes('\t') && /^well\t+sample\t+sample type\t+target/i.test(firstLine.trim())) {
          const res = parseRdesTsv(inlineContent);
          wells = res.wells;
          warnings = res.warnings;
          instrument = 'rdes_tsv';
        } else {
          const res = parseInstrumentText(inlineContent, mapping);
          wells = res.wells;
          warnings = res.warnings;
          instrument = res.instrument;
        }
      }

      const now = new Date().toISOString();
      const plate: PlateData = {
        id: `plate_${Date.now()}`,
        name: plateName,
        kind,
        format: inferPlateFormat(wells),
        instrument,
        importedAt: now,
        sourceFile: filePath ? path.resolve(filePath) : undefined,
        wells,
      };

      let savedProjectPath: string | undefined;
      if (typeof args.outputProjectPath === 'string' && args.outputProjectPath.trim()) {
        const absOut = path.resolve(args.outputProjectPath);
        let project: QpcrProject;
        if (fs.existsSync(absOut)) {
          project = loadProjectFromPath(absOut);
          project.plates = [...project.plates, plate];
        } else {
          project = {
            schemaVersion: '2.0.0',
            id: `proj_${Date.now()}`,
            name: plateName,
            description: `Created via @qpcrtools/mcp from ${plateName}`,
            createdAt: now,
            updatedAt: now,
            plates: [plate],
            activeExpressionPlateId: kind === 'expression' ? plate.id : null,
            activeStandardCurvePlateId: kind === 'standard_curve' ? plate.id : null,
            geneLibrary: {},
            standardCurveConfig: {
              plateId: kind === 'standard_curve' ? plate.id : '',
              lowestConcen: 1,
              highestConcen: 10000,
              dilution: 10,
              byMean: true,
            },
            analysisConfig: createDefaultAnalysisConfig(),
            chartStyle: createDefaultChartStyle(),
            notes: '',
            snapshots: [],
          };
        }
        if (kind === 'expression') project.activeExpressionPlateId = plate.id;
        else {
          project.activeStandardCurvePlateId = plate.id;
          project.standardCurveConfig.plateId = plate.id;
        }
        savedProjectPath = saveProjectAtomic(absOut, project);
      }

      return {
        plateId: plate.id,
        plateName: plate.name,
        kind: plate.kind,
        format: plate.format,
        instrument: plate.instrument,
        wellCount: plate.wells.length,
        warnings,
        savedProjectPath,
        sampleWells: plate.wells.slice(0, 8),
      };
    }

    case 'qpcr_edit_wells': {
      const projectPath = String(args.projectPath ?? '');
      if (!projectPath) throw new Error('projectPath is required.');
      const project = loadProjectFromPath(projectPath);
      const plate = getActivePlate(project, typeof args.plateId === 'string' ? args.plateId : undefined, 'expression');

      let targetWellIds: string[] = [];
      if (Array.isArray(args.wellIds)) {
        targetWellIds.push(...args.wellIds.map(String));
      }
      if (typeof args.range === 'string' && args.range.trim()) {
        targetWellIds.push(...expandWellRange(args.range, plate.format));
      }
      targetWellIds = Array.from(new Set(targetWellIds));
      if (targetWellIds.length === 0) {
        throw new Error('No target wells specified (provide wellIds or range, e.g. "A01:A12").');
      }

      let updates: Record<string, Partial<WellRecord>> = {};
      if (args.patch && typeof args.patch === 'object') {
        const p = args.patch as Partial<WellRecord>;
        for (const id of targetWellIds) {
          updates[id] = { ...p };
        }
      }

      if (args.autoReplicateSeries && typeof args.autoReplicateSeries === 'object') {
        const s = args.autoReplicateSeries as Record<string, unknown>;
        const seriesUpdates = buildAutoReplicateUpdates(plate.wells, targetWellIds, {
          startBioRep: Number(s.startBioRep ?? 1),
          techRepsPerBioRep: Number(s.techRepsPerBioRep ?? 3),
          direction: (s.direction === 'col_major' ? 'col_major' : 'row_major') as SeriesFillDirection,
          samplePrefix: typeof s.samplePrefix === 'string' ? s.samplePrefix : undefined,
          gene: typeof s.gene === 'string' ? s.gene : undefined,
          group: typeof s.group === 'string' ? s.group : undefined,
          role: typeof s.role === 'string' ? (s.role as WellRole) : undefined,
        });
        for (const [wid, patch] of Object.entries(seriesUpdates)) {
          updates[wid] = { ...(updates[wid] ?? {}), ...patch };
        }
      }

      if (args.autoDilutionSeries && typeof args.autoDilutionSeries === 'object') {
        const d = args.autoDilutionSeries as Record<string, unknown>;
        const dilUpdates = buildDilutionSeriesUpdates(plate.wells, targetWellIds, {
          startConcentration: Number(d.startConcentration ?? 10000),
          dilutionFactor: Number(d.dilutionFactor ?? 10),
          techRepsPerStep: Number(d.techRepsPerStep ?? 3),
          direction: (d.direction === 'col_major' ? 'col_major' : 'row_major') as SeriesFillDirection,
          gene: typeof d.gene === 'string' ? d.gene : undefined,
          group: typeof d.group === 'string' ? d.group : undefined,
        });
        for (const [wid, patch] of Object.entries(dilUpdates)) {
          updates[wid] = { ...(updates[wid] ?? {}), ...patch };
        }
      }

      const nextWells = applyPerWellUpdates(plate.wells, updates, true);
      project.plates = project.plates.map((p) => (p.id === plate.id ? { ...p, wells: nextWells } : p));
      const outPath = saveProjectAtomic(
        typeof args.outputProjectPath === 'string' && args.outputProjectPath.trim() ? args.outputProjectPath : projectPath,
        project
      );

      const touchedSet = new Set(Object.keys(updates));
      return {
        savedProjectPath: outPath,
        plateId: plate.id,
        updatedCount: touchedSet.size,
        totalWells: nextWells.length,
        preview: nextWells.filter((w) => touchedSet.has(w.well)).slice(0, 12),
      };
    }

    case 'qpcr_analyze_kinetics': {
      const projectPath = String(args.projectPath ?? '');
      const project = loadProjectFromPath(projectPath);
      const plate = getActivePlate(project, typeof args.plateId === 'string' ? args.plateId : undefined, 'expression');
      const kCfg: KineticsConfig = {
        ...DEFAULT_KINETICS_CONFIG,
        ...(project.kineticsConfig ?? {}),
        ...((args.kineticsConfig && typeof args.kineticsConfig === 'object' ? args.kineticsConfig : {}) as Partial<KineticsConfig>),
      };
      const report = analyzePlateKinetics(plate.wells, kCfg);

      let saved = false;
      if (args.applyCqToPlate === true) {
        const cqMap = new Map(report.wells.map((w) => [`${w.well}\x1f${w.gene}`, w.selectedCq]));
        project.plates = project.plates.map((p) =>
          p.id !== plate.id
            ? p
            : {
                ...p,
                wells: p.wells.map((w) => {
                  const k = `${w.well}\x1f${w.gene}`;
                  if (!cqMap.has(k)) return w;
                  const cq = cqMap.get(k) ?? null;
                  return { ...w, cq, rawCqText: cq !== null ? cq.toFixed(4) : 'Undetermined' };
                }),
              }
        );
        saved = true;
      }
      if (args.syncEfficienciesToLibrary === true) {
        for (const t of report.byTarget) {
          if (t.meanEfficiency !== null && Number.isFinite(t.meanEfficiency) && t.meanEfficiency > 1) {
            project.geneLibrary[t.gene] = {
              gene: t.gene,
              amplificationFactor: t.meanEfficiency,
              efficiency: t.meanEfficiency - 1,
              source: 'imported',
              updatedAt: new Date().toISOString(),
            };
          }
        }
        saved = true;
      }
      if (saved) saveProjectAtomic(projectPath, project);

      return {
        hasNegativeRawSignal: report.hasNegativeRawSignal,
        warnings: report.warnings,
        byTarget: report.byTarget,
        wellsCount: report.wells.length,
        wells: report.wells.map(({ correctedFluorescence: _omit, ...rest }) => rest),
      };
    }

    case 'qpcr_standard_curve': {
      const projectPath = String(args.projectPath ?? '');
      const project = loadProjectFromPath(projectPath);
      const scPlate = getActivePlate(project, typeof args.plateId === 'string' ? args.plateId : undefined, 'standard_curve');
      const scCfg: StandardCurveConfig = {
        ...project.standardCurveConfig,
        plateId: scPlate.id,
        ...((args.config && typeof args.config === 'object' ? args.config : {}) as Partial<StandardCurveConfig>),
      };
      const results = calculateStandardCurves(scPlate.wells, scCfg);

      if (args.syncToGeneLibrary === true) {
        for (const sc of results) {
          if (!sc.passR2) continue;
          project.geneLibrary[sc.gene] = {
            gene: sc.gene,
            amplificationFactor: sc.amplificationFactor,
            efficiency: sc.efficiency,
            slope: sc.slope,
            intercept: sc.intercept,
            rSquared: sc.rSquared,
            pValue: sc.pValue,
            minCq: sc.minCq,
            maxCq: sc.maxCq,
            dilution: sc.dilution,
            source: 'standard_curve',
            updatedAt: new Date().toISOString(),
          };
        }
        saveProjectAtomic(projectPath, project);
      }

      return {
        plateId: scPlate.id,
        curvesCount: results.length,
        results,
      };
    }

    case 'qpcr_ref_stability': {
      const projectPath = String(args.projectPath ?? '');
      const project = loadProjectFromPath(projectPath);
      const plate = getActivePlate(project, typeof args.plateId === 'string' ? args.plateId : undefined, 'expression');
      const useEfficiency = args.useEfficiency !== false;
      const report = evaluateReferenceStability(plate.wells, project.geneLibrary, { useEfficiency });
      return report;
    }

    case 'qpcr_quantify_expression': {
      const projectPath = String(args.projectPath ?? '');
      const project = loadProjectFromPath(projectPath);
      const plate = getActivePlate(project, typeof args.plateId === 'string' ? args.plateId : undefined, 'expression');
      const cfg: AnalysisConfig = {
        ...project.analysisConfig,
        ...((args.analysisConfig && typeof args.analysisConfig === 'object' ? args.analysisConfig : {}) as Partial<AnalysisConfig>),
      };
      const allExpressionPlates = project.plates.filter((p) => p.kind === 'expression');
      const expressionResult = calculateExpression(plate.wells, cfg, project.geneLibrary, {
        allExpressionPlates,
      });

      const scPlate =
        project.plates.find((p) => p.id === project.activeStandardCurvePlateId) ??
        project.plates.find((p) => p.kind === 'standard_curve') ??
        null;
      const standardCurves = scPlate ? calculateStandardCurves(scPlate.wells, project.standardCurveConfig) : [];
      const diagnostics = runMiqeDiagnostics({
        expressionPlate: plate,
        standardCurvePlate: scPlate,
        standardCurves,
        analysisConfig: cfg,
        expressionResult,
      });

      if (args.saveConfigToProject === true) {
        project.analysisConfig = cfg;
        saveProjectAtomic(projectPath, project);
      }

      return {
        expressionResult,
        diagnostics,
      };
    }

    case 'qpcr_design_planner': {
      const out: Record<string, unknown> = {};
      if (args.poisson && typeof args.poisson === 'object') {
        out.poisson = analyzePoissonAndVarPcr(args.poisson as unknown as PoissonSamplingInput);
      }
      if (args.power && typeof args.power === 'object') {
        out.power = calculateTwoGroupPower(args.power as unknown as PowerCalcInput);
      }
      if (args.plateLayout && typeof args.plateLayout === 'object') {
        out.plateLayout = comparePlateLayoutStrategies(args.plateLayout as unknown as PlateLayoutPlanInput);
      }
      if (Object.keys(out).length === 0) {
        throw new Error('Provide at least one of: poisson, power, or plateLayout.');
      }
      return out;
    }

    case 'qpcr_export_report': {
      const projectPath = String(args.projectPath ?? '');
      const format = String(args.format ?? '');
      const outputPath = path.resolve(String(args.outputPath ?? ''));
      const project = loadProjectFromPath(projectPath);
      const plate = getActivePlate(project, undefined, 'expression');
      const scPlate =
        project.plates.find((p) => p.id === project.activeStandardCurvePlateId) ??
        project.plates.find((p) => p.kind === 'standard_curve') ??
        null;
      const standardCurves = scPlate ? calculateStandardCurves(scPlate.wells, project.standardCurveConfig) : [];
      const allExpressionPlates = project.plates.filter((p) => p.kind === 'expression');
      const expressionResult = calculateExpression(plate.wells, project.analysisConfig, project.geneLibrary, {
        allExpressionPlates,
      });
      const refStability = evaluateReferenceStability(plate.wells, project.geneLibrary, {
        useEfficiency: project.analysisConfig.refStabilityUseEfficiency ?? true,
      });
      const diagnostics = runMiqeDiagnostics({
        expressionPlate: plate,
        standardCurvePlate: scPlate,
        standardCurves,
        analysisConfig: project.analysisConfig,
        expressionResult,
      });

      fs.mkdirSync(path.dirname(outputPath), { recursive: true });
      let written: Uint8Array | string;

      switch (format) {
        case 'svg':
          written = renderExpressionSvg(expressionResult, project.chartStyle);
          fs.writeFileSync(outputPath, written, 'utf8');
          break;
        case 'html':
          written = buildHtmlReport({
            project,
            expressionPlate: plate,
            expressionResult,
            standardCurves,
            diagnostics,
          });
          fs.writeFileSync(outputPath, written, 'utf8');
          break;
        case 'xlsx':
          written = await buildExcelWorkbookBytes({
            project,
            expressionPlate: plate,
            expressionResult,
            standardCurves,
            refStability,
            diagnostics,
          });
          fs.writeFileSync(outputPath, written);
          break;
        case 'rdml':
          written = exportRdmlZipBytes(plate, project.analysisConfig.referenceGenes, null);
          fs.writeFileSync(outputPath, written);
          break;
        case 'rdes':
          written = exportRdesTsv(plate, 'amplification', project.analysisConfig.referenceGenes);
          fs.writeFileSync(outputPath, written, 'utf8');
          break;
        case 'r_script':
          written = buildReproducibleRScript(project);
          fs.writeFileSync(outputPath, written, 'utf8');
          break;
        case 'mcmc_r_script':
          written = buildMcmcQpcrScript({
            project,
            plate,
            config: (args.mcmcConfig && typeof args.mcmcConfig === 'object' ? args.mcmcConfig : undefined) as
              | Partial<McmcQpcrConfig>
              | undefined,
          });
          fs.writeFileSync(outputPath, written, 'utf8');
          break;
        case 'analysis_record':
          written = buildAnalysisRecordText({
            project,
            expressionPlate: plate,
            expressionResult,
            standardCurves,
            diagnostics,
          });
          fs.writeFileSync(outputPath, written, 'utf8');
          break;
        case 'layout_csv':
          written = exportPlateLayoutCsv(plate);
          fs.writeFileSync(outputPath, written, 'utf8');
          break;
        default:
          throw new Error(`Unsupported export format: ${format}`);
      }

      const bytes = typeof written === 'string' ? Buffer.byteLength(written, 'utf8') : written.byteLength;
      return {
        format,
        outputPath,
        bytes,
        sha256: sha256Hex(written),
      };
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}
