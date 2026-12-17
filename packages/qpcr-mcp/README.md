# `@qpcrtools/mcp` — AI Agents MCP Server for qPCRtools Workbench

A zero-dependency, standards-compliant **Model Context Protocol (MCP)** stdio server (`JSON-RPC 2.0`) that exposes the full MIQE 2.0 RT-qPCR engine of `qPCRtools Workbench` to AI agents (**Antigravity**, **Claude Desktop**, **Cursor**, **Codex CLI**, etc.).

## Build

From the monorepo root:

```bash
npm ci
npm run build:mcp
```

This builds `packages/qpcr-mcp/dist/server.js`, runnable directly with Node.js `>= 22`.

## Client Configuration (`mcp_config.json`)

```json
{
  "mcpServers": {
    "qpcrtools": {
      "command": "node",
      "args": ["/absolute/path/to/qPCRtools-workbench/packages/qpcr-mcp/dist/server.js"]
    }
  }
}
```

## Tools (8)

| Tool | Description |
| :--- | :--- |
| `qpcr_parse_plate` | Parse raw Cq CSV/TSV/matrix, Excel `.xlsx`, RDML v1.3 `.rdml`/`.xml`, or RDES `.tsv` into a `.qpcrproj` file |
| `qpcr_edit_wells` | Edit per-well/batch `gene`, `group`, `bioRep`, `techRep`, `sampleName`, `role`, `concentration`, `factor2`, `blockId`, `cq`, or auto-fill `BioRep × TechRep` & standard curve dilution series |
| `qpcr_analyze_kinetics` | Run raw fluorescence kinetics (`LinRegPCR`, `TD0`, `Cy0`, `FDM`, `SDM`, `hookreg`, `KOD`/`SOD`, melt `-dF/dT` deconvolution, `Ncopy`) |
| `qpcr_standard_curve` | Fit OLS/WLS standard curves, quadratic nonlinearity Extra-SS $F$, LoD/LoQ, and sync valid efficiencies |
| `qpcr_ref_stability` | Run efficiency-aware `geNorm`, `NormFinder`, `BestKeeper`, and Comparative $\Delta C_t$ ranking |
| `qpcr_quantify_expression` | Run 7 quantification methods, IRC, array normalization, MNAR MI, assumption checks, ANCOVA, 2-Way ANOVA, REML LMM & MIQE diagnostics |
| `qpcr_design_planner` | Compute low-copy Poisson LoD95 / `varPCR` diagnostic, two-group power, and Sample vs Gene Maximization plate plan |
| `qpcr_export_report` | Export `svg`, `html` (Apple HIG report), `xlsx`, `rdml`, `rdes`, `r_script`, `mcmc_r_script`, `analysis_record`, or `layout_csv` |

## Resources (3)

- `qpcr://presets` — Built-in 96/384-well demo project catalog
- `qpcr://methods` — Supported quantification, statistical, normalization, and multifactor methods
- `qpcr://schema/well` — Per-well metadata field schema
