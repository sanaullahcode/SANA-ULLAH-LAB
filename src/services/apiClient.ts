import { auth } from '../firebase';
import type {
  AnalysisRecord,
  AudioForensicResult,
  BenchmarkSuiteResponse,
  EvidenceItem,
  ImageForensicResult,
  IngestEvidenceReceipt,
  InvestigationCase,
  MediaComparisonResult,
  MultimodalForensicResult,
  SystemCapabilitiesResponse,
  VideoForensicResult,
} from '../types/forensics';

const MAX_PROXY_UPLOAD_BYTES = 31 * 1024 * 1024;

async function getBearerHeaders(json = false, forceRefresh = false): Promise<HeadersInit> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Sign-in required before calling forensic API endpoints.');
  }
  const idToken = await currentUser.getIdToken(forceRefresh);
  return json
    ? { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' }
    : { Authorization: `Bearer ${idToken}` };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientNetworkError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return (
    err.name === 'TypeError' ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('load failed')
  );
}

async function parseJsonResponse<T>(res: Response, fallbackError: string): Promise<T> {
  const contentType = res.headers.get('content-type') ?? '';
  const isJson = contentType.toLowerCase().includes('application/json');

  if (!isJson) {
    if (res.status === 413) {
      throw new Error('Uploaded media exceeds the 31 MB server transfer limit.');
    }
    throw new Error(
      `Forensic API service returned an unexpected non-JSON response (HTTP ${res.status}). Please retry in a moment.`
    );
  }

  let payload: unknown;
  try {
    payload = await res.json();
  } catch {
    throw new Error(fallbackError);
  }

  if (!res.ok) {
    const errMsg =
      payload && typeof payload === 'object' && 'error' in payload && typeof (payload as { error?: unknown }).error === 'string'
        ? (payload as { error: string }).error
        : fallbackError;
    throw new Error(errMsg);
  }

  if (!payload || typeof payload !== 'object') {
    throw new Error(fallbackError);
  }

  return payload as T;
}

async function fetchWithRetry<T>(
  url: string,
  buildInit: (forceRefreshToken: boolean) => Promise<RequestInit>,
  fallbackError: string
): Promise<T> {
  let lastError: unknown = null;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const init = await buildInit(attempt > 0);
      const res = await fetch(url, init);
      const contentType = (res.headers.get('content-type') ?? '').toLowerCase();

      // Retry transient proxy/warmup HTML or 502/503/504 responses
      if (
        attempt < 2 &&
        (res.status === 502 || res.status === 503 || res.status === 504 || (!contentType.includes('application/json') && res.ok))
      ) {
        await delay(450 * (attempt + 1));
        continue;
      }

      return await parseJsonResponse<T>(res, fallbackError);
    } catch (err) {
      lastError = err;
      if (attempt < 2 && isTransientNetworkError(err)) {
        await delay(450 * (attempt + 1));
        continue;
      }
      if (isTransientNetworkError(err)) {
        throw new Error(
          'Unable to reach the forensic backend service. Please check your connection or retry in a few seconds.'
        );
      }
      throw err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error(fallbackError);
}

async function getJson<T>(url: string, fallbackError: string): Promise<T> {
  return fetchWithRetry<T>(
    url,
    async (forceRefresh) => ({
      method: 'GET',
      headers: await getBearerHeaders(false, forceRefresh),
    }),
    fallbackError
  );
}

async function postJson<T>(url: string, body: unknown, fallbackError = 'Forensic request failed.'): Promise<T> {
  const serialized = JSON.stringify(body);
  return fetchWithRetry<T>(
    url,
    async (forceRefresh) => ({
      method: 'POST',
      headers: await getBearerHeaders(true, forceRefresh),
      body: serialized,
    }),
    fallbackError
  );
}

export async function fetchSystemCapabilities(): Promise<SystemCapabilitiesResponse> {
  return getJson<SystemCapabilitiesResponse>(
    '/api/system/capabilities',
    'Failed to load system capabilities.'
  );
}

export async function ingestEvidenceFile(params: {
  organizationId: string;
  caseId: string;
  file: File;
}): Promise<IngestEvidenceReceipt> {
  if (params.file.size > MAX_PROXY_UPLOAD_BYTES) {
    throw new Error(
      `File "${params.file.name}" (${(params.file.size / (1024 * 1024)).toFixed(1)} MB) exceeds the 31 MB upload limit.`
    );
  }

  const receipt = await fetchWithRetry<IngestEvidenceReceipt>(
    '/api/evidence/ingest',
    async (forceRefresh) => {
      const headers = await getBearerHeaders(false, forceRefresh);
      const formData = new FormData();
      formData.append('organizationId', params.organizationId);
      formData.append('caseId', params.caseId);
      formData.append('file', params.file);
      return {
        method: 'POST',
        headers,
        body: formData,
      };
    },
    'Evidence ingestion failed.'
  );

  if (
    typeof receipt.originalFilename !== 'string' ||
    typeof receipt.sha256Hash !== 'string' ||
    typeof receipt.sanitizedStorageKey !== 'string'
  ) {
    throw new Error('Server returned an incomplete evidence ingestion receipt.');
  }

  return receipt;
}

export async function verifyEvidenceIntegrity(params: {
  storageKey: string;
  expectedSha256: string;
}): Promise<{
  verified: boolean;
  computedSha256: string;
  expectedSha256: string;
  checkedAt: string;
  notice: string;
}> {
  return postJson('/api/evidence/verify-integrity', params, 'Integrity verification failed.');
}

