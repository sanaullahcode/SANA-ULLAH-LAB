"""Official Public Research Dataset Registry & License Verification Guide."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class BenchmarkDatasetSpec:
    dataset_id: str
    name: str
    modalities: tuple[str, ...]
    manipulation_families: tuple[str, ...]
    access_policy: str
    recommended_split_rule: str


DATASET_REGISTRY: dict[str, BenchmarkDatasetSpec] = {
    "faceforensics_pp": BenchmarkDatasetSpec(
        dataset_id="faceforensics_pp",
        name="FaceForensics++ (C23 / C40)",
        modalities=("image", "video"),
        manipulation_families=("Deepfakes", "Face2Face", "FaceSwap", "NeuralTextures"),
        access_policy="Request download script via official Technical University of Munich license form.",
        recommended_split_rule="Subject/video-ID disjoint train/val/test splits (never split frames of same video across splits).",
    ),
    "celeb_df_v2": BenchmarkDatasetSpec(
        dataset_id="celeb_df_v2",
        name="Celeb-DF v2",
        modalities=("video",),
        manipulation_families=("Improved DeepFake synthesis",),
        access_policy="Request download link via official SUNY Albany academic agreement.",
        recommended_split_rule="Reserve official test list strictly for zero-shot cross-dataset generalization.",
    ),
    "dfdc": BenchmarkDatasetSpec(
        dataset_id="dfdc",
        name="Deepfake Detection Challenge (DFDC)",
        modalities=("video", "audio"),
        manipulation_families=("Face swap", "Voice manipulation", "Mixed perturbations"),
        access_policy="Kaggle / Meta Research dataset agreement.",
        recommended_split_rule="Group splits by actor/subject metadata to avoid identity leakage.",
    ),
    "fakeavceleb": BenchmarkDatasetSpec(
        dataset_id="fakeavceleb",
        name="FakeAVCeleb",
        modalities=("video", "audio", "multimodal"),
        manipulation_families=("Real-Real", "Real-FakeAudio", "FakeVideo-RealAudio", "FakeVideo-FakeAudio"),
        access_policy="Request dataset access from SKKU / FakeAVCeleb authors.",
        recommended_split_rule="Speaker-disjoint 4-quadrant evaluation across unseen identities.",
    ),
    "asvspoof": BenchmarkDatasetSpec(
        dataset_id="asvspoof",
        name="ASVspoof 2019 LA / 2021",
        modalities=("audio",),
        manipulation_families=("TTS neural vocoders", "Voice Conversion (VC)", "Replay/Codec effects"),
        access_policy="Edinburgh DataShare / ASVspoof Consortium license.",
        recommended_split_rule="Strictly maintain unseen spoofing algorithms in evaluation partition.",
    ),
}
