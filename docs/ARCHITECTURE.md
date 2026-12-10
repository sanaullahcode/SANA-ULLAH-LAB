# System Architecture & Technical Diagrams
## TruthLens AI

### 1. High-Level Architecture
TruthLens AI uses a split-responsibility architecture:
- **Client Console (React 19 + Vite + Tailwind CSS):** Handles Firebase Authentication, real-time Firestore case/evidence state, browser keyframe/Web-Audio PCM extraction, interactive heatmaps/spectrograms, and client-side `jsPDF` report assembly.
- **Forensic Backend (Express + TypeScript):** Verifies Firebase Bearer tokens, validates binary magic bytes, preserves original evidence in a confined read-only vault (`0444`), executes CPU signal/ELA/FFT forensic pipelines, generates SHA-256 hashed API keys, and proxies grounded queries to Gemini (`gemini-4-hydrogen`).
- **Research & Training Pipeline (Python + PyTorch + ONNX):** Houses modular EfficientNet/Xception/ViT, Video Temporal Transformer, Mel-CNN, Cross-Modal Attention Fusion, Grad-CAM, Temperature Scaling, split-leakage validation, and reproducible metric evaluation scripts.

---

### 2. Use Case Diagram

```mermaid
flowchart LR
  Investigator((Investigator / Analyst))
  Admin((Organization Admin))

  subgraph TruthLens Platform
    UC1([Create Investigation Case])
    UC2([Upload & Hash Evidence Vault])
    UC3([Run Image / Video / Audio / Multimodal Forensics])
    UC4([Compare Perceptual & Cryptographic Fingerprints])
    UC5([Query Grounded AI Forensic Assistant])
    UC6([Export PDF / JSON Forensic Report])
    UC7([Manage Org API Keys & RBAC])
  end

  Investigator --> UC1
  Investigator --> UC2
  Investigator --> UC3
  Investigator --> UC4
  Investigator --> UC5
  Investigator --> UC6
  Admin --> UC7
  Admin --> UC1
```

---

### 3. Domain Class Diagram

```mermaid
classDiagram
  class InvestigationCase {
    +string id
    +string caseCode
    +string organizationId
    +string title
    +string status
    +string priority
  }
  class EvidenceRecord {
    +string id
    +string evidenceCode
    +string caseId
    +string sha256Hash
    +string sanitizedStorageKey
    +string mediaType
    +string integrityStatus
  }
  class ForensicAnalysis {
    +string id
    +string evidenceId
    +string engineModule
    +string modelVersion
    +number authenticityScore
    +number calibratedConfidence
    +number uncertaintyMargin
    +string verdictLabel
  }
  class CustodyEvent {
    +string id
    +string evidenceId
    +string action
    +string sha256AtEvent
    +string actorUid
  }
  InvestigationCase "1" --> "*" EvidenceRecord : contains
  EvidenceRecord "1" --> "*" CustodyEvent : tracks
  EvidenceRecord "1" --> "*" ForensicAnalysis : produces
```

---

### 4. Evidence Ingestion & Analysis Sequence Diagram

```mermaid
sequenceDiagram
  actor Analyst
  participant UI as React Console
  participant API as Express Forensic API
  participant Vault as Immutable Disk Vault
  participant DB as Cloud Firestore

  Analyst->>UI: Upload media + select case
  UI->>API: POST /api/evidence/ingest (Bearer ID Token)
  API->>API: Verify Firebase Token & Magic Bytes
  API->>Vault: Write exclusive read-only binary (0444)
  API-->>UI: Return SHA-256, storageKey, metadata
  UI->>DB: Persist EvidenceRecord + INITIAL_INGEST CustodyEvent
  UI->>API: POST /api/forensic/analyze-image (storageKey + expectedSha256)
  API->>Vault: Re-verify SHA-256 before decoding
  API->>API: Run ELA + Laplacian + EXIF + Temperature Calibration
  API-->>UI: Return calibrated result, 16x16 heatmap, signals
  UI->>DB: Save ForensicAnalysis + ANALYZED CustodyEvent
```

---

### 5. Calibration & Verdict Activity Flow

```mermaid
flowchart TD
  A[Raw Forensic Signals] --> B[Weighted Fusion Raw Score]
  B --> C[Temperature Scaling T=1.35]
  C --> D[Compute Shannon Entropy & Degradation Penalty]
  D --> E{Uncertainty >= 0.24 or Score in 0.42..0.58?}
  E -- Yes --> F[Verdict: inconclusive]
  E -- No --> G{Score < 0.42?}
  G -- Yes --> H[Verdict: low_risk]
  G -- No --> I{Score < 0.72?}
  I -- Yes --> J[Verdict: elevated_risk]
  I -- No --> K[Verdict: high_risk]
```

---

### 6. Firestore Entity-Relationship (ER) Model

```mermaid
erDiagram
  ORGANIZATIONS ||--o{ MEMBERS : has
  ORGANIZATIONS ||--o{ CASES : owns
  ORGANIZATIONS ||--o{ API_KEYS : issues
  ORGANIZATIONS ||--o{ AUDIT_LOGS : records
  CASES ||--o{ EVIDENCE : groups
  EVIDENCE ||--o{ CUSTODY_EVENTS : logs
  EVIDENCE ||--o{ ANALYSES : undergoes
  ANALYSES ||--o{ ARTIFACTS : stores
```
