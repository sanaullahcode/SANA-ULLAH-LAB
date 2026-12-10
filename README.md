# TruthLens AI

**Multimodal AI Digital Forensics & Media Authenticity Intelligence Platform**

TruthLens AI is a modular, research-grade digital media forensic platform designed to analyze images, videos, and audio files for signs of synthetic manipulation while enforcing calibrated uncertainty, cryptographic chain-of-custody, and explainable evidence reporting.

---

## Core Architectural Principles

1. **Epistemic Humility (Never 100% Certainty):** All classification outputs pass through temperature scaling (`T = 1.35`) and report bounded probabilities, calibrated confidence (`< 96%`), predictive Shannon entropy, uncertainty margins (`±`), and explicit model limitations.
2. **Cryptographic Integrity ≠ Proof of Authenticity:** Uploaded evidence is hashed (`SHA-256`) at ingestion and preserved as read-only (`0444`, exclusive create `wx`). SHA-256 verification proves byte integrity inside the vault; it never proves a file is unedited in the real world.
3. **Privacy & Non-Biometric Audio Forensics:** Audio authenticity inspects Mel spectrograms, spectral flatness, and high-frequency vocoder cutoffs. It strictly never performs speaker biometric identification.
4. **Advisory Multimodal Synchronization:** Audio-video timing drift is reported as an advisory cross-modal signal and never automatically labels a file as a deepfake, recognizing legitimate dubbing, editing, or codec latency.
5. **Zero Fabricated Metrics:** In-app CPU baseline detectors (`TruthLens-*-Baseline-v1.0`) are transparently labeled `baseline`. Full deep-learning dataset evaluations (`FaceForensics++`, `Celeb-DF v2`, `DFDC`, `FakeAVCeleb`, `ASVspoof`) are structured in `ai_engine/`, `datasets/`, and `research/` for execution once licensed datasets are downloaded locally.

---

## Project Layout

```text
├── backend/
│   ├── api/                 # Express routes (health, system, evidence, forensic, assistant, keys)
│   ├── core/                # Environment & runtime config
│   ├── forensic/            # Image ELA, Video keyframes, Audio FFT/Mel, Multimodal, Calibration, dHash
│   ├── schemas/             # Zod request validators
│   └── security/            # Firebase Bearer token verification, magic-byte check, path confinement, rate limiter
├── src/
│   ├── components/          # 12-module dark forensics console UI components
│   ├── contexts/            # Firebase Auth & workspace organization bootstrap
│   ├── services/            # Firestore CRUD, authenticated API client, client media extractors, jsPDF exporter
│   └── types/               # Strict forensic & Firestore data contracts
├── ai_engine/               # Modular PyTorch + ONNX architectures (EfficientNet/Xception/ViT, Temporal Transformer, Mel-CNN, Cross-Modal Fusion, Grad-CAM, Temperature Scaling)
├── datasets/                # Licensed benchmark dataset registry & subject-independent split leakage validator
├── research/                # Reproducible metric evaluation (F1, ROC-AUC, EER, ECE, Brier) & ablation runner
├── docker/                  # Production backend & frontend Dockerfiles
├── docs/                    # SRS, Architecture & UML Diagrams, API Reference, Security Test Plan, User Manual
└── tests/                   # Vitest unit & HTTP API integration suites
```

---

## Local Quickstart

1. Install Node.js dependencies:
   ```bash
   npm install
   ```
2. Configure server secrets in your environment (never expose keys client-side):
   - `GEMINI_API_KEY` — optional, required only for the grounded AI Forensic Assistant (`/api/assistant/query`).
3. Start development server on port `3000`:
   ```bash
   npm run dev
   ```
4. Run verification checks:
   ```bash
   npm run lint
   npm run lint:rules
   npm test
   npm run build
   ```

---

## Python Research & Colab/GPU Training Setup

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

# Export CPU-compatible ONNX baseline graphs
python -m ai_engine.training.train_and_export --backbone efficientnet_b0

# Evaluate real inference CSV outputs (no synthetic numbers)
python -m research.evaluate_benchmarks --predictions path/to/predictions.csv
```

---

## Documentation Index

- [Software Requirements Specification](docs/SRS.md)
- [System Architecture & UML/ER Diagrams](docs/ARCHITECTURE.md)
- [REST API Reference](docs/API_REFERENCE.md)
- [Security & Verification Test Plan](docs/SECURITY_TEST_PLAN.md)
- [Investigator User Manual](docs/USER_MANUAL.md)
- [Phase 2 Foundation Notes](docs/PHASE_2_FOUNDATION.md)
