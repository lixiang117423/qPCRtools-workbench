#!/usr/bin/env Rscript
# Independent Base-R Verification for qPCRtools Workbench v2.3.0 (Phase 3)
# Verifies:
#   1. Poisson low-copy detection probability, LoD95, Cq SD, and varPCR lambda_hat
#   2. Two-sample two-sided t-test power & required nPerGroup vs stats::power.t.test()
#   3. End-to-end calculateExpression() 2-Way ANOVA vs stats::anova(lm())
#   4. End-to-end calculateExpression() REML LMM vs independent base-R REML profile likelihood
#   5. Syntactic validity of generated MCMC.qpcr R script via base::parse()

if (!requireNamespace("jsonlite", quietly = TRUE)) {
  stop("Package 'jsonlite' is required for reading validation JSON.")
}

json_path <- "code/validation/results/v23_phase3_validation.json"
script_path <- "code/validation/results/mcmc_qpcr_syntax_check.R"
if (!file.exists(json_path)) stop("Missing ", json_path)
if (!file.exists(script_path)) stop("Missing ", script_path)

dat <- jsonlite::fromJSON(json_path, simplifyVector = FALSE)

n_pass <- 0L
n_fail <- 0L
max_exact_diff <- 0
max_approx_diff <- 0

check_close <- function(label, got, expected, tol = 1e-10, approx = FALSE) {
  d <- abs(as.numeric(got) - as.numeric(expected))
  if (approx) {
    max_approx_diff <<- max(max_approx_diff, d)
  } else {
    max_exact_diff <<- max(max_exact_diff, d)
  }
  if (!is.finite(d) || d > tol) {
    cat(sprintf("[FAIL] %s: got=%.12g expected=%.12g diff=%.3e (tol=%.1e)\n", label, got, expected, d, tol))
    n_fail <<- n_fail + 1L
  } else {
    n_pass <<- n_pass + 1L
  }
}

# 1. Poisson & varPCR
for (i in seq_along(dat$poissonCases)) {
  pc <- dat$poissonCases[[i]]
  lam <- pc$input$meanCopies
  eff <- pc$input$efficiency
  nt <- pc$input$nTechReps
  obs_sd <- pc$input$observedCqSd
  fl_sd <- pc$input$assayFloorCqSd
  lnA <- log(1 + eff)

  check_close(paste0("poisson[", i, "].pZero"), pc$output$pZeroSingleWell, exp(-lam), 1e-12)
  check_close(paste0("poisson[", i, "].pDetect"), pc$output$pDetectSingleWell, 1 - exp(-lam), 1e-12)
  check_close(paste0("poisson[", i, "].pDetectMulti"), pc$output$pDetectAnyRep, 1 - exp(-nt * lam), 1e-12)
  check_close(paste0("poisson[", i, "].cvSingle"), pc$output$poissonCvSingle, 1 / sqrt(lam), 1e-12)
  check_close(paste0("poisson[", i, "].cqSd"), pc$output$poissonCqSd, 1 / (lnA * sqrt(lam)), 1e-12)
  check_close(paste0("poisson[", i, "].lod95"), pc$output$lod95SingleWell, -log(0.05), 1e-12)

  excess <- max(0, obs_sd^2 - fl_sd^2)
  lam_hat <- 1 / (lnA^2 * excess)
  check_close(paste0("poisson[", i, "].varPcrLambda"), pc$output$varPcrEstimatedCopies, lam_hat, 1e-10)
}

# 2. Power calculator vs stats::power.t.test()
for (i in seq_along(dat$powerCases)) {
  pw <- dat$powerCases[[i]]
  delta <- pw$input$targetLog2Fc
  sd_v <- pw$input$bioSdLog2
  alpha <- pw$input$alpha
  target <- pw$input$targetPower

  r_n <- stats::power.t.test(delta = delta, sd = sd_v, sig.level = alpha, power = target, type = "two.sample", alternative = "two.sided", strict = TRUE)$n
  exp_n <- as.integer(ceiling(r_n))
  check_close(paste0("power[", i, "].nPerGroup"), pw$output$nPerGroup, exp_n, 0)

  r_p_at_n <- stats::power.t.test(n = exp_n, delta = delta, sd = sd_v, sig.level = alpha, type = "two.sample", alternative = "two.sided", strict = TRUE)$power
  check_close(paste0("power[", i, "].achievedPower"), pw$output$achievedPower, r_p_at_n, 1e-5, approx = TRUE)

  r_p6 <- stats::power.t.test(n = 6, delta = delta, sd = sd_v, sig.level = alpha, type = "two.sample", alternative = "two.sided", strict = TRUE)$power
  check_close(paste0("power[", i, "].powerAtN6"), pw$powerAtN6, r_p6, 1e-5, approx = TRUE)
}

# 3. 2-Way ANOVA (balanced 2x2 factorial -> stats::anova(lm()) equals Type-II SS)
bio_df <- do.call(rbind, lapply(dat$factorialBioReps, function(x) {
  data.frame(
    gene = x$gene,
    group = x$group,
    factor2 = x$factor2,
    blockId = x$blockId,
    val = as.numeric(x$statVal),
    stringsAsFactors = FALSE
  )
}))

