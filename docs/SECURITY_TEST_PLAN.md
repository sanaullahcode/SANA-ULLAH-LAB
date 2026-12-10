# Security & Verification Test Plan
## TruthLens AI

### 1. Security Threat Model & Controls

| Threat Vector | Implemented Safeguard | Verification Coverage |
| --- | --- | --- |
| **Unauthenticated API Access** | `requireFirebaseAuth` verifies Firebase ID tokens via `firebase-admin/auth` on all `/api/*` routes (except `/api/health`). | `tests/apiFoundation.test.ts` confirms `401` on missing Bearer token. |
| **Disguised File / Polyglot Upload** | `detectMediaByMagicBytes` inspects binary headers before saving; MIME extension spoofing is rejected with HTTP `415`. | `tests/apiFoundation.test.ts` uploads HTML disguised as `.png` and asserts `415`. |
| **Path Traversal & Evidence Overwrite** | `resolveConfinedVaultPath` enforces strict UUID regex & normalized root prefix; `writeImmutableEvidenceFile` uses exclusive create `'wx'` and `0o444` mode. | `tests/securityAndHashing.test.ts` verifies path traversal rejection and immutable storage keys. |
| **Cross-Tenant Data Access** | `firestore.rules` validates membership (`organizations/{orgId}/members/{uid}`) and enforces immutability on `custodyEvents` and `auditLogs`. | `npm run lint:rules` (`@firebase/eslint-plugin-security-rules`) passes cleanly. |
| **API Key Leakage** | `/api/keys/generate` returns plaintext token once while persisting only `keyPrefix` and `keySha256` in Firestore. | `tests/forensicEngines.test.ts` verifies digest equality against generated secret. |
| **Hallucinated AI / Metric Fabrication** | Assistant prompt binds strictly to verified JSON records; benchmark route reports pending dataset runs honestly. | `tests/forensicEngines.test.ts` verifies baseline status and policy disclosures. |

### 2. Automated Verification Commands

```bash
npm run lint          # TypeScript static type validation
npm run lint:rules    # Firebase Firestore security rules static check
npm test              # Vitest unit & HTTP API integration suites
npm run build         # Production Vite bundle verification
```
