# TruthLens AI REST API Reference

All `/api/*` endpoints except `/api/health` require:
```http
Authorization: Bearer <Firebase_ID_Token>
```

---

### 1. Health & Capabilities

- **`GET /api/health`** (Unauthenticated)
  - Returns `{ "status": "ok", "service": "truthlens-forensic-backend", "phase": 2, "timestamp": "..." }`.
- **`GET /api/system/capabilities`**
  - Returns configured upload limits, supported media families, and enabled modules.

---

### 2. Evidence Vault & Integrity

- **`POST /api/evidence/ingest`** (`multipart/form-data`)
  - Fields: `organizationId`, `caseId`, `file`
  - Validates magic bytes, rejects disguised executables/HTML (`415`), stores read-only binary (`0444`), and returns `{ sha256Hash, sanitizedStorageKey, originalFilename, mediaType, mimeType, byteSize, ingestedAtIso }`.
- **`POST /api/evidence/verify-integrity`** (`application/json`)
  - Body: `{ "storageKey": "...", "expectedSha256": "..." }`
  - Re-reads vault binary and performs timing-safe SHA-256 comparison. Returns `{ verified, actualSha256, expectedSha256, note }`.

---

### 3. Forensic Analysis Engines

- **`POST /api/forensic/analyze-image`**
  - Body: `{ "storageKey": "...", "expectedSha256": "..." }`
  - Verifies SHA-256, extracts EXIF/dHash, computes ELA + Laplacian 16×16 heatmap, localized regions, and calibrated prediction.
- **`POST /api/forensic/analyze-video`**
  - Body: `{ "storageKey": "...", "expectedSha256": "...", "maxFrames": 8, "sampledFrames": [{ "timestampSec": 0.5, "jpegBase64": "..." }] }`
  - Runs configurable keyframe sampling or container-stream fallback.
- **`POST /api/forensic/analyze-audio`**
  - Body: `{ "storageKey": "...", "expectedSha256": "...", "clientPcmSamples": [...], "clientSampleRate": 16000, "clientDurationSec": 3.2 }`
  - Runs 24-band Mel spectrogram & spectral flatness forensics without speaker identity attribution.
- **`POST /api/forensic/analyze-multimodal`**
  - Body: `{ "storageKey": "...", "expectedSha256": "...", "audioStorageKey"?: "...", "audioExpectedSha256"?: "...", "sampledFrames"?: [...], "clientPcmSamples"?: [...] }`
  - Returns independent video & audio branches plus advisory cross-modal temporal alignment.
- **`POST /api/forensic/compare-media`**
  - Body: `{ "hashA": "...", "hashB": "...", "sha256A": "...", "sha256B": "..." }`
  - Returns exact cryptographic match status, 64-bit `dHash` Hamming distance, and similarity percentage.
- **`GET /api/forensic/benchmark-suite`**
  - Returns live runtime host memory, registered model configurations, dataset evaluation statuses, and ablation protocol checklist.

---

### 4. Grounded AI Forensic Assistant & API Keys

- **`POST /api/assistant/query`**
  - Body: `{ "question": "...", "contextRecords": { "cases": [...], "evidence": [...], "analyses": [...] } }`
  - Proxies grounded prompt to `gemini-4-hydrogen` via server-side `GEMINI_API_KEY`.
- **`POST /api/keys/generate`**
  - Body: `{ "label": "..." }`
  - Generates a `tl_live_*` token, returning `plaintextKeyOnce`, `keyPrefix`, and `keySha256` (only the prefix and SHA-256 digest are stored).
