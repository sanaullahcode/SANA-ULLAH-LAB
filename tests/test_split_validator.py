import unittest

from datasets.split_validator import ManifestSample, validate_no_subject_leakage


class SplitValidatorTests(unittest.TestCase):
    def test_valid_disjoint_splits_pass(self) -> None:
        samples = [
            ManifestSample("s1", "subj_01", "vid_01", "train", 0),
            ManifestSample("s2", "subj_02", "vid_02", "val", 1),
            ManifestSample("s3", "subj_03", "vid_03", "test", 1),
        ]
        summary = validate_no_subject_leakage(samples)
        self.assertTrue(summary["valid"])
        self.assertEqual(summary["unique_subjects"], 3)
        self.assertEqual(summary["unique_source_videos"], 3)

    def test_subject_leakage_raises_value_error(self) -> None:
        samples = [
            ManifestSample("s1", "subj_01", "vid_01", "train", 0),
            ManifestSample("s2", "subj_01", "vid_02", "test", 1),
        ]
        with self.assertRaises(ValueError):
            validate_no_subject_leakage(samples)

    def test_source_video_leakage_raises_value_error(self) -> None:
        samples = [
            ManifestSample("s1", "subj_01", "vid_shared", "train", 0),
            ManifestSample("s2", "subj_02", "vid_shared", "val", 0),
        ]
        with self.assertRaises(ValueError):
            validate_no_subject_leakage(samples)


if __name__ == "__main__":
    unittest.main()
