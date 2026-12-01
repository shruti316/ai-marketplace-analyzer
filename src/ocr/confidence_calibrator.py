"""
Field-Level OCR Confidence Calibration Feasibility Module (Milestone 4.4 — Workstream A).

Implements leak-free out-of-fold GroupKFold calibration comparing:
1. Uncalibrated raw CTC field confidence
2. Platt Scaling (L2-regularized logistic regression on logit/field features)
3. Isotonic Regression (Pool Adjacent Violators Algorithm / PAVA)

Computes Brier Score, 10-bin Expected Calibration Error (ECE), reliability diagram bins,
stratified metrics (MRP, batch_number, dates, Hindi/Mixed, English), and 95% bootstrap CIs.
Enforces strict acceptance gating before `confidence_calibrated` may ever become True.
"""

from dataclasses import asdict, dataclass
import math
from typing import Any, Dict, List, Optional, Sequence, Tuple

import numpy as np


MIN_CALIBRATION_FIELDS_FOR_PROMOTION = 200
MAX_ECE_FOR_PROMOTION = 0.10


def _clip_prob(p: np.ndarray, eps: float = 1e-4) -> np.ndarray:
    return np.clip(np.asarray(p, dtype=float), eps, 1.0 - eps)


def _logit(p: np.ndarray) -> np.ndarray:
    pc = _clip_prob(p)
    return np.log(pc / (1.0 - pc))


def brier_score(y_true: Sequence[int], y_prob: Sequence[float]) -> float:
    yt = np.asarray(y_true, dtype=float)
    yp = np.clip(np.asarray(y_prob, dtype=float), 0.0, 1.0)
    if yt.size == 0:
        return 0.0
    return float(np.mean((yp - yt) ** 2))


def expected_calibration_error(
    y_true: Sequence[int],
    y_prob: Sequence[float],
    n_bins: int = 10,
) -> Tuple[float, List[Dict[str, Any]]]:
    """Computes M-bin ECE plus reliability diagram bin statistics."""
    yt = np.asarray(y_true, dtype=float)
    yp = np.clip(np.asarray(y_prob, dtype=float), 0.0, 1.0)
    n = yt.size
    bins_out: List[Dict[str, Any]] = []
    if n == 0:
        return 0.0, bins_out

    edges = np.linspace(0.0, 1.0, n_bins + 1)
    ece = 0.0
    for i in range(n_bins):
        lo, hi = edges[i], edges[i + 1]
        if i == n_bins - 1:
            mask = (yp >= lo) & (yp <= hi)
        else:
            mask = (yp >= lo) & (yp < hi)
        cnt = int(np.sum(mask))
        if cnt == 0:
            bins_out.append({"bin": f"[{lo:.1f},{hi:.1f}]", "count": 0, "mean_pred": None, "empirical_acc": None})
            continue
        mp = float(np.mean(yp[mask]))
        acc = float(np.mean(yt[mask]))
        ece += (cnt / n) * abs(acc - mp)
        bins_out.append({
            "bin": f"[{lo:.1f},{hi:.1f}]",
            "count": cnt,
            "mean_pred": round(mp, 4),
            "empirical_acc": round(acc, 4),
        })
    return float(ece), bins_out


def bootstrap_metric_ci95(
    y_true: Sequence[int],
    y_prob: Sequence[float],
    metric_fn,
    n_boot: int = 500,
    seed: int = 42,
) -> List[float]:
    yt = np.asarray(y_true, dtype=float)
    yp = np.asarray(y_prob, dtype=float)
    if yt.size <= 1:
        v = round(float(metric_fn(yt, yp)), 4)
        return [v, v]
    rng = np.random.default_rng(seed)
    vals: List[float] = []
    n = yt.size
    for _ in range(n_boot):
        idx = rng.integers(0, n, size=n)
        vals.append(float(metric_fn(yt[idx], yp[idx])))
    lo, hi = np.percentile(vals, [2.5, 97.5])
    return [round(float(lo), 4), round(float(hi), 4)]