for (gene in names(dat$twoWayAnova)) {
  sub <- bio_df[bio_df$gene == gene, ]
  fit <- stats::lm(val ~ factor(group) * factor(factor2), data = sub)
  an <- stats::anova(fit)
  got <- dat$twoWayAnova[[gene]]

  check_close(paste0("2way[", gene, "].F1"), got$fFactor1, an$`F value`[1], 1e-10)
  check_close(paste0("2way[", gene, "].P1"), got$pFactor1, an$`Pr(>F)`[1], 1e-10)
  check_close(paste0("2way[", gene, "].F2"), got$fFactor2, an$`F value`[2], 1e-10)
  check_close(paste0("2way[", gene, "].P2"), got$pFactor2, an$`Pr(>F)`[2], 1e-10)
  check_close(paste0("2way[", gene, "].Fint"), got$fInteraction, an$`F value`[3], 1e-10)
  check_close(paste0("2way[", gene, "].Pint"), got$pInteraction, an$`Pr(>F)`[3], 1e-10)
  check_close(paste0("2way[", gene, "].R2"), got$rSquared, summary(fit)$r.squared, 1e-10)
}

# 4. Independent base-R REML LMM verification for factorial_lmm_2x2
reml_lmm_base_r <- function(y, grp, blk, ctrl = "WT") {
  grp_f <- stats::relevel(factor(grp), ref = ctrl)
  X <- stats::model.matrix(~ grp_f)
  n <- length(y)
  p <- ncol(X)
  Z <- stats::model.matrix(~ factor(blk) - 1)
  ZZt <- Z %*% t(Z)
  I_n <- diag(n)

  neg_reml <- function(log_lambda) {
    lam <- exp(log_lambda)
    V <- I_n + lam * ZZt
    cholV <- chol(V)
    logdetV <- 2 * sum(log(diag(cholV)))
    Vinv <- chol2inv(cholV)
    XtVinvX <- t(X) %*% Vinv %*% X
    cholXt <- chol(XtVinvX)
    logdetXt <- 2 * sum(log(diag(cholXt)))
    beta <- solve(XtVinvX, t(X) %*% Vinv %*% y)
    r <- y - X %*% beta
    rss <- as.numeric(t(r) %*% Vinv %*% r)
    sigma2 <- rss / (n - p)
    0.5 * (logdetV + logdetXt + (n - p) * log(2 * pi * sigma2) + (n - p))
  }

  opt <- stats::optimize(neg_reml, interval = c(-20, 20))
  lam_hat <- if (neg_reml(-30) < opt$objective) 0 else exp(opt$minimum)
  V <- I_n + lam_hat * ZZt
  Vinv <- solve(V)
  XtVinvX <- t(X) %*% Vinv %*% X
  beta <- as.numeric(solve(XtVinvX, t(X) %*% Vinv %*% y))
  r <- y - X %*% beta
  sigma_e2 <- as.numeric(t(r) %*% Vinv %*% r) / (n - p)
  sigma_b2 <- lam_hat * sigma_e2
  cov_b <- sigma_e2 * solve(XtVinvX)
  list(
    beta_treated = beta[2],
    se_treated = sqrt(cov_b[2, 2]),
    sigma_b2 = sigma_b2,
    sigma_e2 = sigma_e2,
    icc = sigma_b2 / (sigma_b2 + sigma_e2)
  )
}

for (gene in names(dat$lmmResults)) {
  sub <- bio_df[bio_df$gene == gene, ]
  ref <- reml_lmm_base_r(sub$val, sub$group, sub$blockId, ctrl = "WT")
  got <- dat$lmmResults[[gene]]
  fe <- got$fixedEffects[[1]]

  check_close(paste0("lmm[", gene, "].beta"), fe$estimate, ref$beta_treated, 1e-5, approx = TRUE)
  check_close(paste0("lmm[", gene, "].se"), fe$se, ref$se_treated, 1e-5, approx = TRUE)
  check_close(paste0("lmm[", gene, "].icc"), got$icc, ref$icc, 1e-4, approx = TRUE)
}

# 5. Syntax validation of generated MCMC.qpcr R script
parsed_ok <- tryCatch({
  exprs <- base::parse(file = script_path)
  length(exprs) > 0
}, error = function(e) {
  cat(sprintf("[FAIL] MCMC.qpcr script parse error: %s\n", conditionMessage(e)))
  FALSE
})
if (parsed_ok) {
  n_pass <- n_pass + 1L
} else {
  n_fail <- n_fail + 1L
}

cat(sprintf(
  "Phase 3 Base-R Validation Summary: %d/%d PASS, %d FAIL (max exact diff = %.3e, max approx diff = %.3e)\n",
  n_pass, n_pass + n_fail, n_fail, max_exact_diff, max_approx_diff
))
if (n_fail > 0L) quit(status = 1L)
