#!/opt/homebrew/bin/Rscript
# 独立 base-R 数值对账脚本：验证 qPCRtools Workbench v2.2.0 Phase 2 新增算法
# 仅使用 base R + stats + jsonlite

suppressWarnings(suppressMessages({
  if (!requireNamespace("jsonlite", quietly = TRUE)) {
    stop("Package 'jsonlite' is required for compare_v22_phase2.R")
  }
}))

args <- commandArgs(trailingOnly = FALSE)
file_arg <- grep("^--file=", args, value = TRUE)
script_dir <- if (length(file_arg) > 0) dirname(normalizePath(sub("^--file=", "", file_arg[1]))) else getwd()
json_path <- file.path(script_dir, "results", "phase2_ts_output.json")
if (!file.exists(json_path)) {
  stop(paste("Missing TS Phase 2 validation output:", json_path))
}

ts <- jsonlite::fromJSON(json_path, simplifyDataFrame = FALSE, simplifyMatrix = FALSE)

failures <- character(0)
checks <- 0L
max_rel <- 0

check_close <- function(label, actual, expected, tol = 1e-10) {
  checks <<- checks + 1L
  if (!is.numeric(actual) || length(actual) != 1 || !is.numeric(expected) || length(expected) != 1 || !is.finite(actual) || !is.finite(expected)) {
    failures <<- c(failures, sprintf("FAIL [%s]: non-finite actual=%s expected=%s", label, as.character(actual), as.character(expected)))
    return(invisible(NULL))
  }
  diff_val <- abs(actual - expected)
  rel <- diff_val / max(1, abs(expected))
  if (rel > max_rel) max_rel <<- rel
  if (rel > tol) {
    failures <<- c(failures, sprintf("FAIL [%s]: TS=%.12g vs R=%.12g (rel=%.3e, tol=%.1e)", label, actual, expected, rel, tol))
  }
}

# 1. 5 点三次 Savitzky-Golay 导数与 TD0
cyc <- as.numeric(unlist(ts$cycles))
flu <- as.numeric(unlist(ts$flu))
n <- length(cyc)
d1 <- numeric(n); d2 <- numeric(n); d3 <- numeric(n)
for (i in 3:(n - 2)) {
  d1[i] <- (flu[i - 2] - 8 * flu[i - 1] + 8 * flu[i + 1] - flu[i + 2]) / 12
  d2[i] <- (-flu[i - 2] + 16 * flu[i - 1] - 30 * flu[i] + 16 * flu[i + 1] - flu[i + 2]) / 12
  d3[i] <- (-flu[i - 2] + 2 * flu[i - 1] - 2 * flu[i + 1] + flu[i + 2]) / 2
}
check_close("SG_d1_24", ts$deriv$d1_24, d1[24], 1e-10)
check_close("SG_d2_22", ts$deriv$d2_22, d2[22], 1e-10)
check_close("SG_d3_22", ts$deriv$d3_22, d3[22], 1e-10)

fdm_idx <- which.max(d1[3:(n - 2)]) + 2L
sdm_idx <- which.max(d2[3:fdm_idx]) + 2L
td0_r <- NA_real_
for (i in max(3L, sdm_idx - 2L):min(n - 3L, max(sdm_idx + 2L, fdm_idx))) {
  if (d3[i] >= 0 && d3[i + 1] < 0) {
    td0_r <- cyc[i] + (d3[i] / (d3[i] - d3[i + 1])) * (cyc[i + 1] - cyc[i])
    break
  }
}
check_close("TD0", ts$deriv$td0, td0_r, 1e-10)

# 2. Cy0 闭式解析
rp <- ts$richardsSample
cy0_r <- (rp$cMid - log(rp$asym) / rp$slope) - (rp$asym + 1) / rp$slope
check_close("Cy0_exact", ts$cy0, cy0_r, 1e-12)

# 3. hookreg 尾端单侧 t 检验
fh <- as.numeric(unlist(ts$fluHook))
max_idx <- which.max(fh)
start_fdm <- which(cyc >= ts$deriv$fdm + 4)[1]
tail_start <- max(max_idx, start_fdm)
fit_hk <- stats::lm(fh[tail_start:n] ~ cyc[tail_start:n])
sm_hk <- summary(fit_hk)
hk_slope <- unname(sm_hk$coefficients[2, 1])
hk_t <- unname(sm_hk$coefficients[2, 3])
hk_p_one <- stats::pt(hk_t, df = fit_hk$df.residual, lower.tail = TRUE)
check_close("Hook_slope", ts$hook$slope, hk_slope, 1e-10)
check_close("Hook_pOneSided", ts$hook$pValue, hk_p_one, 1e-10)