class PlattCalibrator:
    """L2-regularized logistic Platt scaler operating on [1, logit(conf), extracted_flag]."""

    def __init__(self, l2_reg: float = 0.25, lr: float = 0.15, n_iter: int = 400):
        self.l2_reg = l2_reg
        self.lr = lr
        self.n_iter = n_iter
        self.weights = np.zeros(3, dtype=float)

    def _design(self, confs: np.ndarray, has_pred: Optional[np.ndarray] = None) -> np.ndarray:
        lg = _logit(confs)
        hp = np.ones_like(confs) if has_pred is None else np.asarray(has_pred, dtype=float)
        return np.column_stack([np.ones_like(confs), lg, hp])

    def fit(self, confs: Sequence[float], y_true: Sequence[int], has_pred: Optional[Sequence[int]] = None) -> "PlattCalibrator":
        x = self._design(np.asarray(confs, dtype=float), None if has_pred is None else np.asarray(has_pred, dtype=float))
        y = np.asarray(y_true, dtype=float)
        if x.shape[0] == 0:
            return self
        w = np.zeros(x.shape[1], dtype=float)
        n = float(x.shape[0])
        for _ in range(self.n_iter):
            z = np.clip(x @ w, -20.0, 20.0)
            p = 1.0 / (1.0 + np.exp(-z))
            grad = (x.T @ (p - y)) / n
            reg = (self.l2_reg / n) * np.array([0.0, w[1], w[2]])
            w -= self.lr * (grad + reg)
        self.weights = w
        return self

    def predict_proba(self, confs: Sequence[float], has_pred: Optional[Sequence[int]] = None) -> np.ndarray:
        c = np.asarray(confs, dtype=float)
        if c.size == 0:
            return np.array([], dtype=float)
        x = self._design(c, None if has_pred is None else np.asarray(has_pred, dtype=float))
        z = np.clip(x @ self.weights, -20.0, 20.0)
        return np.clip(1.0 / (1.0 + np.exp(-z)), 0.01, 0.99)


class IsotonicCalibrator:
    """Monotonic Pool Adjacent Violators Algorithm (PAVA) calibrator over scalar field confidence."""

    def __init__(self):
        self.x_thresholds: np.ndarray = np.array([0.0, 1.0], dtype=float)
        self.y_values: np.ndarray = np.array([0.5, 0.5], dtype=float)

    def fit(self, confs: Sequence[float], y_true: Sequence[int]) -> "IsotonicCalibrator":
        xs = np.asarray(confs, dtype=float)
        ys = np.asarray(y_true, dtype=float)
        if xs.size == 0:
            return self
        order = np.argsort(xs, kind="mergesort")
        xs_s = xs[order]
        ys_s = ys[order]

        # PAVA pooling
        blocks: List[List[float]] = []  # [sum_y, weight, min_x, max_x]
        for x_val, y_val in zip(xs_s, ys_s):
            blocks.append([float(y_val), 1.0, float(x_val), float(x_val)])
            while len(blocks) >= 2:
                prev = blocks[-2]
                curr = blocks[-1]
                if (prev[0] / prev[1]) > (curr[0] / curr[1]):
                    blocks.pop()
                    prev[0] += curr[0]
                    prev[1] += curr[1]
                    prev[3] = curr[3]
                else:
                    break

        tx: List[float] = []
        ty: List[float] = []
        for s_y, w, min_x, max_x in blocks:
            avg_y = float(np.clip(s_y / w, 0.01, 0.99))
            mid_x = 0.5 * (min_x + max_x)
            tx.append(mid_x)
            ty.append(avg_y)
        self.x_thresholds = np.asarray(tx, dtype=float)
        self.y_values = np.asarray(ty, dtype=float)
        return self

    def predict_proba(self, confs: Sequence[float]) -> np.ndarray:
        c = np.asarray(confs, dtype=float)
        if c.size == 0:
            return np.array([], dtype=float)
        return np.interp(c, self.x_thresholds, self.y_values, left=self.y_values[0], right=self.y_values[-1])


def group_kfold_indices(groups: Sequence[str], n_splits: int = 5) -> List[Tuple[np.ndarray, np.ndarray]]:
    """Deterministic GroupKFold split grouped by product/barcode id to prevent leakage."""
    unique_groups = sorted(set(groups))
    k = min(max(2, n_splits), max(1, len(unique_groups)))
    folds: List[List[str]] = [[] for _ in range(k)]
    for i, g in enumerate(unique_groups):
        folds[i % k].append(g)

    group_arr = np.asarray(groups)
    splits: List[Tuple[np.ndarray, np.ndarray]] = []
    for f_groups in folds:
        val_mask = np.isin(group_arr, f_groups)
        train_idx = np.where(~val_mask)[0]
        val_idx = np.where(val_mask)[0]
        if train_idx.size > 0 and val_idx.size > 0:
            splits.append((train_idx, val_idx))
    return splits


@dataclass
class CalibrationPromotionDecision:
    confidence_calibrated: bool
    status: str
    selected_calibrator: Optional[str]
    fit_field_count: int
    validation_field_count: int
    oof_raw_ece: float
    oof_platt_ece: float
    oof_isotonic_ece: float
    gate_failures: List[str]

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)
