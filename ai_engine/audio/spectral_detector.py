"""Module C: Log-Mel Spectrogram Audio Authenticity Detector (Zero Speaker Identity Attribution)."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import torch
import torch.nn as nn

try:
    import librosa
except ImportError:  # pragma: no cover
    librosa = None


def extract_log_mel_spectrogram(
    audio_path: str | Path,
    sample_rate: int = 16000,
    n_mels: int = 64,
    max_duration_sec: float = 6.0,
) -> np.ndarray:
    """Extracts normalized [1, n_mels, T] log-Mel spectrogram strictly for artifact forensics."""
    if librosa is None:
        raise RuntimeError("librosa is required for Python audio spectrogram extraction.")

    waveform, sr = librosa.load(str(audio_path), sr=sample_rate, mono=True, duration=max_duration_sec)
    target_len = int(sample_rate * max_duration_sec)
    if len(waveform) < target_len:
        waveform = np.pad(waveform, (0, target_len - len(waveform)))
    else:
        waveform = waveform[:target_len]

    mel = librosa.feature.melspectrogram(y=waveform, sr=sr, n_fft=1024, hop_length=256, n_mels=n_mels)
    log_mel = librosa.power_to_db(mel, ref=np.max)
    norm = (log_mel - log_mel.mean()) / (log_mel.std() + 1e-6)
    return norm[np.newaxis, :, :].astype(np.float32)


class MelSpectrogramCNN(nn.Module):
    """
    Lightweight 2D-CNN for synthetic speech / vocoder artifact detection.
    Policy: Performs artifact detection ONLY — strictly never performs biometric speaker identification.
    """

    def __init__(self, embed_dim: int = 128, dropout_p: float = 0.25) -> None:
        super().__init__()
        self.features = nn.Sequential(
            nn.Conv2d(1, 32, kernel_size=3, padding=1, bias=False),
            nn.BatchNorm2d(32),
            nn.ReLU(inplace=True),
            nn.MaxPool2d(2),
            nn.Conv2d(32, 64, kernel_size=3, padding=1, bias=False),
            nn.BatchNorm2d(64),
            nn.ReLU(inplace=True),
            nn.MaxPool2d(2),
            nn.Conv2d(64, embed_dim, kernel_size=3, padding=1, bias=False),
            nn.BatchNorm2d(embed_dim),
            nn.AdaptiveAvgPool2d(1),
        )
        self.dropout = nn.Dropout(p=dropout_p)
        self.head = nn.Linear(embed_dim, 2)

    def forward(self, mel: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
        emb = self.features(mel).flatten(1)
        logits = self.head(self.dropout(emb))
        return logits, emb