# 4. 熔解峰剥离与限制性组分 Ncopy
check_close("MeltDec_F0", ts$meltDec$correctedF0, 2.4e-5 * 0.72, 1e-12)
check_close("MeltDec_Cq", ts$meltDec$correctedCq, 24.35 - log(0.72) / log(1.92), 1e-12)
ncopy_r <- 2.4e-5 * (2e-7 * 20e-6 * 6.02214076e23 / 3800)
check_close("Ncopy_primer", ts$ncopy, ncopy_r, 1e-12)

# 5. 双因素 2-way ANOVA（均衡设计，Type-II 与 stats::anova 一致）
df2 <- data.frame(
  f1 = factor(sapply(ts$rows2w, `[[`, "factor1")),
  f2 = factor(sapply(ts$rows2w, `[[`, "factor2")),
  val = sapply(ts$rows2w, `[[`, "value")
)
an2 <- stats::anova(stats::lm(val ~ f1 * f2, data = df2))
check_close("TwoWay_F1", ts$tw$fFactor1, an2["f1", "F value"], 1e-10)
check_close("TwoWay_P1", ts$tw$pFactor1, an2["f1", "Pr(>F)"], 1e-10)
check_close("TwoWay_F2", ts$tw$fFactor2, an2["f2", "F value"], 1e-10)
check_close("TwoWay_P2", ts$tw$pFactor2, an2["f2", "Pr(>F)"], 1e-10)
check_close("TwoWay_Fint", ts$tw$fInteraction, an2["f1:f2", "F value"], 1e-10)
check_close("TwoWay_Pint", ts$tw$pInteraction, an2["f1:f2", "Pr(>F)"], 1e-10)

# 6. 随机截距 REML LMM（独立 base-R 全矩阵 REML 似然最大化）
df_lmm <- data.frame(
  group = factor(sapply(ts$lmmRows, `[[`, "group"), levels = c("Ctrl", "Trt1", "Trt2")),
  block = factor(sapply(ts$lmmRows, `[[`, "block")),
  y = sapply(ts$lmmRows, `[[`, "value")
)
X <- stats::model.matrix(~ group, data = df_lmm)
Z <- stats::model.matrix(~ 0 + block, data = df_lmm)
ZZt <- Z %*% t(Z)
y <- df_lmm$y
N_obs <- length(y)
p_fix <- ncol(X)

reml_neg2ll <- function(lam) {
  V <- diag(N_obs) + lam * ZZt
  Vinv <- solve(V)
  XtViX <- t(X) %*% Vinv %*% X
  beta <- solve(XtViX, t(X) %*% Vinv %*% y)
  r <- y - X %*% beta
  rss <- as.numeric(t(r) %*% Vinv %*% r)
  s2e <- rss / (N_obs - p_fix)
  as.numeric(determinant(V, logarithm = TRUE)$modulus +
    determinant(XtViX, logarithm = TRUE)$modulus +
    (N_obs - p_fix) * (1 + log(2 * pi * s2e)))
}

opt <- stats::optimize(reml_neg2ll, interval = c(0, 500), tol = 1e-12)
lam_r <- opt$minimum
V_r <- diag(N_obs) + lam_r * ZZt
Vinv_r <- solve(V_r)
XtViX_r <- t(X) %*% Vinv_r %*% X
cov_unscaled <- solve(XtViX_r)
beta_r <- as.numeric(cov_unscaled %*% (t(X) %*% Vinv_r %*% y))
r_r <- y - X %*% beta_r
s2e_r <- as.numeric(t(r_r) %*% Vinv_r %*% r_r) / (N_obs - p_fix)
s2u_r <- lam_r * s2e_r
icc_r <- s2u_r / (s2u_r + s2e_r)
se_r <- sqrt(diag(cov_unscaled) * s2e_r)
t_r <- beta_r / se_r
p_r <- 2 * stats::pt(abs(t_r), df = N_obs - p_fix, lower.tail = FALSE)

check_close("LMM_sigmaBlockSq", ts$lmm$sigmaBlockSq, s2u_r, 1e-6)
check_close("LMM_sigmaResidSq", ts$lmm$sigmaResidSq, s2e_r, 1e-6)
check_close("LMM_ICC", ts$lmm$icc, icc_r, 1e-6)
for (idx in seq_along(ts$lmm$fixedEffects)) {
  fe <- ts$lmm$fixedEffects[[idx]]
  check_close(paste0("LMM_est_", fe$group), fe$estimate, beta_r[idx + 1], 1e-7)
  check_close(paste0("LMM_se_", fe$group), fe$se, se_r[idx + 1], 1e-6)
  check_close(paste0("LMM_t_", fe$group), fe$tStatistic, t_r[idx + 1], 1e-6)
  check_close(paste0("LMM_p_", fe$group), fe$pValue, p_r[idx + 1], 1e-6)
}

if (length(failures) > 0) {
  cat(paste(failures, collapse = "\n"), "\n")
  quit(status = 1)
}

cat(sprintf("PHASE2-R-VALIDATION PASS (%d/%d checks; max rel diff = %.3e)\n", checks, checks, max_rel))
