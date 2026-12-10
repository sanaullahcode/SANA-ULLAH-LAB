"""Prevents Train/Validation/Test Subject & Source-Video Leakage in Benchmark Manifests."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from typing import Iterable


@dataclass(frozen=True)
class ManifestSample:
    sample_id: str
    subject_id: str
    source_video_id: str
    split: str  # 'train' | 'val' | 'test'
    label: int  # 0 = authentic, 1 = manipulated


def validate_no_subject_leakage(samples: Iterable[ManifestSample]) -> dict[str, object]:
    """
    Verifies that no `subject_id` or `source_video_id` appears in more than one split.
    Raises ValueError if data leakage is detected so invalid experiments are aborted.
    """
    subject_splits: dict[str, set[str]] = defaultdict(set)
    video_splits: dict[str, set[str]] = defaultdict(set)
    split_counts: dict[str, int] = defaultdict(int)

    for s in samples:
        if s.split not in {"train", "val", "test"}:
            raise ValueError(f"Unsupported split '{s.split}' for sample '{s.sample_id}'.")
        subject_splits[s.subject_id].add(s.split)
        video_splits[s.source_video_id].add(s.split)
        split_counts[s.split] += 1

    leaked_subjects = sorted([sid for sid, sp in subject_splits.items() if len(sp) > 1])
    leaked_videos = sorted([vid for vid, sp in video_splits.items() if len(sp) > 1])

    if leaked_subjects or leaked_videos:
        raise ValueError(
            f"Dataset split leakage detected! leaked_subjects={leaked_subjects[:5]}, "
            f"leaked_videos={leaked_videos[:5]}"
        )

    return {
        "valid": True,
        "split_counts": dict(split_counts),
        "unique_subjects": len(subject_splits),
        "unique_source_videos": len(video_splits),
    }
