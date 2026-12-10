import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  BLUEPRINT_LIMITS,
  type AnalysisRecord,
  type ApiKeyRecord,
  type AuditLog,
  type CalibratedPrediction,
  type CasePriority,
  type CaseStatus,
  type ChainOfCustodyEvent,
  type EngineModule,
  type EvidenceItem,
  type IngestEvidenceReceipt,
  type InvestigationCase,
  type Organization,
  type SignalContribution,
  type UserPublicProfile,
} from '../types/forensics';

const BOOTSTRAPPED_ADMIN_EMAIL = 'sanaullahbarakxai@gmail.com';

function makeSafeId(prefix: string): string {
  const raw = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  return `${prefix}_${raw}`;
}

export async function bootstrapUserWorkspace(user: User): Promise<{
  profile: UserPublicProfile;
  organization: Organization;
}> {
  const userPath = `users/${user.uid}`;
  let existingProfileSnap;
  try {
    existingProfileSnap = await getDoc(doc(db, 'users', user.uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  const existingProfile = existingProfileSnap.exists()
    ? (existingProfileSnap.data() as UserPublicProfile)
    : null;

  const safeUid = String(user.uid ?? '').trim();

  if (existingProfile && typeof existingProfile.organizationId === 'string' && existingProfile.organizationId) {
    const orgPath = `organizations/${existingProfile.organizationId}`;
    try {
      const orgSnap = await getDoc(doc(db, 'organizations', existingProfile.organizationId));
      if (orgSnap.exists()) {
        return { profile: existingProfile, organization: orgSnap.data() as Organization };
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, orgPath);
    }
  }

  const orgId = existingProfile?.organizationId ?? `org_${safeUid.slice(0, 20)}`;
  const isBootstrappedAdmin =
    Boolean(user.emailVerified) && String(user.email ?? '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;
  const assignedRole = existingProfile?.role ?? (isBootstrappedAdmin ? 'admin' : 'analyst');
  const displayName =
    existingProfile?.displayName ??
    String(user.displayName || String(user.email ?? '').split('@')[0] || 'Analyst')
      .trim()
      .slice(0, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX);

  const profilePayload: UserPublicProfile = existingProfile ?? {
    uid: safeUid,
    displayName,
    role: assignedRole,
    organizationId: orgId,
    status: 'active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const orgPayload: Organization = {
    orgId,
    name: `${displayName} Forensics Lab`.slice(0, BLUEPRINT_LIMITS.ORG_NAME_MAX),
    ownerId: safeUid,
    planTier: 'starter',
    monthlyQuota: 250,
    usedThisMonth: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  if (!existingProfile) {
    batch.set(doc(db, 'users', safeUid), profilePayload);
    batch.set(doc(db, 'users', safeUid, 'private', 'info'), {
      uid: safeUid,
      email: String(user.email || 'unknown@local').slice(0, 254),
      createdAt: serverTimestamp(),
    });
  }
  batch.set(doc(db, 'organizations', orgId), orgPayload);
  batch.set(doc(db, 'organizations', orgId, 'members', user.uid), {
    uid: user.uid,
    orgRole: isBootstrappedAdmin ? 'admin' : 'analyst',
    joinedAt: serverTimestamp(),
  });

  const logId = makeSafeId('log');
  batch.set(doc(db, 'auditLogs', logId), {
    logId,
    actorId: user.uid,
    organizationId: orgId,
    action: 'WORKSPACE_PROVISIONED',
    resourceType: 'organization',
    resourceId: orgId,
    outcome: 'success',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }

  return { profile: profilePayload, organization: orgPayload };
}

export async function listUserCases(uid: string, isAdmin: boolean): Promise<InvestigationCase[]> {
  const path = 'cases';
  try {
    const q = isAdmin
      ? query(collection(db, path), orderBy('createdAt', 'desc'), limit(50))
      : query(collection(db, path), where('ownerId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as InvestigationCase);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createInvestigationCase(params: {
  uid: string;
  organizationId: string;
  title: string;
  description: string;
  priority: CasePriority;
}): Promise<InvestigationCase> {
  const trimmedTitle = params.title.trim();
  const trimmedDesc = params.description.trim();

  if (
    trimmedTitle.length < BLUEPRINT_LIMITS.CASE_TITLE_MIN ||
    trimmedTitle.length > BLUEPRINT_LIMITS.CASE_TITLE_MAX
  ) {
    throw new Error(
      `Case title must be between ${BLUEPRINT_LIMITS.CASE_TITLE_MIN} and ${BLUEPRINT_LIMITS.CASE_TITLE_MAX} characters.`
    );
  }
  if (trimmedDesc.length > BLUEPRINT_LIMITS.CASE_DESC_MAX) {
    throw new Error(`Description cannot exceed ${BLUEPRINT_LIMITS.CASE_DESC_MAX} characters.`);
  }

  const caseId = makeSafeId('case');
  const shortSuffix = caseId.slice(-6).toUpperCase();
  const caseCode = `CASE-${new Date().getUTCFullYear()}-${shortSuffix}`;

  const payload: InvestigationCase = {
    caseId,
    caseCode,
    title: trimmedTitle,
    ...(trimmedDesc ? { description: trimmedDesc } : {}),
    organizationId: params.organizationId,
    ownerId: params.uid,
    status: 'open',
    priority: params.priority,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'cases', caseId), payload);

  const logId = makeSafeId('log');
  batch.set(doc(db, 'auditLogs', logId), {
    logId,
    actorId: params.uid,
    organizationId: params.organizationId,
    action: 'CASE_CREATED',
    resourceType: 'case',
    resourceId: caseId,
    outcome: 'success',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `cases/${caseId}`);
  }
}

export async function updateInvestigationCaseStatus(params: {
  caseId: string;
  status: CaseStatus;
}): Promise<void> {
  const path = `cases/${params.caseId}`;
  try {
    await updateDoc(doc(db, 'cases', params.caseId), {
      status: params.status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function listUserEvidence(uid: string, isAdmin: boolean): Promise<EvidenceItem[]> {
  const path = 'evidence';
  try {
    const q = isAdmin
      ? query(collection(db, path), orderBy('createdAt', 'desc'), limit(50))
      : query(collection(db, path), where('ownerId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as EvidenceItem);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function persistIngestedEvidence(params: {
  uid: string;
  receipt: IngestEvidenceReceipt;
  perceptualHash?: string;
}): Promise<{ evidence: EvidenceItem; initialEvent: ChainOfCustodyEvent }> {
  const evidenceId = makeSafeId('evd');
  const evidenceCode = `EVD-${evidenceId.slice(-8).toUpperCase()}`;

  const safeFilename = String(params.receipt?.originalFilename ?? 'evidence_upload').slice(
    0,
    BLUEPRINT_LIMITS.FILENAME_MAX
  );

  const evidencePayload: EvidenceItem = {
    evidenceId,
    evidenceCode,
    caseId: params.receipt.caseId,
    organizationId: params.receipt.organizationId,
    ownerId: params.uid,
    originalFilename: safeFilename,
    sanitizedStorageKey: params.receipt.sanitizedStorageKey,
    mediaType: params.receipt.mediaType,
    mimeType: params.receipt.mimeType,
    byteSize: params.receipt.byteSize,
    sha256Hash: params.receipt.sha256Hash,
    ...(params.perceptualHash ? { perceptualHash: String(params.perceptualHash).slice(0, 128) } : {}),
    integrityStatus: 'verified',
    createdAt: serverTimestamp(),
  };

  const eventId = makeSafeId('cust');
  const custodyPayload: ChainOfCustodyEvent = {
    eventId,
    evidenceId,
    actorId: params.uid,
    action: 'INGESTED',
    details: `Original media bytes preserved read-only (${params.receipt.byteSize} bytes, ${params.receipt.mimeType}).`,
    sha256AtEvent: params.receipt.sha256Hash,
    createdAt: serverTimestamp(),
  };

  const logId = makeSafeId('log');
  const batch = writeBatch(db);
  batch.set(doc(db, 'evidence', evidenceId), evidencePayload);
  batch.set(doc(db, 'evidence', evidenceId, 'custodyEvents', eventId), custodyPayload);
  batch.set(doc(db, 'auditLogs', logId), {
    logId,
    actorId: params.uid,
    organizationId: params.receipt.organizationId,
    action: 'EVIDENCE_INGESTED',
    resourceType: 'evidence',
    resourceId: evidenceId,
    outcome: 'success',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return { evidence: evidencePayload, initialEvent: custodyPayload };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `evidence/${evidenceId}`);
  }
}

export async function updateEvidencePerceptualHash(params: {
  evidenceId: string;
  perceptualHash: string;
}): Promise<void> {
  const path = `evidence/${params.evidenceId}`;
  try {
    await updateDoc(doc(db, 'evidence', params.evidenceId), {
      perceptualHash: String(params.perceptualHash ?? '0000000000000000').slice(0, 128),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function persistForensicAnalysis(params: {
  uid: string;
  evidence: EvidenceItem;
  engineModule: EngineModule;
  modelVersion: string;
  modelStatus: 'baseline' | 'pretrained' | 'calibrated';
  calibration: CalibratedPrediction;
  summary: string;
  limitations: string;
  inferenceTimeMs: number;
  signals: SignalContribution[];
}): Promise<AnalysisRecord> {
  const analysisId = makeSafeId('ana');
  const payload: AnalysisRecord = {
    analysisId,
    evidenceId: params.evidence.evidenceId,
    caseId: params.evidence.caseId,
    organizationId: params.evidence.organizationId,
    ownerId: params.uid,
    engineModule: params.engineModule,
    modelVersion: String(params.modelVersion ?? 'TruthLens-Baseline').slice(0, 64),
    modelStatus: params.modelStatus,
    status: 'completed',
    authenticityScore: params.calibration.calibratedScore,
    calibratedConfidence: params.calibration.calibratedConfidence,
    uncertaintyMargin: params.calibration.uncertaintyMargin,
    verdictLabel: params.calibration.verdictLabel,
    limitations: String(params.limitations ?? '').slice(0, 1000),
    summary: String(params.summary ?? '').slice(0, 1500),
    inferenceTimeMs: Math.max(0, Number(params.inferenceTimeMs ?? 0)),
    createdAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'analyses', analysisId), payload);

  const artifactId = 'primary';
  const safeSignals = Array.isArray(params.signals) ? params.signals : [];
  batch.set(doc(db, 'analyses', analysisId, 'artifacts', artifactId), {
    artifactId,
    analysisId,
    ownerId: params.uid,
    signalList: safeSignals
      .slice(0, 16)
      .map((s) =>
        `${String(s?.signal ?? 'Signal')}: ${Number(s?.value ?? 0)} (w=${Number(s?.weight ?? 0)}) — ${String(s?.interpretation ?? '')}`.slice(
          0,
          240
        )
      ),
    createdAt: serverTimestamp(),
  });

  const custodyId = makeSafeId('cust');
  batch.set(doc(db, 'evidence', params.evidence.evidenceId, 'custodyEvents', custodyId), {
    eventId: custodyId,
    evidenceId: params.evidence.evidenceId,
    actorId: params.uid,
    action: 'ANALYZED',
    details: `${params.engineModule.toUpperCase()} engine (${params.modelVersion}) completed in ${params.inferenceTimeMs}ms.`,
    sha256AtEvent: params.evidence.sha256Hash,
    createdAt: serverTimestamp(),
  });

  const logId = makeSafeId('log');
  batch.set(doc(db, 'auditLogs', logId), {
    logId,
    actorId: params.uid,
    organizationId: params.evidence.organizationId,
    action: `ANALYSIS_${params.engineModule.toUpperCase()}`,
    resourceType: 'analysis',
    resourceId: analysisId,
    outcome: 'success',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `analyses/${analysisId}`);
  }
}

export async function listUserAnalyses(uid: string, isAdmin: boolean): Promise<AnalysisRecord[]> {
  const path = 'analyses';
  try {
    const q = isAdmin
      ? query(collection(db, path), orderBy('createdAt', 'desc'), limit(50))
      : query(collection(db, path), where('ownerId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as AnalysisRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function recordCustodyVerificationEvent(params: {
  uid: string;
  organizationId: string;
  evidenceId: string;
  verified: boolean;
  sha256AtEvent: string;
}): Promise<void> {
  const eventId = makeSafeId('cust');
  const logId = makeSafeId('log');
  const batch = writeBatch(db);

  batch.set(doc(db, 'evidence', params.evidenceId, 'custodyEvents', eventId), {
    eventId,
    evidenceId: params.evidenceId,
    actorId: params.uid,
    action: 'HASH_VERIFIED',
    details: params.verified
      ? 'SHA-256 integrity re-verification matched vault digest.'
      : 'WARNING: SHA-256 mismatch detected during integrity check.',
    sha256AtEvent: params.sha256AtEvent,
    createdAt: serverTimestamp(),
  });

  batch.set(doc(db, 'auditLogs', logId), {
    logId,
    actorId: params.uid,
    organizationId: params.organizationId,
    action: 'EVIDENCE_HASH_VERIFIED',
    resourceType: 'evidence',
    resourceId: params.evidenceId,
    outcome: params.verified ? 'success' : 'error',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `evidence/${params.evidenceId}/custodyEvents/${eventId}`
    );
  }
}

export async function recordReportExportEvent(params: {
  uid: string;
  evidence: EvidenceItem;
  format: 'PDF' | 'JSON';
}): Promise<void> {
  const eventId = makeSafeId('cust');
  const logId = makeSafeId('log');
  const batch = writeBatch(db);

  batch.set(doc(db, 'evidence', params.evidence.evidenceId, 'custodyEvents', eventId), {
    eventId,
    evidenceId: params.evidence.evidenceId,
    actorId: params.uid,
    action: 'REPORT_EXPORTED',
    details: `Structured ${params.format} forensic investigation report exported.`,
    sha256AtEvent: params.evidence.sha256Hash,
    createdAt: serverTimestamp(),
  });

  batch.set(doc(db, 'auditLogs', logId), {
    logId,
    actorId: params.uid,
    organizationId: params.evidence.organizationId,
    action: `REPORT_EXPORT_${params.format}`,
    resourceType: 'report',
    resourceId: params.evidence.evidenceId,
    outcome: 'success',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `evidence/${params.evidence.evidenceId}/custodyEvents/${eventId}`
    );
  }
}

export async function listCustodyEvents(evidenceId: string): Promise<ChainOfCustodyEvent[]> {
  const path = `evidence/${evidenceId}/custodyEvents`;
  try {
    const q = query(collection(db, 'evidence', evidenceId, 'custodyEvents'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ChainOfCustodyEvent);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listUserAuditLogs(uid: string, isAdmin: boolean): Promise<AuditLog[]> {
  const path = 'auditLogs';
  try {
    const q = isAdmin
      ? query(collection(db, path), orderBy('createdAt', 'desc'), limit(30))
      : query(collection(db, path), where('actorId', '==', uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as AuditLog);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listApiKeys(uid: string, isAdmin: boolean): Promise<ApiKeyRecord[]> {
  const path = 'apiKeys';
  try {
    const q = isAdmin
      ? query(collection(db, path), orderBy('createdAt', 'desc'), limit(25))
      : query(collection(db, path), where('ownerId', '==', uid), limit(25));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ApiKeyRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function persistApiKeyRecord(params: {
  uid: string;
  organizationId: string;
  label: string;
  keyPrefix: string;
  keySha256: string;
}): Promise<ApiKeyRecord> {
  const keyId = makeSafeId('key');
  const payload: ApiKeyRecord = {
    keyId,
    organizationId: params.organizationId,
    ownerId: params.uid,
    label: String(params.label ?? 'API Key').slice(0, 80),
    keyPrefix: String(params.keyPrefix ?? 'tl_live_'),
    keySha256: String(params.keySha256 ?? ''),
    status: 'active',
    createdAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'apiKeys', keyId), payload);
    await batch.commit();
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `apiKeys/${keyId}`);
  }
}

export async function revokeApiKeyRecord(keyId: string): Promise<void> {
  const path = `apiKeys/${keyId}`;
  try {
    await updateDoc(doc(db, 'apiKeys', keyId), { status: 'revoked' });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
