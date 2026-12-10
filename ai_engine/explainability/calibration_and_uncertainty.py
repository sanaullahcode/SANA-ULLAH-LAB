"""Module E: Post-Hoc Temperature Scaling, Epistemic MC-Dropout Uncertainty & ECE Metrics."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F


class TemperatureScaler(nn.Module):
    """Learns scalar temperature T > 0 on a held-out validation split via NLL minimization."""

    def __init__(self, initial_temp: float = 1.35) -> None:
        super().__init__()
        self.log_temp = nn.Parameter(torch.tensor(np.log(initial_temp), dtype=torch.float32))

    @property
    def temperature(self) -> torch.Tensor:
        return torch.exp(self.log_temp).clamp(min=0.5, max=5.0)

    def forward(self, logits: torch.Tensor) -> torch.Tensor:
        return logits / self.temperature

    def fit(self, logits: torch.Tensor, labels: torch.Tensor, max_iter: int = 80) -> float:
        optimizer = torch.optim.LBFGS([self.log_temp], lr=0.05, max_iter=max_iter)
        criterion = nn.CrossEntropyLoss()

        def closure() -> torch.Tensor:
            optimizer.zero_grad()
            loss = criterion(self.forward(logits), labels)
            loss.backward()
            return loss

        optimizer.step(closure)
        return float(self.temperature.detach().cpu().item())


@dataclass
class EpistemicSummary:
    mean_prob: float
    std_uncertainty: float
    predictive_entropy: float
    verdict_label: str


def mc_dropout_predict(
    model: nn.Module,
    inputs: torch.Tensor,
    n_passes: int = 10,
    temperature: float = 1.35,
) -> EpistemicSummary:
    """Runs `n_passes` stochastic forward passes with Dropout active to estimate uncertainty."""
    model.eval()
    for mod in model.modules():
        if isinstance(mod, nn.Dropout):
            mod.train()

    probs: list[float] = []
    with torch.no_grad():
        for _ in range(max(2, n_passes)):
            logits = model(inputs)
            if isinstance(logits, tuple):
                logits = logits[0]
            scaled = logits / max(0.5, temperature)
            p = float(F.softmax(scaled, dim=-1)[0, 1].cpu().item())
            probs.append(min(0.985, max(0.015, p)))

    mean_p = float(np.mean(probs))
    std_p = float(np.std(probs))
    entropy = float(-(mean_p * np.log2(mean_p) + (1 - mean_p) * np.log2(1 - mean_p)))

    if std_p >= 0.14 or (0.42 <= mean_p <= 0.58):
        verdict = "inconclusive"
    elif mean_p < 0.42:
        verdict = "low_risk"
    elif mean_p < 0.72:
        verdict = "elevated_risk"
    else:
        verdict = "high_risk"

    return EpistemicSummary(
        mean_prob=round(mean_p, 4),
        std_uncertainty=round(max(0.06, std_p), 4),
        predictive_entropy=round(entropy, 4),
        verdict_label=verdict,
    )


def compute_ece(y_true: np.ndarray, y_prob: np.ndarray, n_bins: int = 10) -> float:
    """Computes Expected Calibration Error (ECE) over probability bins."""
    bins = np.linspace(0.0, 1.0, n_bins + 1)
    ece = 0.0
    total = max(1, len(y_true))
    for i in range(n_bins):
        lo, hi = bins[i], bins[i + 1]
        mask = (y_prob >= lo) & (y_prob <= hi if i == n_bins - 1 else y_prob < hi)
        if np.any(mask):
            acc = float(np.mean(y_true[mask]))
            conf = float(np.mean(y_prob[mask]))
            ece += (float(np.sum(mask)) / total) * abs(acc - conf)
    return round(ece, 5)
