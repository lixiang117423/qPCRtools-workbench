#!/opt/homebrew/bin/Rscript
# 独立 base-R 数值对账脚本：验证 qPCRtools Workbench v2.1.0 Phase 1 新增算法
# 依赖：仅使用 base R + stats + jsonlite（若无 jsonlite 则报错提示）

suppressWarnings(suppressMessages({
  if (!requireNamespace("jsonlite", quietly = TRUE)) {
    stop("Package 'jsonlite' is required for compare_v21_phase1.R")
  }
}))

args <- commandArgs(trailingOnly = FALSE)
file_arg <- grep("^--file=", args, value = TRUE)
script_dir <- if (length(file_arg) > 0) dirname(normalizePath(sub("^--file=", "", file_arg[1]))) else getwd()
json_path <- file.path(script_dir, "results", "phase1_ts_output.json")
if (!file.exists(json_path)) {
  stop(paste("Missing TS validation output:", json_path))
}

ts <- jsonlite::fromJSON(json_path, simplifyDataFrame = FALSE, simplifyMatrix = FALSE)

failures <- character(0)
checks <- 0L
max_rel_exact <- 0
max_abs_sw <- 0

check_close <- function(label, actual, expected, tol = 1e-10, is_sw = FALSE) {
  checks <<- checks + 1L
  if (!is.numeric(actual) || length(actual) != 1 || !is.numeric(expected) || length(expected) != 1 || !is.finite(actual) || !is.finite(expected)) {
    failures <<- c(failures, sprintf("FAIL [%s]: non-finite/non-numeric actual=%s expected=%s", label, as.character(actual), as.character(expected)))
    return(invisible(NULL))
  }
  diff_val <- abs(actual - expected)
  denom <- max(1, abs(expected))
  rel <- diff_val / denom
  if (is_sw) {
    if (diff_val > max_abs_sw) max_abs_sw <<- diff_val
  } else {
    if (rel > max_rel_exact) max_rel_exact <<- rel
  }
  if ((if (is_sw) diff_val > tol else rel > tol)) {
    failures <<- c(failures, sprintf("FAIL [%s]: TS=%.12g vs R=%.12g (diff=%.3e, tol=%.1e)", label, actual, expected, diff_val, tol))
  }
}

# 1. 效率感知 geNorm & Comparative ΔCt
cq_mat <- rbind(
  RefA = c(20.0, 21.0, 22.0, 23.0),
  RefB = c(21.0, 22.2, 23.4, 24.6),
  RefC = c(22.0, 23.0, 24.0, 25.0),
  VarD = c(19.0, 21.5, 24.0, 20.2)
)
effs <- c(RefA = 2.0, RefB = 1.78, RefC = 1.92, VarD = 1.95)
relQ <- matrix(NA_real_, nrow = 4, ncol = 4, dimnames = list(rownames(cq_mat), NULL))
for (g in rownames(cq_mat)) {
  relQ[g, ] <- effs[g]^(min(cq_mat[g, ]) - cq_mat[g, ])
}
pair_sd <- matrix(0, 4, 4, dimnames = list(rownames(cq_mat), rownames(cq_mat)))
for (i in seq_len(4)) {
  for (j in seq_len(4)) {
    if (i != j) pair_sd[i, j] <- stats::sd(log2(relQ[i, ] / relQ[j, ]))
  }
}
active <- rownames(cq_mat)
ge_final <- numeric(0)
while (length(active) > 2) {
  ms <- sapply(active, function(g) mean(pair_sd[g, setdiff(active, g)]))
  worst <- names(which.max(ms))
  ge_final[worst] <- ms[worst]
  active <- setdiff(active, worst)
}
ge_final[active[1]] <- pair_sd[active[1], active[2]]
ge_final[active[2]] <- pair_sd[active[1], active[2]]

wCq_mat <- cq_mat * log2(effs)
dct_ref <- sapply(rownames(cq_mat), function(g) {
  others <- setdiff(rownames(cq_mat), g)
  mean(sapply(others, function(o) stats::sd(wCq_mat[g, ] - wCq_mat[o, ])))
})
for (entry in ts$refStability$genes) {
  check_close(paste0("geNormM_", entry$gene), entry$geNormM, ge_final[[entry$gene]], 1e-10)
  check_close(paste0("deltaCtSD_", entry$gene), entry$deltaCtMeanSd, dct_ref[[entry$gene]], 1e-10)
}

