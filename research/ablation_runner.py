"""Ablation Study Runner across 4 Controlled Forensic Experimental Axes."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from research.evaluate_benchmarks import evaluate_predictions_csv

ABLATION_CONFIGS = {
    "A1_rgb_only_vs_frequency": "Compare pure spatial RGB CNN against RGB + ELA/DCT residual fusion.",
    "A2_compression_robustness": "Evaluate accuracy & ECE drop from raw PNG/C23 to JPEG QF50 & H.264 CRF40.",
    "A3_calibration_comparison": "Measure ECE and Brier reduction from uncalibrated softmax vs Temperature Scaling.",
    "A4_single_vs_multimodal": "Compare Video-only and Audio-only branches vs Cross-Modal Fusion on FakeAVCeleb.",
}


def run_ablation_comparison(baseline_csv: Path, variant_csv: Path, study_id: str) -> dict[str, object]:
    if study_id not in ABLATION_CONFIGS:
        raise ValueError(f"Unknown ablation study '{study_id}'.")

    baseline_metrics = evaluate_predictions_csv(baseline_csv)
    variant_metrics = evaluate_predictions_csv(variant_csv)

    return {
        "study_id": study_id,
        "hypothesis": ABLATION_CONFIGS[study_id],
        "baseline": baseline_metrics,
        "variant": variant_metrics,
        "deltas": {
            "f1_delta": round(float(variant_metrics["f1"]) - float(baseline_metrics["f1"]), 5),
            "ece_delta": round(float(variant_metrics["ece"]) - float(baseline_metrics["ece"]), 5),
            "brier_delta": round(
                float(variant_metrics["brier_score"]) - float(baseline_metrics["brier_score"]), 5
            ),
        },
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Run reproducible TruthLens ablation comparison.")
    parser.add_argument("--study", choices=list(ABLATION_CONFIGS.keys()), required=True)
    parser.add_argument("--baseline-csv", type=Path, required=True)
    parser.add_argument("--variant-csv", type=Path, required=True)
    args = parser.parse_args()

    result = run_ablation_comparison(args.baseline_csv, args.variant_csv, args.study)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
