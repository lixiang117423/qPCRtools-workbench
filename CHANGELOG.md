# Changelog

## [2.5.1] — 2026-12-21 07:25

### Added
- **Freely Resizable & Detachable Floating AI Q&A Window (`AiCopilotPanel.tsx`, `workbenchStore.ts`, `App.tsx`, `i18n/index.ts`)**:
  - Added a docked left-edge drag resize handle (`320px` – `72%` viewport / `960px` max) with double-click reset to `400px`, persistent width in `localStorage` (excluded from `.qpcrproj`), and dynamic toast offset so notifications never cover the send button.
  - Added one-click Floating Window mode (`PictureInPicture2` / `PanelRight` toggle) with draggable title bar and 8-direction edge/corner resizing (width + height + viewport clamping).
  - **Verified**: `npm run typecheck` (0 errors), `npm test` (7/7 files, 38/38 tests PASS), live browser drag-resize QA at `1440×900` (0 console errors), and local macOS Apple Silicon release bundle (`qPCRtools.app` 4.59 MiB installed to `/Applications/qPCRtools.app`, binary MD5 `50475a161e2332110fe27f9e8bbc464c`, SHA-256 `73d838a4830c616fa349c711ebaf4f7aaa00b39b7b03f6a886612c6cdebe7423`; `qPCRtools_2.5.1_aarch64.dmg` 2.67 MiB, MD5 `72cdc7ad55e9e20c26ffdd9c874efe5e`, SHA-256 `10fbd1981f301f2d2d13674fee7a923833ef8ca48d063dd46d87ade413cb960c`).

## [2.5.0] — 2026-12-21 07:14

### Added
- **GeneKin-Style Grounded AI Q&A Copilot & 16-Provider Settings (`packages/qpcr-core/src/ai/`, `apps/desktop/src-tauri/`, `apps/web/src/components/ai/`)**:
  - Added pure-TypeScript grounded AI engine in `@qpcrtools/core` (`types.ts`, `providers.ts`, `catalog.ts`, `client.ts`, `qa-engine.ts`): 16 built-in provider presets across 4 categories (China, Global, Local Ollama/Magpie, Custom Relay), Magpie-style live model discovery + `models.dev` 24h catalog enrichment, multi-protocol dispatch (`openai_compatible`, `anthropic`, `gemini`), reasoning-model resilience (`<think>` closed/truncated stripping, `content: null` retry, `expectJson: false` retry), strict privacy guardrails blocking raw fluorescence curves and API keys, whole-project qPCR dossier & zero-hallucination offline Q&A + Module Brief fallback, and undoable natural-language chart/analysis adjustments (`⌘Z`).
  - Added Tauri v2 Rust zero-CORS HTTP proxy (`ai_http_request`) and POSIX `0600` local settings persistence (`~/.qpcrtools/ai-settings.json`, excluded from `.qpcrproj` exports) plus Vite dev proxy (`/__ai_proxy`) and static web fallback (`apps/web/src/lib/aiBridge.ts`).
  - Added `AiCopilotPanel.tsx` (full Markdown/GFM table renderer, citation chips, Q&A Chat + Module Brief tabs, Light/Dark & ZH/EN support) and `AiSettingsModal.tsx`, wired into `TitleBar`, `App.tsx` (`⌘J`), and `CommandPalette` (`⌘K`).
  - **Verified**: `npm run typecheck` (0 errors), `npm test` (7/7 test files, 38/38 tests PASS including 11 new `ai-qa.test.ts` cases), `npm run build:mcp` & `npm run build:web` (clean build), live interactive browser QA across Light/Dark & ZH/EN modes (0 console errors), and local macOS Apple Silicon release bundle (`qPCRtools.app` 4.59 MiB installed to `/Applications/qPCRtools.app`, binary MD5 `2b2027ecbaebcbb91cd1d645b10ee820`, SHA-256 `c4d023337da9e4e91faa7dddf096fed78c35264bd7da25ff52823ceac94082a5`; `qPCRtools_2.5.0_aarch64.dmg` 2.67 MiB, MD5 `2753fbba9279db0471031ae2c2b5f1c1`, SHA-256 `5fc4844e4c687b93c64b01b52aa89d7d9ba2d3926b977ef8ed0590b610e89d1f`).

## [2.4.0] — 2026-12-17 (Updated 19:48)