# 2. WLS 标准曲线 + 二次非线性检验
sc_c <- rep(c(1, 10, 100, 1000, 10000), each = 3)
sc_y <- c(34.4, 34.0, 33.6, 30.72, 30.68, 30.64, 27.38, 27.36, 27.34, 24.06, 24.04, 24.02, 20.92, 20.88, 20.84)
sc_x <- log10(sc_c)
lvl_vars <- tapply(sc_y, sc_c, stats::var)
sc_w <- as.numeric(1 / lvl_vars[as.character(sc_c)])
fit_lin <- stats::lm(sc_y ~ sc_x, weights = sc_w)
fit_quad <- stats::lm(sc_y ~ sc_x + I(sc_x^2), weights = sc_w)
sm_lin <- summary(fit_lin)
an_quad <- stats::anova(fit_lin, fit_quad)
r_slope <- unname(stats::coef(fit_lin)[2])
r_intercept <- unname(stats::coef(fit_lin)[1])
r_eff <- 10^(-1 / r_slope) - 1
check_close("WLS_slope", ts$wlsCurve$slope, r_slope, 1e-10)
check_close("WLS_intercept", ts$wlsCurve$intercept, r_intercept, 1e-10)
check_close("WLS_R2", ts$wlsCurve$rSquared, sm_lin$r.squared, 1e-10)
check_close("WLS_pValue", ts$wlsCurve$pValue, sm_lin$coefficients[2, 4], 1e-10)
check_close("WLS_efficiency", ts$wlsCurve$efficiency, r_eff, 1e-10)
check_close("WLS_quadraticP", ts$wlsCurve$quadraticPValue, an_quad$`Pr(>F)`[2], 1e-9)

# 3. Common Base wΔCq, qBase CNRQ & 非对称 CI
df_e <- data.frame(
  group = c(rep("Ctrl", 4), rep("Trt", 4)),
  bioRep = rep(as.character(1:4), 2),
  Actin = c(20.1, 20.4, 19.8, 20.2, 20.0, 20.5, 19.9, 20.3),
  GOI = c(25.2, 25.5, 24.8, 25.1, 23.1, 23.6, 22.8, 23.2)
)
wDct <- log10(1.88) * df_e$GOI - log10(1.96) * df_e$Actin
wDdct <- wDct - mean(wDct[df_e$group == "Ctrl"])
expr_wdct <- 10^(-wDdct)
rq_goi <- 1.88^(mean(df_e$GOI) - df_e$GOI)
rq_ref <- 1.96^(mean(df_e$Actin) - df_e$Actin)
nrq <- rq_goi / rq_ref
cnrq <- nrq / exp(mean(log(nrq[df_e$group == "Ctrl"])))

for (i in seq_len(nrow(df_e))) {
  check_close(paste0("wDct_expr_", i), ts$wdct[[i]]$expression, expr_wdct[i], 1e-10)
  check_close(paste0("CNRQ_expr_", i), ts$cnrq[[i]]$expression, cnrq[i], 1e-10)
}
log2_trt <- log2(expr_wdct[df_e$group == "Trt"])
m_l2 <- mean(log2_trt)
se_l2 <- stats::sd(log2_trt) / sqrt(length(log2_trt))
t_crit <- stats::qt(0.975, df = length(log2_trt) - 1)
check_close("asymCI_lo", ts$asymCiTrt[[1]], 2^(m_l2 - t_crit * se_l2), 1e-10)
check_close("asymCI_hi", ts$asymCiTrt[[2]], 2^(m_l2 + t_crit * se_l2), 1e-10)

# 4. 分位数归一化 & 全局均值归一化
mat_n <- cbind(
  c(20.2, 24.5, 29.1, 22.0),
  c(21.8, 25.9, 31.0, 23.4),
  c(19.5, 23.8, 28.0, 21.1)
)
# Quantile normalization
sorted_m <- apply(mat_n, 2, sort)
rank_means <- rowMeans(sorted_m)
q_ref <- apply(mat_n, 2, function(col) rank_means[rank(col, ties.method = "average")])
# Global mean normalization
col_means <- colMeans(mat_n)
g_ref <- sweep(mat_n, 2, col_means - mean(col_means), "-")

