"""Reproducible Research Evaluation Runner (Precision, Recall, F1, ROC-AUC, EER, ECE, Brier)."""

from __future__ import annotations

import argparse
import csv
import json
import tracemalloc
import time
from pathlib import Path

import numpy as np
from sklearn.metrics import (
    brier_score_loss,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
    roc_curve,
)

from ai_engine.explainability.calibration_and_uncertainty import compute_ece


def compute_eer(y_true: np.ndarray, y_score: np.ndarray) -> float:
    fpr, tpr, _ = roc_curve(y_true, y_score)
    fnr = 1.0 - tpr
    idx = int(np.nanargmin(np.absolute(fnr - fpr)))
    return round(float((fpr[idx] + fnr[idx]) / 2.0), 5)


def evaluate_predictions_csv(predictions_csv: Path, threshold: float = 0.5) -> dict[str, object]:
    """
    Reads real model prediction records from CSV with columns:
      `sample_id,y_true,y_prob,latency_ms`
    Computes authentic metrics without ever fabricating numbers.
    """
    if not predictions_csv.exists():
        raise FileNotFoundError(
            f"Prediction log not found at {predictions_csv}. Run local inference against a licensed "
            "dataset before running evaluation."
        )

    y_true_list: list[int] = []
    y_prob_list: list[float] = []
    latencies: list[float] = []

    with predictions_csv.open("r", encoding="utf-8", newline="") as handle:
        reader = csv.DictReader(handle)
        for row in reader:
            y_true_list.append(int(row["y_true"]))
            y_prob_list.append(float(row["y_prob"]))
            if "latency_ms" in row and row["latency_ms"]:
                latencies.append(float(row["latency_ms"]))

    if len(y_true_list) < 2:
        raise ValueError("Need at least 2 evaluated samples across both classes.")

    y_true = np.asarray(y_true_list, dtype=int)
    y_prob = np.clip(np.asarray(y_prob_list, dtype=float), 0.0, 1.0)
    y_pred = (y_prob >= threshold).astype(int)

    tn, fp, fn, tp = confusion_matrix(y_true, y_pred, labels=[0, 1]).ravel()
    roc_auc = float(roc_auc_score(y_true, y_prob)) if len(np.unique(y_true)) > 1 else float("nan")

    return {
        "sample_count": int(len(y_true)),
        "threshold": threshold,
        "precision": round(float(precision_score(y_true, y_pred, zero_division=0)), 5),
        "recall": round(float(recall_score(y_true, y_pred, zero_division=0)), 5),
        "f1": round(float(f1_score(y_true, y_pred, zero_division=0)), 5),
        "roc_auc": round(roc_auc, 5) if not np.isnan(roc_auc) else None,
        "eer": compute_eer(y_true, y_prob) if len(np.unique(y_true)) > 1 else None,
        "ece": compute_ece(y_true, y_prob, n_bins=10),
        "brier_score": round(float(brier_score_loss(y_true, y_prob)), 5),
        "confusion_matrix": {"tn": int(tn), "fp": int(fp), "fn": int(fn), "tp": int(tp)},
        "mean_latency_ms": round(float(np.mean(latencies)), 2) if latencies else None,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate real prediction CSV from a TruthLens benchmark run.")
    parser.add_argument("--predictions", type=Path, required=True, help="CSV with sample_id,y_true,y_prob,latency_ms")
    parser.add_argument("--out", type=Path, default=Path("artifacts/evaluation_report.json"))
    args = parser.parse_args()

    tracemalloc.start()
    t0 = time.perf_counter()
    report = evaluate_predictions_csv(args.predictions)
    elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)
    _, peak_bytes = tracemalloc.get_traced_memory()
    tracemalloc.stop()

    report["evaluation_runtime_ms"] = elapsed_ms
    report["peak_memory_mb"] = round(peak_bytes / (1024 * 1024), 3)

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
