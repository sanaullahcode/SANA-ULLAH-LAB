"""Image Deepfake & Tampering Detectors (EfficientNet-B0 / Xception / DeiT-Tiny) with Grad-CAM."""

from __future__ import annotations

import torch
import torch.nn as nn
import torch.nn.functional as F

try:
    import timm
except ImportError:  # pragma: no cover
    timm = None


class LightweightDepthwiseSpatialNet(nn.Module):
    """Fallback CPU-efficient CNN when external backbone weights are disabled."""

    def __init__(self, num_classes: int = 2) -> None:
        super().__init__()
        self.stem = nn.Sequential(
            nn.Conv2d(3, 32, kernel_size=3, stride=2, padding=1, bias=False),
            nn.BatchNorm2d(32),
            nn.SiLU(inplace=True),
        )
        self.block1 = nn.Sequential(
            nn.Conv2d(32, 64, kernel_size=3, stride=2, padding=1, bias=False),
            nn.BatchNorm2d(64),
            nn.SiLU(inplace=True),
        )
        self.block2 = nn.Sequential(
            nn.Conv2d(64, 128, kernel_size=3, stride=2, padding=1, bias=False),
            nn.BatchNorm2d(128),
            nn.SiLU(inplace=True),
        )
        self.pool = nn.AdaptiveAvgPool2d(1)
        self.dropout = nn.Dropout(p=0.2)
        self.head = nn.Linear(128, num_classes)

    def forward_features(self, x: torch.Tensor) -> torch.Tensor:
        x = self.stem(x)
        x = self.block1(x)
        x = self.block2(x)
        return x

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        feats = self.forward_features(x)
        pooled = self.pool(feats).flatten(1)
        return self.head(self.dropout(pooled))


class ImageForensicBackbone(nn.Module):
    """Unified wrapper supporting EfficientNet-B0, Xception, ViT (DeiT-Tiny), or lightweight CNN."""

    SUPPORTED_BACKBONES = {
        "efficientnet_b0": "efficientnet_b0",
        "xception": "xception",
        "vit_tiny": "deit_tiny_patch16_224",
    }

    def __init__(
        self,
        backbone_name: str = "efficientnet_b0",
        pretrained: bool = False,
        dropout_p: float = 0.25,
    ) -> None:
        super().__init__()
        self.backbone_name = backbone_name
        if timm is not None and backbone_name in self.SUPPORTED_BACKBONES:
            self.model = timm.create_model(
                self.SUPPORTED_BACKBONES[backbone_name],
                pretrained=pretrained,
                num_classes=2,
                drop_rate=dropout_p,
            )
            self.is_timm = True
        else:
            self.model = LightweightDepthwiseSpatialNet(num_classes=2)
            self.is_timm = False

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.model(x)


def compute_grad_cam_saliency(
    model: nn.Module,
    target_layer: nn.Module,
    input_tensor: torch.Tensor,
    target_class: int = 1,
) -> torch.Tensor:
    """Computes normalized [B, H, W] Grad-CAM heatmap without mutating input evidence."""
    activations: list[torch.Tensor] = []
    gradients: list[torch.Tensor] = []

    def fwd_hook(_module: nn.Module, _inp: tuple[torch.Tensor, ...], out: torch.Tensor) -> None:
        activations.append(out.detach())

    def bwd_hook(_module: nn.Module, _grad_in: tuple[torch.Tensor, ...], grad_out: tuple[torch.Tensor, ...]) -> None:
        gradients.append(grad_out[0].detach())

    h_fwd = target_layer.register_forward_hook(fwd_hook)
    h_bwd = target_layer.register_full_backward_hook(bwd_hook)

    try:
        model.zero_grad(set_to_none=True)
        logits = model(input_tensor)
        score = logits[:, target_class].sum()
        score.backward()

        act = activations[0]
        grad = gradients[0]
        weights = grad.mean(dim=(2, 3), keepdim=True)
        cam = F.relu((weights * act).sum(dim=1, keepdim=True))
        cam = F.interpolate(cam, size=input_tensor.shape[-2:], mode="bilinear", align_corners=False)
        cam_min = cam.amin(dim=(2, 3), keepdim=True)
        cam_max = cam.amax(dim=(2, 3), keepdim=True)
        return ((cam - cam_min) / (cam_max - cam_min + 1e-6)).squeeze(1)
    finally:
        h_fwd.remove()
        h_bwd.remove()
