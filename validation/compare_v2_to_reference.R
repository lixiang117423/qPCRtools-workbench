#!/usr/bin/env Rscript
# Independent base-R comparison for qPCRtools v2.0.0 (@qpcrtools/core TypeScript engine).
# Run from repo root:
#   /opt/homebrew/bin/Rscript code/validation/compare_v2_to_reference.R

options(stringsAsFactors = FALSE)

results_dir <- file.path("validation", "results")
tolerance_scale <- 1e-10

read_res <- function(name) {
  read.csv(file.path(results_dir, name), check.names = FALSE)
}

compare_numeric <- function(reference, observed, key, columns, label) {
  merged <- merge(
    reference[, c(key, columns), drop = FALSE],
    observed[, c(key, columns), drop = FALSE],
    by = key,
    suffixes = c("_ref", "_ts"),
    all = FALSE,
    sort = FALSE
  )
  if (nrow(merged) == 0) stop(label, ": no matched rows")

  rows <- list()
  for (col in columns) {
    ref <- merged[[paste0(col, "_ref")]]
    ts <- merged[[paste0(col, "_ts")]]
    valid <- !is.na(ref) & !is.na(ts)
    diff_val <- abs(ref[valid] - ts[valid])
    scale <- pmax(1, abs(ref[valid]))
    rel <- diff_val / scale
    worst <- if (length(rel) == 0) 0 else max(rel)
    rows[[col]] <- data.frame(
      comparison = label,
      quantity = col,
      matched_rows = sum(valid),
      max_abs_difference = if (length(diff_val) == 0) NA_real_ else max(diff_val),
      max_scaled_difference = worst,
      tolerance = tolerance_scale,
      pass = worst <= tolerance_scale,
      stringsAsFactors = FALSE
    )
  }
  do.call(rbind, rows)
}

checks <- list()

# 1. Delta-Delta-Ct (Holm)
checks[[1]] <- compare_numeric(
  read_res("reference_ddct_holm.csv"),
  read_res("ts_deltadeltaCt_holm_v2.csv"),
  key = c("Gene", "Group"),
  columns = c("Mean", "SD", "RawPValue", "AdjustedPValue"),
  label = "Delta-Delta-Ct (Holm)"
)

# 2. Delta-Delta-Ct (Raw P)
checks[[2]] <- compare_numeric(
  read_res("reference_ddct_holm.csv"),
  read_res("ts_deltadeltaCt_raw_v2.csv"),
  key = c("Gene", "Group"),
  columns = c("RawPValue"),
  label = "Delta-Delta-Ct (Raw)"
)

# 3. Delta-Delta-Ct (Delta-Ct / log2 scale)
ref_scale <- read_res("reference_ddct_dct_scale.csv")
ts_scale <- read_res("ts_deltadeltaCt_dct_scale_v2.csv")
names(ref_scale)[names(ref_scale) == "HolmPValue"] <- "AdjustedPValue"
if (!"Gene" %in% names(ref_scale)) ref_scale$Gene <- "fos-glo-myc"
checks[[3]] <- compare_numeric(
  ref_scale,
  ts_scale,
  key = c("Gene", "Group"),
  columns = c("RawPValue", "AdjustedPValue"),
  label = "Delta-Delta-Ct (dCt scale)"
)

# 4. RqPCR (Holm)
checks[[4]] <- compare_numeric(
  read_res("reference_rqpcr_holm.csv"),
  read_res("ts_rqpcr_holm_v2.csv"),
  key = c("Gene", "Group"),
  columns = c("Mean", "SD", "SE", "RawPValue", "AdjustedPValue"),
  label = "RqPCR (Holm)"
)

# 5. Standard Curve
sc_ts <- read_res("ts_standardcurve_v2.csv")
names(sc_ts)[names(sc_ts) == "R2"] <- "RSquared"
checks[[5]] <- compare_numeric(
  read_res("reference_standardcurve.csv"),
  sc_ts,
  key = "Gene",
  columns = c("Slope", "Intercept", "RSquared", "Efficiency"),
  label = "Standard Curve"
)

# 6. ANOVA overall P value check
ref_anova <- read_res("reference_ddct_anova.csv")
ts_anova <- unique(read_res("ts_deltadeltaCt_anova_v2.csv")[, c("Gene", "PValue")])
names(ts_anova)[names(ts_anova) == "PValue"] <- "ANOVAP"
checks[[6]] <- compare_numeric(
  ref_anova,
  ts_anova,
  key = "Gene",
  columns = c("ANOVAP"),
  label = "Delta-Delta-Ct (ANOVA)"
)

report <- do.call(rbind, checks)
write.csv(report, file.path(results_dir, "reference_comparison_v2.csv"), row.names = FALSE)
print(report, row.names = FALSE)
cat(sprintf("\nTotal matched numeric pairs: %d\n", sum(report$matched_rows)))
cat(sprintf("Overall max scaled difference: %.3e\n", max(report$max_scaled_difference)))

if (!all(report$pass)) {
  stop("V2-REFERENCE-COMPARE FAIL")
}
cat("V2-REFERENCE-COMPARE PASS\n")
