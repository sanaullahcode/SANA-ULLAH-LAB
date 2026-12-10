export type UserRole = 'analyst' | 'investigator' | 'admin';
export type UserStatus = 'active' | 'suspended';
export type PlanTier = 'starter' | 'research' | 'enterprise';
export type CaseStatus = 'open' | 'in_review' | 'closed';
export type CasePriority = 'low' | 'medium' | 'high' | 'critical';
export type MediaType = 'image' | 'video' | 'audio';
export type IntegrityStatus = 'verified' | 'unverified';
export type CustodyAction = 'INGESTED' | 'HASH_VERIFIED' | 'ANALYZED' | 'REPORT_EXPORTED' | 'ACCESSED';
export type VerdictLabel = 'low_risk' | 'inconclusive' | 'elevated_risk' | 'high_risk';
export type EngineModule = 'image' | 'video' | 'audio' | 'multimodal';

export const BLUEPRINT_LIMITS = {
  ID_REGEX: /^[a-zA-Z0-9_-]+$/,
  CASE_CODE_REGEX: /^CASE-[A-Z0-9-]+$/,
  EVD_CODE_REGEX: /^EVD-[A-Z0-9-]+$/,
  SHA256_REGEX: /^[a-f0-9]{64}$/,
  DISPLAY_NAME_MAX: 100,
  ORG_NAME_MAX: 120,
  CASE_TITLE_MIN: 3,
  CASE_TITLE_MAX: 160,
  CASE_DESC_MAX: 2000,
  FILENAME_MAX: 255,
  CUSTODY_DETAILS_MAX: 500,
} as const;

