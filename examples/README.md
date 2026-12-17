# qPCRtools Workbench v2.0 — Demo Datasets (96-Well & 384-Well)

All files below can be dragged directly into **Import** in qPCRtools Workbench v2.0.

## 96-Well Plate Demos (`examples/96_well/`)

| File | Format / Instrument | Description |
| --- | --- | --- |
| `01_rice_defense_expression_96well.csv` | Generic Long Table (96-well) | 62 wells: 2 references (*OsUBQ*, *OsActin*) + 3 targets (*OsWRKY45*, *OsPR1a*, *OsNAC4*) + 2 NTC wells |
| `02_rice_defense_stdcurve_96well.csv` | Generic Long Table (96-well) | 40 wells: 4 genes × 5 four-fold dilutions (16–4096), including intentional low-R² QC case (`Gene1_LowR2`) |
| `03_biorad_cfx96_timecourse.csv` | **Bio-Rad CFX96** raw export | 36 wells: 0h / 24h / 48h time-course (*Beta Actin* + *fos-glo-myc*) matching base-R reference validation |
| `04_96well_cq_matrix_8x12.csv` | **8×12 Plate Matrix** | Raw Cq matrix suitable for direct paste/upload testing |

## 384-Well Plate Demos (`examples/384_well/`)

| File | Format / Instrument | Description |
| --- | --- | --- |
| `01_quantstudio384_pathway_expression.tsv` | **ABI QuantStudio 384** raw TSV | 324 wells across rows A–P: 2 references (*Actin*, *GAPDH*) + 10 targets × 4 treatments + NTC/-RT/low-copy controls + outlier at `C06` |
| `02_quantstudio384_pathway_stdcurve.tsv` | **ABI QuantStudio 384** raw TSV | 120 wells: 12 genes × 5 four-fold dilutions (16–4096), with `VEGFA` (~84% efficiency) triggering MIQE efficiency warning |
| `03_quadrant_4x96_full_384well.csv` | Full **384/384** Interleaved 4×96 | Four 96-well sub-plates interleaved into Q1 (`0h`), Q2 (`6h`), Q3 (`12h`), Q4 (`24h`); 8 genes × 4 BioRep × 3 TechRep |
| `04_384well_cq_matrix_16x24.csv` | **16×24 Plate Matrix** | Full 16×24 Cq matrix suitable for direct paste/upload testing |
