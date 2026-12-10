# Investigator User Manual
## TruthLens AI Console

### 1. Workspace Sign-In & Case Setup
1. Sign in with Google via Firebase Authentication. TruthLens automatically provisions your personal organization workspace and `admin` membership.
2. Open **Case Management** to create an investigation case (e.g., `Case-2026-01`, priority, and description).

### 2. Ingesting & Preserving Digital Evidence
1. Navigate to **Evidence Vault** (or directly to any modality workbench) and select an investigation case.
2. Upload an image (`JPEG`, `PNG`, `WEBP`), video (`MP4`, `MOV`, `WEBM`), or audio (`WAV`, `MP3`, `FLAC`, `OGG`) file.
3. TruthLens validates file magic bytes, computes the cryptographic `SHA-256` hash, saves the read-only binary in the vault, and records an `INITIAL_INGEST` custody event.
4. Click **Verify Integrity** anytime to confirm the stored bytes still match the ingestion `SHA-256` digest. Remember: cryptographic integrity confirms the file has not changed since upload, not whether the original media is authentic.

### 3. Running Forensic Workbenches
- **Image Forensics (Module A):** Inspects EXIF/software metadata, generates a 16×16 Error Level Analysis (ELA) spatial residual heatmap, flags anomalous patches, and computes a 64-bit perceptual `dHash`.
- **Video Intelligence (Module B):** Samples configurable keyframes (`4–16` frames) directly in your browser, evaluates per-frame spatial anomalies and temporal deltas, and charts suspicious timestamps.
- **Audio Authenticity (Module C):** Decodes waveform PCM in browser/server, builds a 24-band Log-Mel spectrogram, measures spectral flatness and bandwidth cutoffs, and flags anomalous windows without performing speaker identification.
- **Multimodal A/V Verification (Module D):** Combines independent video and audio branches with cross-modal temporal alignment. Any detected timing offset is displayed strictly as an advisory note.

### 4. Interpreting Calibrated Results & Exporting Reports
- Always review the **Calibrated Anomaly Score ± Uncertainty Margin**, **Calibrated Confidence** (strictly bounded below 100%), and **Model Limitations & Scope** banner.
- Open **Forensic Reports** to export court/audit-friendly **PDF** or structured **JSON** investigation dossiers.
- Use **Media Comparison** to compare perceptual `dHash` similarity and exact SHA-256 duplicates across vault evidence.
- Use the **AI Forensic Assistant** (requires `GEMINI_API_KEY` in server Secrets) to summarize findings or compare uploaded records.