export interface UserPublicProfile {
  uid: string;
  displayName: string;
  role: UserRole;
  organizationId: string;
  status: UserStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Organization {
  orgId: string;
  name: string;
  ownerId: string;
  planTier: PlanTier;
  monthlyQuota: number;
  usedThisMonth: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface InvestigationCase {
  caseId: string;
  caseCode: string;
  title: string;
  description?: string;
  organizationId: string;
  ownerId: string;
  status: CaseStatus;
  priority: CasePriority;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface EvidenceItem {
  evidenceId: string;
  evidenceCode: string;
  caseId: string;
  organizationId: string;
  ownerId: string;
  originalFilename: string;
  sanitizedStorageKey: string;
  mediaType: MediaType;
  mimeType: string;
  byteSize: number;
  sha256Hash: string;
  perceptualHash?: string;
  integrityStatus: IntegrityStatus;
  createdAt?: unknown;
}

export interface ChainOfCustodyEvent {
  eventId: string;
  evidenceId: string;
  actorId: string;
  action: CustodyAction;
  details: string;
  sha256AtEvent: string;
  createdAt?: unknown;
}

export interface AnalysisRecord {
  analysisId: string;
  evidenceId: string;
  caseId: string;
  organizationId: string;
  ownerId: string;
  engineModule: EngineModule;
  modelVersion: string;
  modelStatus: 'baseline' | 'pretrained' | 'calibrated';
  status: 'queued' | 'completed' | 'failed';
  authenticityScore: number;
  calibratedConfidence: number;
  uncertaintyMargin: number;
  verdictLabel: VerdictLabel;
  limitations: string;
  summary?: string;
  inferenceTimeMs?: number;
  createdAt?: unknown;
}

export interface ApiKeyRecord {
  keyId: string;
  organizationId: string;
  ownerId: string;
  label: string;
  keyPrefix: string;
  keySha256: string;
  status: 'active' | 'revoked';
  createdAt?: unknown;
}

export interface AuditLog {
  logId: string;
  actorId: string;
  organizationId: string;
  action: string;
  resourceType: 'user' | 'organization' | 'case' | 'evidence' | 'analysis' | 'report' | 'system';
  resourceId: string;
  outcome: 'success' | 'denied' | 'error';
  createdAt?: unknown;
}

export interface IngestEvidenceReceipt {
  ingestedAt: string;
  actorUid: string;
  organizationId: string;
  caseId: string;
  originalFilename: string;
  sanitizedStorageKey: string;
  mediaType: MediaType;
  mimeType: string;
  byteSize: number;
  sha256Hash: string;
  integrityStatus: IntegrityStatus;
  notice: string;
}

export interface SystemCapabilitiesResponse {
  platform: string;
  currentPhase: string;
  executionMode: string;
  maxUploadMb: number;
  rateLimitPerMinute: number;
  assistantReady?: boolean;
  authenticatedActorUid: string | null;
  modules: { id: string; name: string; status: string }[];
  epistemicNotice: string;
}

export interface CalibratedPrediction {
  rawScore: number;
  calibratedScore: number;
  calibratedConfidence: number;
  uncertaintyMargin: number;
  verdictLabel: VerdictLabel;
  shannonEntropy: number;
}

export interface SignalContribution {
  signal: string;
  value: number;
  weight: number;
  contribution: number;
  interpretation: string;
}

export interface SuspiciousRegion {
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  intensity: number;
  reason: string;
}

export interface ImageForensicResult {
  engineModule: 'image';
  modelVersion: string;
  modelStatus: 'baseline';
  inferenceTimeMs: number;
  calibration: CalibratedPrediction;
  perceptualDHash: string;
  metadata: {
    format: string;
    width: number;
    height: number;
    hasExif: boolean;
    cameraMake: string | null;
    cameraModel: string | null;
    softwareTag: string | null;
    captureTimestamp: string | null;
    aiOrEditorSoftwareFlag: boolean;
    metadataNotes: string[];
  };
  heatmapGrid: number[][];
  suspiciousRegions: SuspiciousRegion[];
  signals: SignalContribution[];
  summary: string;
  limitations: string;
}

export interface FrameTimelinePoint {
  frameIndex: number;
  timestampSec: number;
  frameScore: number;
  temporalDelta: number;
  dHash: string;
  flagged: boolean;
  note: string;
}

export interface VideoForensicResult {
  engineModule: 'video';
  modelVersion: string;
  modelStatus: 'baseline';
  inferenceTimeMs: number;
  samplingConfig: {
    requestedMaxFrames: number;
    sampledFrameCount: number;
    samplingMode: 'client_decoded_keyframes' | 'container_chunk_fallback';
  };
  container: {
    mimeType: string;
    byteSize: number;
    majorBrand: string | null;
    durationSec: number | null;
    atomBoxes: string[];
    hasAudioTrackHint: boolean;
    hasVideoTrackHint: boolean;
  };
  calibration: CalibratedPrediction;
  frameTimeline: FrameTimelinePoint[];
  suspiciousFrames: FrameTimelinePoint[];
  signals: SignalContribution[];
  summary: string;
  limitations: string;
}

export interface AudioForensicResult {
  engineModule: 'audio';
  modelVersion: string;
  modelStatus: 'baseline';
  inferenceTimeMs: number;
  audioMetadata: {
    mimeType: string;
    sampleRate: number;
    channels: number;
    durationSec: number;
    decodeSource: 'wav_pcm' | 'client_decoded_pcm' | 'container_header_fallback';
  };
  calibration: CalibratedPrediction;
  melSpectrogram: number[][];
  frequencyProfile: { bandHz: string; energy: number }[];
  suspiciousSegments: {
    startSec: number;
    endSec: number;
    anomalyScore: number;
    spectralFlatness: number;
    reason: string;
  }[];
  signals: SignalContribution[];
  summary: string;
  limitations: string;
}

export interface MultimodalForensicResult {
  engineModule: 'multimodal';
  modelVersion: string;
  modelStatus: 'baseline';
  inferenceTimeMs: number;
  independentVideo: VideoForensicResult;
  independentAudio: AudioForensicResult;
  crossModalAlignment: {
    estimatedSyncOffsetMs: number;
    temporalCorrelation: number;
    syncDriftDetected: boolean;
    syncAdvisory: string;
  };
  calibration: CalibratedPrediction;
  signals: SignalContribution[];
  summary: string;
  limitations: string;
}

export interface MediaComparisonResult {
  exactByteDuplicate: boolean;
  hammingDistance: number;
  similarityPct: number;
  relationship: 'exact_duplicate' | 'near_duplicate' | 'visually_related' | 'distinct';
  notice: string;
}

export interface BenchmarkSuiteResponse {
  runtimeHost: {
    executionMode: string;
    heapUsedMb: number;
    rssMb: number;
  };
  models: {
    id: string;
    name: string;
    modality: string;
    architecture: string;
    status: string;
    researchTarget: string;
    datasetProtocol: string;
    benchmarkStatus: string;
  }[];
  ablationChecklist: { study: string; status: string }[];
}