export async function runImageAnalysis(params: {
  storageKey: string;
  expectedSha256: string;
}): Promise<ImageForensicResult> {
  const res = await postJson<ImageForensicResult>(
    '/api/forensic/analyze-image',
    params,
    'Image forensic analysis failed.'
  );
  if (!res.calibration || typeof res.modelVersion !== 'string') {
    throw new Error('Image forensic service returned an incomplete assessment payload.');
  }
  return res;
}

export async function runVideoAnalysis(params: {
  storageKey: string;
  expectedSha256: string;
  maxFrames: number;
  sampledFrames?: { timestampSec: number; jpegBase64: string }[];
}): Promise<VideoForensicResult> {
  const res = await postJson<VideoForensicResult>(
    '/api/forensic/analyze-video',
    params,
    'Video forensic analysis failed.'
  );
  if (!res.calibration || typeof res.modelVersion !== 'string') {
    throw new Error('Video forensic service returned an incomplete assessment payload.');
  }
  return res;
}

export async function runAudioAnalysis(params: {
  storageKey: string;
  expectedSha256: string;
  clientPcmSamples?: number[];
  clientSampleRate?: number;
  clientDurationSec?: number;
}): Promise<AudioForensicResult> {
  const res = await postJson<AudioForensicResult>(
    '/api/forensic/analyze-audio',
    params,
    'Audio forensic analysis failed.'
  );
  if (!res.calibration || typeof res.modelVersion !== 'string') {
    throw new Error('Audio forensic service returned an incomplete assessment payload.');
  }
  return res;
}

export async function runMultimodalAnalysis(params: {
  storageKey: string;
  expectedSha256: string;
  audioStorageKey?: string;
  audioExpectedSha256?: string;
  sampledFrames?: { timestampSec: number; jpegBase64: string }[];
  clientPcmSamples?: number[];
  clientSampleRate?: number;
  clientDurationSec?: number;
}): Promise<MultimodalForensicResult> {
  const res = await postJson<MultimodalForensicResult>(
    '/api/forensic/analyze-multimodal',
    params,
    'Multimodal forensic analysis failed.'
  );
  if (!res.calibration || typeof res.modelVersion !== 'string') {
    throw new Error('Multimodal forensic service returned an incomplete assessment payload.');
  }
  return res;
}

export async function compareMediaFingerprints(params: {
  hashA: string;
  hashB: string;
  sha256A: string;
  sha256B: string;
}): Promise<MediaComparisonResult> {
  return postJson('/api/forensic/compare-media', params, 'Media fingerprint comparison failed.');
}

export async function fetchBenchmarkSuite(): Promise<BenchmarkSuiteResponse> {
  return getJson<BenchmarkSuiteResponse>(
    '/api/forensic/benchmark-suite',
    'Failed to load model evaluation suite.'
  );
}

export async function queryForensicAssistant(params: {
  question: string;
  cases: InvestigationCase[];
  evidence: EvidenceItem[];
  analyses: AnalysisRecord[];
}): Promise<{
  answer: string;
  groundedEvidenceCount: number;
  groundedAnalysisCount: number;
  generatedAt: string;
}> {
  return postJson(
    '/api/assistant/query',
    {
      question: params.question,
      contextRecords: {
        cases: (params.cases ?? []).slice(0, 20).map((c) => ({
          caseCode: String(c.caseCode ?? ''),
          title: String(c.title ?? ''),
          status: String(c.status ?? 'open'),
          priority: String(c.priority ?? 'medium'),
        })),
        evidence: (params.evidence ?? []).slice(0, 30).map((e) => ({
          evidenceCode: String(e.evidenceCode ?? ''),
          caseId: String(e.caseId ?? ''),
          originalFilename: String(e.originalFilename ?? ''),
          mediaType: String(e.mediaType ?? 'image'),
          mimeType: String(e.mimeType ?? 'application/octet-stream'),
          byteSize: Number(e.byteSize ?? 0),
          sha256Hash: String(e.sha256Hash ?? ''),
          integrityStatus: String(e.integrityStatus ?? 'verified'),
        })),
        analyses: (params.analyses ?? []).slice(0, 30).map((a) => ({
          analysisId: String(a.analysisId ?? ''),
          evidenceId: String(a.evidenceId ?? ''),
          engineModule: String(a.engineModule ?? ''),
          modelVersion: String(a.modelVersion ?? ''),
          modelStatus: String(a.modelStatus ?? 'baseline'),
          authenticityScore: Number(a.authenticityScore ?? 0),
          calibratedConfidence: Number(a.calibratedConfidence ?? 0),
          uncertaintyMargin: Number(a.uncertaintyMargin ?? 0),
          verdictLabel: String(a.verdictLabel ?? 'inconclusive'),
          summary: String(a.summary ?? ''),
          limitations: String(a.limitations ?? ''),
        })),
      },
    },
    'AI Forensic Assistant request failed.'
  );
}

export async function generateTenantApiKey(label: string): Promise<{
  label: string;
  plaintextKeyOnce: string;
  keyPrefix: string;
  keySha256: string;
  notice: string;
}> {
  const res = await postJson<{
    label: string;
    plaintextKeyOnce: string;
    keyPrefix: string;
    keySha256: string;
    notice: string;
  }>('/api/keys/generate', { label }, 'Failed to generate API key.');

  if (typeof res.label !== 'string' || typeof res.keySha256 !== 'string' || typeof res.plaintextKeyOnce !== 'string') {
    throw new Error('Server returned an incomplete API key response.');
  }
  return res;
}

