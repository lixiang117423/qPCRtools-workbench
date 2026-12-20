# qPCRtools Workbench

A local-first, cross-platform **MIQE 2.0 RT-qPCR analysis workbench** built with **Tauri v2**, **React 19**, and **TypeScript**, with independent base-R numerical verification across all statistical and kinetic algorithms.

---

## Download Installers (Windows & macOS)

Pre-built native desktop installers are compiled automatically via GitHub Actions on every release:

| Platform | Architecture | Installer |
| :--- | :--- | :--- |
| **Windows** | x64 (`x86_64`) | `.exe` (NSIS) / `.msi` (WiX) — see [GitHub Releases](https://github.com/lixiang117423/qPCRtools-workbench/releases) |
| **macOS** | Apple Silicon (`arm64` / M1–M4) | `qPCRtools_*_aarch64.dmg` — see [GitHub Releases](https://github.com/lixiang117423/qPCRtools-workbench/releases) |
| **macOS** | Intel (`x86_64`) | `qPCRtools_*_x64.dmg` — see [GitHub Releases](https://github.com/lixiang117423/qPCRtools-workbench/releases) |

> **macOS Gatekeeper note**: Because open-source community builds are unsigned, if macOS displays a Gatekeeper warning on first launch, run `xattr -cr /Applications/qPCRtools.app` or right-click → **Open**.

---

## Key Capabilities (v2.5.1)

- **Grounded AI Q&A Copilot & 16-Provider Settings**: Built-in right-hand AI Copilot (`⌘J`) with freely resizable docked width (drag left border, double-click reset) and one-click detachable 8-way resizable floating window mode, zero-hallucination whole-project qPCR Q&A, scope-aware Module Briefs, undoable (`⌘Z`) natural-language chart/method tweaks, 16 categorized AI provider presets (DeepSeek, Qwen, GLM, Kimi, Doubao, SiliconFlow, MiniMax, OpenAI, Anthropic, Gemini, OpenRouter, Groq, xAI, local Magpie/Ollama, Custom Relay), Magpie-style live model discovery + `models.dev` 24h catalog sync, Tauri zero-CORS HTTP proxy with POSIX `0600` local key storage (`~/.qpcrtools/ai-settings.json`, never exported in `.qpcrproj`), and strict raw-fluorescence privacy guardrails.

- **Raw Cq-Only Import & Interactive Well Metadata Editor**: Import bare `Well,Cq` files, 96/384-well Cq matrices, or raw instrument exports without a metadata sheet, then edit `Gene`, `Group`, `BioRep`, `TechRep`, `Sample Name`, `Role`, `Concentration`, `Factor2`, `Block ID`, and `Cq` directly on the plate canvas, in the Well Inspector (with one-click **Auto-Fill BioRep × TechRep** and **Standard Dilution Series**), or inline in the Well Records table, plus full Layout CSV export.
- **AI Agents MCP Interface (`@qpcrtools/mcp`)**: Zero-dependency, standards-compliant **Model Context Protocol (MCP)** stdio JSON-RPC 2.0 server exposing 8 full-pipeline tools (`qpcr_parse_plate`, `qpcr_edit_wells`, `qpcr_analyze_kinetics`, `qpcr_standard_curve`, `qpcr_ref_stability`, `qpcr_quantify_expression`, `qpcr_design_planner`, `qpcr_export_report`) and 3 resources for **Antigravity**, **Claude Desktop**, **Cursor**, and **Codex CLI**. See [packages/qpcr-mcp/README.md](packages/qpcr-mcp/README.md).

- **Multi-Instrument & Open-Standard Import**: Bio-Rad CFX, ABI QuantStudio, Roche LightCycler, Qiagen Rotor-Gene, 96/384-well plate matrices, **RDML v1.3** (`.rdml` ZIP / `.xml`), and **RDES** (`.tsv`) raw fluorescence & melt curves.
- **Raw Fluorescence Kinetics & Melt QC**: 5-point Savitzky-Golay derivatives (`FDM`/`SDM`/`TD0`), Richards 5P sigmoid fitting (`Cy0`), LinRegPCR baseline + 4-point Window-of-Linearity target efficiency, hook-effect detection (`hookreg`), KOD/SOD kinetic outlier diagnostics, and melt-curve derivative (`-dF/dT`) deconvolution.
- **Standard Curves & Reference Stability**: OLS & WLS standard curve regression, quadratic nonlinearity Extra-SS $F$-test, LoD/LoQ & dynamic range; efficiency-aware **geNorm**, **NormFinder**, **BestKeeper**, and **Comparative $\Delta C_t$** 4-method comprehensive ranking.
- **Relative & Absolute Quantification**: $2^{-\Delta\Delta C_t}$, $2^{-\Delta C_t}$, Pfaffl, qBase/CNRQ (Taylor error propagation), Common Base ($w\Delta C_q$), RqPCR, and Standard Curve Absolute (`CalExpCurve`), plus Cross-Plate **IRC (Factor-qPCR)**, high-throughput array normalization (Global Mean / Quantile / Rank-Invariant), and deterministic **MNAR Multiple Imputation** (Rubin's Rules).
- **Statistical Engine & Multifactor Models**: Shapiro-Wilk & Brown-Forsythe Levene assumption tree, Welch/Student/Paired $t$-test, Exact Wilcoxon, One-Way ANOVA + Tukey HSD / Dunnett, Kruskal-Wallis + Dunn, **ANCOVA** (Hampton 2025) with Q-Q & Scale-Location diagnostics, **2-Way Factorial ANOVA** (Type-II SS), and **REML Random-Intercept LMM**.
- **Experimental Design & Local R Bridge**: Low-copy Poisson sampling / LoD95 / `varPCR` diagnostic calculator, exact two-group power calculator, Sample-Maximization vs Gene-Maximization plate planner, and **MCMC.qpcr** local R script generator + posterior HPD CSV importer & forest plot.
- **Publication Exports**: True-vector SVG & PDF (exact cm dimensions), 300/600 DPI PNG, multi-sheet Excel (`.xlsx`), Apple HIG self-contained HTML report, RDML v1.3 / RDES archives, and standalone reproducible `.R` scripts.

---

## Development & Verification

### Prerequisites
- Node.js `>= 22`
- Rust toolchain (`rustup`, for Tauri v2 desktop builds)
- Optional: R (`Rscript`) for independent base-R numerical validation

### Commands

```bash
npm ci
npm run typecheck
npm run test:core
npm run build:mcp
npm run test:mcp
npm run dev:web
npm run build:web
npm run build:desktop
```

### Independent Base-R Verification

All core statistical, kinetic, and experimental-design algorithms are cross-checked against independent base-R scripts in `validation/` (238/238 numerical checks PASS across v2.0–v2.3).

---

## License

MIT License — see [LICENSE](LICENSE).