gene_names <- c("G1", "G2", "G3", "G4")
for (item in ts$quantNorm) {
  gi <- match(item$gene, gene_names)
  si <- as.integer(item$bioRep)
  check_close(paste0("QuantNorm_", item$gene, "_", si), item$meanCq, q_ref[gi, si], 1e-10)
}
for (item in ts$globalNorm) {
  gi <- match(item$gene, gene_names)
  si <- as.integer(item$bioRep)
  check_close(paste0("GlobalNorm_", item$gene, "_", si), item$meanCq, g_ref[gi, si], 1e-10)
}

# 5. Shapiro-Wilk 对账 (tolerance 1e-3 per Royston AS R94)
for (nm in names(ts$shapiroWilk)) {
  entry <- ts$shapiroWilk[[nm]]
  vals <- as.numeric(unlist(entry$values))
  r_sw <- stats::shapiro.test(vals)
  check_close(paste0("SW_W_", nm), entry$w, unname(r_sw$statistic), 1e-4, is_sw = TRUE)
  check_close(paste0("SW_P_", nm), entry$pValue, r_sw$p.value, 1e-3, is_sw = TRUE)
}

# 6. Brown-Forsythe Levene 对账
lev_groups_num <- lapply(ts$levene$groups, function(v) as.numeric(unlist(v)))
lev_g <- factor(rep(seq_along(lev_groups_num), times = sapply(lev_groups_num, length)))
lev_z <- unlist(lapply(lev_groups_num, function(v) abs(v - stats::median(v))))
lev_an <- stats::anova(stats::lm(lev_z ~ lev_g))
check_close("Levene_F", ts$levene$fStatistic, lev_an[["F value"]][1], 1e-10)
check_close("Levene_P", ts$levene$pValue, lev_an[["Pr(>F)"]][1], 1e-10)

# 7. ANCOVA 对账
df_a <- data.frame(
  group = factor(sapply(ts$ancova$rows, `[[`, "group"), levels = c("Ctrl", "Trt1", "Trt2")),
  targetCq = sapply(ts$ancova$rows, `[[`, "targetCq"),
  refCq = sapply(ts$ancova$rows, `[[`, "refCq")
)
fit_a <- stats::lm(targetCq ~ group + refCq, data = df_a)
sm_a <- summary(fit_a)
dr_a <- stats::drop1(fit_a, test = "F")
check_close("ANCOVA_groupF", ts$ancova$overallGroupF, dr_a["group", "F value"], 1e-10)
check_close("ANCOVA_groupP", ts$ancova$overallGroupP, dr_a["group", "Pr(>F)"], 1e-10)
check_close("ANCOVA_covSlope", ts$ancova$covariateSlope, sm_a$coefficients["refCq", "Estimate"], 1e-10)
check_close("ANCOVA_covSE", ts$ancova$covariateSe, sm_a$coefficients["refCq", "Std. Error"], 1e-10)
check_close("ANCOVA_covP", ts$ancova$covariateP, sm_a$coefficients["refCq", "Pr(>|t|)"], 1e-10)
check_close("ANCOVA_R2", ts$ancova$rSquared, sm_a$r.squared, 1e-10)

raw_ps <- sm_a$coefficients[c("groupTrt1", "groupTrt2"), "Pr(>|t|)"]
adj_ps <- stats::p.adjust(raw_ps, method = "holm")
for (idx in seq_along(ts$ancova$pairwise)) {
  pw <- ts$ancova$pairwise[[idx]]
  row_nm <- paste0("group", pw$group2)
  check_close(paste0("ANCOVA_t_", pw$group2), pw$statistic, sm_a$coefficients[row_nm, "t value"], 1e-10)
  check_close(paste0("ANCOVA_rawP_", pw$group2), pw$rawPValue, sm_a$coefficients[row_nm, "Pr(>|t|)"], 1e-10)
  check_close(paste0("ANCOVA_adjP_", pw$group2), pw$adjustedPValue, unname(adj_ps[idx]), 1e-10)
}
r_resids <- unname(stats::residuals(fit_a))
for (i in seq_along(r_resids)) {
  check_close(paste0("ANCOVA_resid_", i), ts$ancova$residuals[[i]], r_resids[i], 1e-10)
}

if (length(failures) > 0) {
  cat(paste(failures, collapse = "\n"), "\n")
  quit(status = 1)
}

cat(sprintf(
  "PHASE1-R-VALIDATION PASS (%d/%d checks; max exact rel diff = %.3e; max SW abs diff = %.3e)\n",
  checks, checks, max_rel_exact, max_abs_sw
))
