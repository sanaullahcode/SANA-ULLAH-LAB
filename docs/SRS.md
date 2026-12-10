# Software Requirements Specification (SRS)
## TruthLens AI – Multimodal AI Digital Forensics & Media Authenticity Intelligence Platform

### 1. Purpose & Scope
TruthLens AI provides digital forensics investigators, fact-checking teams, trust-and-safety analysts, and researchers with an evidence-preserving workbench to evaluate images, videos, and audio recordings for synthetic manipulation while reporting calibrated uncertainty and audit-ready chain-of-custody records.

### 2. Functional Requirements

| ID | Module | Requirement |
| --- | --- | --- |
| **FR-A1** | Image Forensics | Extract EXIF/container metadata, compute 64-bit perceptual `dHash`, perform JPEG Error Level Analysis (ELA) and Laplacian high-frequency variance, localize anomalous patches, and render a 16×16 spatial heatmap overlay. |
| **FR-B1** | Video Intelligence | Inspect MP4/MOV/WebM container boxes, perform configurable keyframe sampling (`1–16` frames) rather than exhaustive frame decoding, compute frame-by-frame anomaly scores and inter-frame temporal deltas, and display a timeline visualization. |
| **FR-C1** | Audio Authenticity | Decode WAV PCM or client Web Audio PCM waveforms, compute 24-band Log-Mel spectrograms, spectral flatness, bandwidth cutoffs, and suspicious segments. Strictly prohibit speaker biometric identification. |
| **FR-D1** | Multimodal A/V | Execute independent Video and Audio branches alongside cross-modal temporal envelope alignment. Surface sync offsets strictly as advisory signals rather than automatic deepfake verdicts. |
| **FR-E1** | Explainable AI | Apply temperature scaling, Shannon entropy, and epistemic uncertainty margins (`±`), list signal-by-signal contributions, track model version/status (`baseline`), and display explicit limitations. |
| **FR-F1** | Evidence Vault | Compute SHA-256 digests at upload, store original binaries with read-only permissions (`0444`) and exclusive creation (`wx`), log chain-of-custody events, verify cryptographic integrity separately from authenticity, and export PDF/JSON reports. |
| **FR-G1** | Media Intelligence | Compare uploaded vault assets via exact SHA-256 digest matching and perceptual `dHash` Hamming distance without asserting unverified external original provenance. |
| **FR-H1** | AI Forensic Assistant | Answer investigator queries strictly grounded in verified Firestore case, evidence, and analysis records without fabricating scores or findings. |

### 3. Non-Functional Requirements

- **NFR-1 (Security & Access Control):** Every protected `/api/*` endpoint must verify Firebase ID Bearer tokens (`firebase-admin/auth`). Firestore access must be governed by organization-scoped RBAC rules (`firestore.rules`).
- **NFR-2 (File Validation):** Uploads must validate true magic bytes (`JPEG`, `PNG`, `WEBP`, `MP4`, `MOV`, `WEBM`, `WAV`, `MP3`, `FLAC`, `OGG`), sanitize display filenames, and confine vault writes to resolved directory paths.
- **NFR-3 (Epistemic Integrity):** Calibrated confidence must remain bounded below 100%, and evaluation suites must never emit fabricated benchmark metrics.
- **NFR-4 (Portability):** CPU execution via Node.js and PyTorch CPU/ONNX baselines, with seamless GPU support in Colab/cloud environments.
