"""CPU / Colab-GPU Training & ONNX Export Pipeline for TruthLens AI Baselines."""

from __future__ import annotations

import argparse
from pathlib import Path

import torch
import torch.nn as nn

from ai_engine.audio.spectral_detector import MelSpectrogramCNN
from ai_engine.image.spatial_detector import ImageForensicBackbone
from ai_engine.video.temporal_detector import VideoTemporalTransformer


def get_compute_device() -> torch.device:
    return torch.device("cuda" if torch.cuda.is_available() else "cpu")


def export_model_to_onnx(
    model: nn.Module,
    dummy_input: torch.Tensor | tuple[torch.Tensor, ...],
    output_path: str | Path,
    input_names: list[str],
    output_names: list[str],
) -> Path:
    out = Path(output_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    model.eval()
    torch.onnx.export(
        model,
        dummy_input,
        str(out),
        export_params=True,
        opset_version=17,
        do_constant_folding=True,
        input_names=input_names,
        output_names=output_names,
        dynamic_axes={name: {0: "batch_size"} for name in input_names + output_names},
    )
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description="Export TruthLens CPU-friendly baseline ONNX graphs.")
    parser.add_argument("--export-dir", type=str, default="artifacts/onnx")
    parser.add_argument(
        "--backbone",
        type=str,
        default="efficientnet_b0",
        choices=["efficientnet_b0", "xception", "vit_tiny"],
    )
    args = parser.parse_args()

    device = get_compute_device()
    export_dir = Path(args.export_dir)

    img_model = ImageForensicBackbone(backbone_name=args.backbone, pretrained=False).to(device)
    export_model_to_onnx(
        img_model,
        torch.randn(1, 3, 224, 224, device=device),
        export_dir / f"truthlens_image_{args.backbone}.onnx",
        input_names=["image_rgb"],
        output_names=["logits"],
    )

    aud_model = MelSpectrogramCNN().to(device)
    export_model_to_onnx(
        aud_model,
        torch.randn(1, 1, 64, 376, device=device),
        export_dir / "truthlens_audio_mel_cnn.onnx",
        input_names=["log_mel"],
        output_names=["logits", "embedding"],
    )

    vid_model = VideoTemporalTransformer().to(device)
    export_model_to_onnx(
        vid_model,
        torch.randn(1, 8, 3, 224, 224, device=device),
        export_dir / "truthlens_video_temporal.onnx",
        input_names=["video_keyframes"],
        output_names=["video_logits", "frame_embeddings"],
    )

    print(f"Exported baseline ONNX architectures on device={device} to {export_dir.resolve()}")


if __name__ == "__main__":
    main()
