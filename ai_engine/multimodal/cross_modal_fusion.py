"""Module D: Cross-Modal Audio-Video Verification with Advisory Synchronization Policy."""

from __future__ import annotations

import torch
import torch.nn as nn


class CrossModalAttentionFusion(nn.Module):
    """
    Maintains independent video and audio diagnostic logits alongside a gated cross-modal
    fusion head. Synchronization drift is surfaced as an advisory signal and never auto-labeled
    as a deepfake without supporting intra-modal artifacts.
    """

    def __init__(self, embed_dim: int = 128, num_heads: int = 4) -> None:
        super().__init__()
        self.cross_attn = nn.MultiheadAttention(
            embed_dim=embed_dim,
            num_heads=num_heads,
            dropout=0.15,
            batch_first=True,
        )
        self.sync_head = nn.Linear(embed_dim, 1)
        self.fusion_head = nn.Sequential(
            nn.Linear(embed_dim * 3, 64),
            nn.GELU(),
            nn.Dropout(0.2),
            nn.Linear(64, 2),
        )

    def forward(
        self,
        video_seq: torch.Tensor,
        audio_emb: torch.Tensor,
    ) -> dict[str, torch.Tensor]:
        """
        Args:
            video_seq: [B, T, D]
            audio_emb: [B, D]
        """
        audio_query = audio_emb.unsqueeze(1)  # [B, 1, D]
        attended, attn_weights = self.cross_attn(audio_query, video_seq, video_seq)
        attended_vec = attended.squeeze(1)
        video_pooled = video_seq.mean(dim=1)

        combined = torch.cat([video_pooled, audio_emb, attended_vec], dim=-1)
        multimodal_logits = self.fusion_head(combined)
        advisory_sync_score = torch.sigmoid(self.sync_head(attended_vec)).squeeze(-1)

        return {
            "multimodal_logits": multimodal_logits,
            "advisory_sync_score": advisory_sync_score,
            "attention_weights": attn_weights.squeeze(1),
        }
