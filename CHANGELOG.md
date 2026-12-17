# Changelog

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
