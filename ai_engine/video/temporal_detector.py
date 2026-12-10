"""Module B: Configurable Video Keyframe Sampler & Lightweight Temporal Transformer."""

from __future__ import annotations

from pathlib import Path
from typing import Sequence

import numpy as np
import torch
import torch.nn as nn

try:
    import cv2
except ImportError:  # pragma: no cover
    cv2 = None


def sample_video_keyframes(
    video_path: str | Path,
    max_frames: int = 12,
    target_size: tuple[int, int] = (224, 224),
) -> tuple[np.ndarray, list[float]]:
    """
    Uniformly samples up to `max_frames` frames from a video file using OpenCV without decoding
    every frame in memory. Returns (frames_rgb [T, H, W, 3], timestamps_sec [T]).
    """
    if cv2 is None:
        raise RuntimeError("opencv-python-headless is required for local video frame sampling.")

    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        raise ValueError(f"Unable to open video container: {video_path}")

    try:
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        fps = float(cap.get(cv2.CAP_PROP_FPS) or 25.0)
        if total_frames <= 0:
            total_frames = max_frames

        indices = np.unique(
            np.linspace(0, max(0, total_frames - 1), num=min(max_frames, total_frames), dtype=int)
        )
        frames: list[np.ndarray] = []
        timestamps: list[float] = []

        for idx in indices:
            cap.set(cv2.CAP_PROP_POS_FRAMES, int(idx))
            ok, bgr = cap.read()
            if not ok or bgr is None:
                continue
            rgb = cv2.cvtColor(cv2.resize(bgr, target_size), cv2.COLOR_BGR2RGB)
            frames.append(rgb)
            timestamps.append(round(float(idx) / max(1e-3, fps), 3))

        if not frames:
            raise ValueError("No decodable video frames found in container.")
        return np.stack(frames, axis=0), timestamps
    finally:
        cap.release()


class VideoTemporalTransformer(nn.Module):
    """Aggregates per-frame CNN embeddings via Transformer self-attention across sampled keyframes."""

    def __init__(
        self,
        frame_embed_dim: int = 128,
        num_heads: int = 4,
        num_layers: int = 2,
        max_seq_len: int = 32,
        dropout_p: float = 0.2,
    ) -> None:
        super().__init__()
        self.frame_encoder = nn.Sequential(
            nn.Conv2d(3, 32, kernel_size=5, stride=4, padding=2, bias=False),
            nn.BatchNorm2d(32),
            nn.GELU(),
            nn.Conv2d(32, 64, kernel_size=3, stride=4, padding=1, bias=False),
            nn.BatchNorm2d(64),
            nn.GELU(),
            nn.Conv2d(64, frame_embed_dim, kernel_size=3, stride=2, padding=1, bias=False),
            nn.AdaptiveAvgPool2d(1),
        )
        self.cls_token = nn.Parameter(torch.zeros(1, 1, frame_embed_dim))
        self.pos_embed = nn.Parameter(torch.randn(1, max_seq_len + 1, frame_embed_dim) * 0.02)

        encoder_layer = nn.TransformerEncoderLayer(
            d_model=frame_embed_dim,
            nhead=num_heads,
            dim_feedforward=frame_embed_dim * 2,
            dropout=dropout_p,
            batch_first=True,
            activation="gelu",
        )
        self.transformer = nn.TransformerEncoder(encoder_layer, num_layers=num_layers)
        self.head = nn.Linear(frame_embed_dim, 2)

    def forward(self, video_tensor: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
        """
        Args:
            video_tensor: [B, T, 3, H, W]
        Returns:
            video_logits: [B, 2]
            frame_embeddings: [B, T, D]
        """
        b, t, c, h, w = video_tensor.shape
        flat = video_tensor.reshape(b * t, c, h, w)
        feats = self.frame_encoder(flat).flatten(1).reshape(b, t, -1)

        cls = self.cls_token.expand(b, -1, -1)
        seq = torch.cat([cls, feats], dim=1)
        seq = seq + self.pos_embed[:, : t + 1, :]
        encoded = self.transformer(seq)
        video_logits = self.head(encoded[:, 0])
        return video_logits, feats