### Added
- **Dual-Journal Manuscript Packages (`manuscript/`)**: Added complete, Crossref-verified manuscript packages (LaTeX source, 600 DPI PNG + Type-42 vector PDF figures, compiled PDFs, synchronized Word `.docx`, Supplementary Information, Cover Letters, and `SUBMISSION_CHECKLIST.md`, plus build/audit scripts in `manuscript/scripts/`) for both ***Bioinformatics* (Application Note)** (`manuscript/bioinformatics/`, abstract 285 words + body 1,504 words, 1 main figure + 1 table) and ***iMeta* (Research Article)** (`manuscript/imeta/`, front matter 325 words + body 3,305 words, Highlights + Graphical Abstract + 4 main figures + 2 tables). All 11 figures passed independent visual QA (English-locale 1280×760 Retina UI capture, zero text overlap/clipping/border overflow) and all rebuilt PDF/DOCX deliverables are logged with MD5 + SHA-256 dual hashes.
- **Interactive Per-Well Metadata Editor & Raw Cq-Only Workflow**: Import raw instrument Cq files or bare `Well,Cq` / 96- or 384-well matrices without a metadata table; edit `Gene`, `Group`, `BioRep`, `TechRep`, `Sample Name`, `Role`, `Concentration`, `Factor2`, `Block ID`, and `Cq` via single-well sync, multi-well batch patch, **Auto-Fill BioRep × TechRep Series**, **Auto-Fill Standard Dilution Series**, or **Inline Table Editing** in `PlateView`, plus one-click Layout CSV export.
- **AI Agents MCP Server (`@qpcrtools/mcp`)**: Zero-dependency Model Context Protocol (MCP) stdio JSON-RPC 2.0 server (`packages/qpcr-mcp/`) exposing 8 full-pipeline tools and 3 read-only resources, plus an **AI Agent MCP** setup sub-tab in `DesignBridgeView` with ready-to-copy `mcp_config.json`.

### Fixed
- Added `"tauri": "tauri"` script to `apps/desktop/package.json` for `tauri-apps/tauri-action@v0` cross-platform GitHub Actions builds (Windows x64 `.exe`/`.msi` and macOS `arm64`/`x64` `.dmg`).

## [2.3.0] — 2026-12-17

### Added
- **Multifactor & Mixed-Effects UI**: End-to-end wiring of Type-II 2-Way Factorial ANOVA (`factor2`) and REML Random-Intercept LMM (`blockId`) in `calculateExpression()`, instrument parser auto-detection, Well Inspector batch assignment, `ExpressionView` Multifactor/LMM tab, and built-in `2×2 Factorial & Block LMM` demo preset.
- **Poisson / varPCR & Plate Layout Planner**: New `Design & R` view with low-copy Poisson detection probability & Cq SD curves, LoD95, theoretical `varPCR` variance-to-mean diagnostic (Kubista 2026), exact two-group power calculator (verified against R `stats::power.t.test(..., strict = TRUE)`), and MIQE 2.0 Sample Maximization vs Gene Maximization plate planner.
- **MCMC.qpcr Local R Bridge**: Generates syntax-verified, self-contained `MCMC.qpcr` R scripts (`informed`/`naive`/`classic` modes with inline or CSV data) and imports posterior HPD CSV results with forest plot SVG visualization.
- **Cross-Platform Desktop Packaging**: Complete Tauri v2 icon suite (PNG/ICO/ICNS) and GitHub Actions release pipeline for Windows (`.exe`/`.msi`) and macOS (Apple Silicon `aarch64` + Intel `x86_64` `.dmg`).

### Verified
- `npm run typecheck`: 0 errors
- `npm run test:core`: 23/23 tests PASS (4 test suites)
- Independent Base-R validation: 238/238 checks PASS (v2.0: 65/65, v2.1: 92/92, v2.2: 27/27, v2.3: 54/54)
- Local macOS Tauri v2 release bundle built and verified; all 6 UI views verified in Light & Dark themes with 0 console errors.

## [2.2.0] — 2026-12-17
- Raw fluorescence kinetics engine (LinRegPCR W-o-L, Richards 5P/Cy0, Savitzky-Golay FDM/SDM/TD0, hook effect, KOD/SOD), melt-curve `-dF/dT` deconvolution, zero-dependency RDML v1.3 & RDES import/export, and `KineticsView`.

## [2.1.0] — 2026-12-17
- Efficiency-aware geNorm/NormFinder, WLS standard curve + quadratic nonlinearity check, IRC/Factor-qPCR, array normalization, MNAR multiple imputation, qBase/CNRQ, Common Base, Shapiro-Wilk/Levene assumption tree, ANCOVA diagnostics, and SuperPlots/Volcano/Ref-Transparency charts.

## [2.0.0] — 2026-12-17
- Initial local-first Tauri v2 + React 19/TypeScript Workbench architecture (`@qpcrtools/core`, `@qpcrtools/web`, `@qpcrtools/desktop`).
