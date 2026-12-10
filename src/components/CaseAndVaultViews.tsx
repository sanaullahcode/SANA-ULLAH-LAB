import { useEffect, useState, type FormEvent } from 'react';
import {
  Download,
  FileCheck2,
  FileJson,
  FileText,
  FolderPlus,
  GitCompare,
  HardDrive,
  Search,
  Upload,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  compareMediaFingerprints,
  ingestEvidenceFile,
  verifyEvidenceIntegrity,
} from '../services/apiClient';
import {
  createInvestigationCase,
  listCustodyEvents,
  persistIngestedEvidence,
  recordCustodyVerificationEvent,
  recordReportExportEvent,
  updateInvestigationCaseStatus,
} from '../services/firestoreService';
import { exportPdfForensicReport, exportStructuredJsonReport } from '../services/reportGenerator';
import type {
  AnalysisRecord,
  AuditLog,
  CasePriority,
  CaseStatus,
  ChainOfCustodyEvent,
  EvidenceItem,
  InvestigationCase,
  MediaComparisonResult,
  SystemCapabilitiesResponse,
} from '../types/forensics';

export function DashboardView({
  cases,
  evidenceList,
  analyses,
  auditLogs,
  capabilities,
  onNavigate,
}: {
  cases: InvestigationCase[];
  evidenceList: EvidenceItem[];
  analyses: AnalysisRecord[];
  auditLogs: AuditLog[];
  capabilities: SystemCapabilitiesResponse | null;
  onNavigate: (tab: string) => void;
}) {
  const imageCount = evidenceList.filter((e) => e.mediaType === 'image').length;
  const videoCount = evidenceList.filter((e) => e.mediaType === 'video').length;
  const audioCount = evidenceList.filter((e) => e.mediaType === 'audio').length;
  const suspiciousCount = analyses.filter(
    (a) => a.verdictLabel === 'elevated_risk' || a.verdictLabel === 'high_risk'
  ).length;

  const modalityData = [
    { modality: 'Images', files: imageCount, analyses: analyses.filter((a) => a.engineModule === 'image').length },
    { modality: 'Videos', files: videoCount, analyses: analyses.filter((a) => a.engineModule === 'video').length },
    { modality: 'Audio', files: audioCount, analyses: analyses.filter((a) => a.engineModule === 'audio').length },
    { modality: 'Multimodal', files: videoCount, analyses: analyses.filter((a) => a.engineModule === 'multimodal').length },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-400">Preserved Evidence Files</div>
          <div className="text-2xl font-semibold text-white font-mono tabular-nums mt-1">
            {evidenceList.length}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {imageCount} img · {videoCount} vid · {audioCount} aud
          </div>
        </div>

        <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-400">Completed Analyses</div>
          <div className="text-2xl font-semibold text-cyan-300 font-mono tabular-nums mt-1">
            {analyses.length}
          </div>
          <div className="text-xs text-slate-500 mt-1">Calibrated baseline runs</div>
        </div>

        <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-400">Elevated / High Risk Flags</div>
          <div className="text-2xl font-semibold text-amber-300 font-mono tabular-nums mt-1">
            {suspiciousCount}
          </div>
          <div className="text-xs text-slate-500 mt-1">Requires human investigator review</div>
        </div>

        <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-400">Active Investigation Cases</div>
          <div className="text-2xl font-semibold text-white font-mono tabular-nums mt-1">
            {cases.filter((c) => c.status !== 'closed').length}
          </div>
          <div className="text-xs text-slate-500 mt-1">Total cases: {cases.length}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-[#0D1322] border border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">Modality Ingestion & Analysis Volume</h2>
              <p className="text-xs text-slate-400">Live counts across persisted vault evidence and completed runs</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('image')}
              className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Analyze Media
            </button>
          </div>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={modalityData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                <XAxis dataKey="modality" tick={{ fill: '#94A3B8', fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fill: '#94A3B8', fontSize: 11 }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#070B14',
                    borderColor: '#334155',
                    fontSize: '12px',
                    color: '#F1F5F9',
                  }}
                />
                <Bar dataKey="files" name="Evidence Files" fill="#334155" radius={[3, 3, 0, 0]} />
                <Bar dataKey="analyses" name="Forensic Runs" fill="#06B6D4" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-6 space-y-4">
          <h2 className="text-sm font-semibold text-white">Recent Cases & Activity</h2>
          {cases.length === 0 ? (
            <div className="text-xs text-slate-400 space-y-3">
              <p>No investigation cases created yet.</p>
              <button
                type="button"
                onClick={() => onNavigate('cases')}
                className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 text-xs font-medium cursor-pointer"
              >
                Create First Case
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {(cases ?? []).slice(0, 4).map((c) => (
                <div
                  key={c.caseId}
                  onClick={() => onNavigate('cases')}
                  className="p-3 rounded-lg bg-[#070B14] border border-slate-800 hover:border-slate-700 cursor-pointer"
                >
                  <div className="flex justify-between text-xs">
                    <span className="font-mono text-cyan-300">{c.caseCode}</span>
                    <span className="capitalize text-slate-400">
                      {String(c.status ?? 'open').replace('_', ' ')}
                    </span>
                  </div>
                  <div className="text-xs font-medium text-white truncate mt-1">{c.title}</div>
                </div>
              ))}
            </div>
          )}

          <div className="pt-3 border-t border-slate-800">
            <div className="text-xs text-slate-400 mb-2">Recent Audit Events ({auditLogs.length})</div>
            <div className="space-y-1.5 max-h-32 overflow-y-auto">
              {(auditLogs ?? []).slice(0, 5).map((l) => (
                <div key={l.logId} className="text-[11px] font-mono text-slate-400 truncate">
                  {l.action} · {l.resourceType}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {capabilities && (
        <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-4 text-xs text-slate-400 flex flex-wrap items-center justify-between gap-2">
          <span>{capabilities.epistemicNotice}</span>
          <span className="font-mono text-cyan-300">{capabilities.executionMode}</span>
        </div>
      )}
    </div>
  );
}

export function EvidenceVaultView({
  uid,
  organizationId,
  cases,
  evidenceList,
  onEvidenceAdded,
  onNotify,
}: {
  uid: string;
  organizationId: string;
  cases: InvestigationCase[];
  evidenceList: EvidenceItem[];
  onEvidenceAdded: (ev: EvidenceItem) => void;
  onNotify: (type: 'success' | 'error', message: string) => void;
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCaseId, setSelectedCaseId] = useState(cases[0]?.caseId ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [selectedEvidenceId, setSelectedEvidenceId] = useState(evidenceList[0]?.evidenceId ?? '');
  const effectiveCaseId = selectedCaseId || cases[0]?.caseId || '';
  const effectiveEvidenceId = selectedEvidenceId || evidenceList[0]?.evidenceId || '';
  const [custodyEvents, setCustodyEvents] = useState<ChainOfCustodyEvent[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!effectiveEvidenceId) {
      setCustodyEvents([]);
      return;
    }
    let active = true;
    listCustodyEvents(effectiveEvidenceId)
      .then((evts) => {
        if (active) setCustodyEvents(evts);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [effectiveEvidenceId]);

  const filtered = evidenceList.filter((ev) => {
    const q = searchQuery.toLowerCase();
    return (
      !q ||
      ev.evidenceCode.toLowerCase().includes(q) ||
      ev.originalFilename.toLowerCase().includes(q) ||
      ev.sha256Hash.toLowerCase().includes(q)
    );
  });

  const handleIngest = async (e: FormEvent) => {
    e.preventDefault();
    if (!effectiveCaseId || !file) return;
    setBusy(true);
    try {
      const receipt = await ingestEvidenceFile({ organizationId, caseId: effectiveCaseId, file });
      const { evidence } = await persistIngestedEvidence({ uid, receipt });
      onEvidenceAdded(evidence);
      setSelectedEvidenceId(evidence.evidenceId);
      setFile(null);
      onNotify('success', `Preserved ${evidence.evidenceCode} read-only in Evidence Vault.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Vault ingestion failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async (ev: EvidenceItem) => {
    setBusy(true);
    try {
      const res = await verifyEvidenceIntegrity({
        storageKey: ev.sanitizedStorageKey,
        expectedSha256: ev.sha256Hash,
      });
      await recordCustodyVerificationEvent({
        uid,
        organizationId: ev.organizationId,
        evidenceId: ev.evidenceId,
        verified: res.verified,
        sha256AtEvent: res.computedSha256,
      });
      const updated = await listCustodyEvents(ev.evidenceId);
      setCustodyEvents(updated);
      onNotify(res.verified ? 'success' : 'error', `${ev.evidenceCode}: ${res.notice}`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <HardDrive className="w-5 h-5 text-cyan-400" />
          <h2 className="text-base font-semibold text-white">Module F: Immutable Evidence Vault</h2>
        </div>

        <form onSubmit={handleIngest} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-center">
          <select
            value={effectiveCaseId}
            onChange={(e) => setSelectedCaseId(e.target.value)}
            className="px-3 py-2 rounded-lg bg-[#070B14] border border-slate-700 text-xs text-white"
          >
            <option value="">{cases.length === 0 ? 'Create a case first...' : 'Target case...'}</option>
            {cases.map((c) => (
              <option key={c.caseId} value={c.caseId}>
                {c.caseCode} — {c.title}
              </option>
            ))}
          </select>
          <input
            type="file"
            accept="image/*,video/*,audio/*"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="md:col-span-2 text-xs text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-slate-800 file:text-cyan-300 cursor-pointer"
          />
          <button
            type="submit"
            disabled={busy || !effectiveCaseId || !file}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Ingest Evidence
          </button>
        </form>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-[#0D1322] border border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-white">Vault Items ({filtered.length})</h3>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search ID, filename, or SHA-256..."
                className="pl-8 pr-3 py-1.5 rounded-lg bg-[#070B14] border border-slate-700 text-xs text-white w-64"
              />
            </div>
          </div>

          {filtered.length === 0 ? (
            <p className="text-xs text-slate-400">No matching evidence records found.</p>
          ) : (
            <div className="divide-y divide-slate-800 border border-slate-800 rounded-lg bg-[#070B14]">
              {filtered.map((ev) => (
                <div
                  key={ev.evidenceId}
                  onClick={() => setSelectedEvidenceId(ev.evidenceId)}
                  className={`p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer ${
                    effectiveEvidenceId === ev.evidenceId ? 'bg-cyan-950/25' : 'hover:bg-slate-900/40'
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="text-xs text-slate-400 flex items-center gap-2">
                      <span className="font-mono text-cyan-300">{ev.evidenceCode}</span>
                      <span aria-hidden="true">·</span>
                      <span className="uppercase">{ev.mediaType}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{(ev.byteSize / 1024).toFixed(1)} KB</span>
                    </div>
                    <div className="text-sm font-medium text-white truncate">{ev.originalFilename}</div>
                    <div className="text-[11px] font-mono text-slate-500 truncate">
                      SHA-256: {ev.sha256Hash}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleVerify(ev);
                    }}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-cyan-300 shrink-0 cursor-pointer"
                  >
                    <FileCheck2 className="w-3.5 h-3.5" />
                    Verify SHA-256
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-6 space-y-3">
          <h3 className="text-sm font-semibold text-white">Chain of Custody</h3>
          {custodyEvents.length === 0 ? (
            <p className="text-xs text-slate-400">Select an evidence item to inspect custody records.</p>
          ) : (
            <div className="space-y-2.5 max-h-[420px] overflow-y-auto">
              {custodyEvents.map((evt) => (
                <div key={evt.eventId} className="p-3 rounded-lg bg-[#070B14] border border-slate-800 text-xs space-y-1">
                  <div className="flex justify-between font-mono text-cyan-300">
                    <span>{evt.action}</span>
                    <span className="text-slate-500">{evt.eventId}</span>
                  </div>
                  <p className="text-slate-300">{evt.details}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function InvestigationCasesView({
  uid,
  organizationId,
  cases,
  evidenceList,
  analyses,
  onCaseCreated,
  onCaseStatusChanged,
  onNotify,
}: {
  uid: string;
  organizationId: string;
  cases: InvestigationCase[];
  evidenceList: EvidenceItem[];
  analyses: AnalysisRecord[];
  onCaseCreated: (c: InvestigationCase) => void;
  onCaseStatusChanged: (caseId: string, status: CaseStatus) => void;
  onNotify: (type: 'success' | 'error', message: string) => void;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<CasePriority>('medium');
  const [statusFilter, setStatusFilter] = useState<'all' | CaseStatus>('all');
  const [expandedCaseId, setExpandedCaseId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const created = await createInvestigationCase({
        uid,
        organizationId,
        title,
        description,
        priority,
      });
      onCaseCreated(created);
      setTitle('');
      setDescription('');
      onNotify('success', `Investigation case ${created.caseCode} created.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to create case.');
    } finally {
      setBusy(false);
    }
  };

  const handleStatusUpdate = async (caseId: string, nextStatus: CaseStatus) => {
    try {
      await updateInvestigationCaseStatus({ caseId, status: nextStatus });
      onCaseStatusChanged(caseId, nextStatus);
      onNotify('success', `Case status updated to ${nextStatus.replace('_', ' ')}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to update case status.');
    }
  };

  const filtered = cases.filter((c) => statusFilter === 'all' || c.status === statusFilter);

  return (
    <div className="space-y-6">
      <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <FolderPlus className="w-5 h-5 text-cyan-400" />
          <h2 className="text-base font-semibold text-white">Investigation Cases</h2>
        </div>

        <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <input
            type="text"
            required
            minLength={3}
            maxLength={160}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Case title..."
            className="px-3 py-2 rounded-lg bg-[#070B14] border border-slate-700 text-xs text-white"
          />
          <input
            type="text"
            maxLength={2000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Context / intake notes..."
            className="px-3 py-2 rounded-lg bg-[#070B14] border border-slate-700 text-xs text-white"
          />
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value as CasePriority)}
            className="px-3 py-2 rounded-lg bg-[#070B14] border border-slate-700 text-xs text-white"
          >
            <option value="low">Low Priority</option>
            <option value="medium">Medium Priority</option>
            <option value="high">High Priority</option>
            <option value="critical">Critical Priority</option>
          </select>
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium cursor-pointer"
          >
            {busy ? 'Saving...' : 'Create Case'}
          </button>
        </form>
      </div>

      <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-white">Case Registry ({filtered.length})</h3>
          <div className="flex items-center gap-1 p-1 bg-[#070B14] border border-slate-800 rounded-lg">
            {(['all', 'open', 'in_review', 'closed'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1 rounded text-xs font-medium capitalize transition-colors cursor-pointer ${
                  statusFilter === st ? 'bg-slate-800 text-cyan-300' : 'text-slate-400 hover:text-white'
                }`}
              >
                {st.replace('_', ' ')}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-slate-800 border border-slate-800 rounded-lg bg-[#070B14]">
          {filtered.length === 0 ? (
            <div className="p-4 text-xs text-slate-400">No investigation cases match this filter.</div>
          ) : (
            filtered.map((c) => {
              const caseEv = evidenceList.filter((e) => e.caseId === c.caseId);
              const caseAna = analyses.filter((a) => a.caseId === c.caseId);
              const isExpanded = expandedCaseId === c.caseId;
              return (
                <div key={c.caseId} className="p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div
                      className="space-y-1 cursor-pointer flex-1 min-w-[200px]"
                      onClick={() => setExpandedCaseId(isExpanded ? null : c.caseId)}
                    >
                      <div className="text-xs text-slate-400 flex items-center gap-2">
                        <span className="font-mono text-cyan-300">{c.caseCode}</span>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">{c.priority} priority</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {caseEv.length} files / {caseAna.length} runs
                        </span>
                      </div>
                      <div className="text-sm font-medium text-white">{c.title}</div>
                      {c.description && <div className="text-xs text-slate-400">{c.description}</div>}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setExpandedCaseId(isExpanded ? null : c.caseId)}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 cursor-pointer"
                      >
                        {isExpanded ? 'Hide Files' : 'Inspect Files'}
                      </button>
                      <select
                        value={c.status}
                        disabled={c.status === 'closed'}
                        onChange={(e) => handleStatusUpdate(c.caseId, e.target.value as CaseStatus)}
                        className="px-3 py-1.5 rounded-lg bg-[#0D1322] border border-slate-700 text-xs text-slate-200 disabled:opacity-60"
                      >
                        <option value="open">Open</option>
                        <option value="in_review">In Review</option>
                        <option value="closed">Closed (Locked)</option>
                      </select>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="pt-2 border-t border-slate-800/80 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      <div className="p-3 rounded-lg bg-[#0D1322] border border-slate-800 space-y-1.5">
                        <div className="font-semibold text-slate-300">Linked Evidence ({caseEv.length})</div>
                        {caseEv.length === 0 ? (
                          <div className="text-slate-500">No files ingested into this case yet.</div>
                        ) : (
                          caseEv.map((ev) => (
                            <div key={ev.evidenceId} className="flex justify-between font-mono text-[11px] text-slate-300">
                              <span className="truncate">{ev.evidenceCode} · {ev.originalFilename}</span>
                              <span className="text-cyan-400 uppercase shrink-0 ml-2">{ev.mediaType}</span>
                            </div>
                          ))
                        )}
                      </div>
                      <div className="p-3 rounded-lg bg-[#0D1322] border border-slate-800 space-y-1.5">
                        <div className="font-semibold text-slate-300">Case Assessments ({caseAna.length})</div>
                        {caseAna.length === 0 ? (
                          <div className="text-slate-500">No forensic analyses executed for this case yet.</div>
                        ) : (
                          caseAna.map((a) => (
                            <div key={a.analysisId} className="flex justify-between font-mono text-[11px] text-slate-300">
                              <span className="uppercase">{a.engineModule}</span>
                              <span className="text-cyan-300">
                                {(a.authenticityScore * 100).toFixed(1)}% ± {(a.uncertaintyMargin * 100).toFixed(1)}% ({a.verdictLabel})
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

export function MediaComparisonView({
  evidenceList,
  analyses,
  onNotify,
}: {
  evidenceList: EvidenceItem[];
  analyses: AnalysisRecord[];
  onNotify: (type: 'success' | 'error', message: string) => void;
}) {
  const [idA, setIdA] = useState(evidenceList[0]?.evidenceId ?? '');
  const [idB, setIdB] = useState(evidenceList[1]?.evidenceId ?? evidenceList[0]?.evidenceId ?? '');
  const effectiveIdA = idA || evidenceList[0]?.evidenceId || '';
  const effectiveIdB = idB || evidenceList[1]?.evidenceId || evidenceList[0]?.evidenceId || '';
  const [historyQuery, setHistoryQuery] = useState('');
  const [result, setResult] = useState<MediaComparisonResult | null>(null);
  const [busy, setBusy] = useState(false);

  const duplicateGroups = Object.values(
    (evidenceList ?? []).reduce<Record<string, EvidenceItem[]>>((acc, ev) => {
      const k = String(ev?.sha256Hash ?? '').toLowerCase();
      if (!k) return acc;
      if (!acc[k]) acc[k] = [];
      acc[k].push(ev);
      return acc;
    }, {})
  ).filter((group) => group.length > 1);

  const matchingHistory = (analyses ?? []).filter((a) => {
    const q = historyQuery.trim().toLowerCase();
    if (!q) return true;
    const ev = evidenceList.find((e) => e.evidenceId === a.evidenceId);
    return (
      String(a.engineModule ?? '').toLowerCase().includes(q) ||
      String(a.verdictLabel ?? '').toLowerCase().includes(q) ||
      String(a.modelVersion ?? '').toLowerCase().includes(q) ||
      String(ev?.evidenceCode ?? '').toLowerCase().includes(q) ||
      String(ev?.originalFilename ?? '').toLowerCase().includes(q)
    );
  });

  const handleCompare = async () => {
    const a = evidenceList.find((e) => e.evidenceId === effectiveIdA);
    const b = evidenceList.find((e) => e.evidenceId === effectiveIdB);
    if (!a || !b) return;
    setBusy(true);
    try {
      const res = await compareMediaFingerprints({
        hashA: a.perceptualHash ?? '0000000000000000',
        hashB: b.perceptualHash ?? '0000000000000000',
        sha256A: a.sha256Hash,
        sha256B: b.sha256Hash,
      });
      setResult(res);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Comparison failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <GitCompare className="w-5 h-5 text-cyan-400" />
          <h2 className="text-base font-semibold text-white">Module G: Media Intelligence & Comparison</h2>
        </div>

        <p className="text-xs text-slate-400">
          Compares cryptographic SHA-256 digests and 64-bit perceptual dHash fingerprints across
          vault evidence to detect duplicates or visual derivatives. Never claims unverified external
          source provenance.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-center">
          <select
            value={effectiveIdA}
            onChange={(e) => setIdA(e.target.value)}
            className="px-3 py-2 rounded-lg bg-[#070B14] border border-slate-700 text-xs text-white"
          >
            <option value="">Select Evidence A...</option>
            {evidenceList.map((e) => (
              <option key={e.evidenceId} value={e.evidenceId}>
                {e.evidenceCode} — {e.originalFilename}
              </option>
            ))}
          </select>

          <select
            value={effectiveIdB}
            onChange={(e) => setIdB(e.target.value)}
            className="px-3 py-2 rounded-lg bg-[#070B14] border border-slate-700 text-xs text-white"
          >
            <option value="">Select Evidence B...</option>
            {evidenceList.map((e) => (
              <option key={e.evidenceId} value={e.evidenceId}>
                {e.evidenceCode} — {e.originalFilename}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={busy || !effectiveIdA || !effectiveIdB}
            onClick={handleCompare}
            className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
          >
            {busy ? 'Comparing...' : 'Compare Fingerprints'}
          </button>
        </div>
      </div>

      {result && (
        <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-lg bg-[#070B14] border border-slate-800">
              <div className="text-xs text-slate-400">Perceptual Similarity</div>
              <div className="text-2xl font-semibold text-cyan-300 font-mono tabular-nums mt-1">
                {result.similarityPct}%
              </div>
            </div>
            <div className="p-4 rounded-lg bg-[#070B14] border border-slate-800">
              <div className="text-xs text-slate-400">Hamming Distance (64-bit)</div>
              <div className="text-2xl font-semibold text-white font-mono tabular-nums mt-1">
                {result.hammingDistance} bits
              </div>
            </div>
            <div className="p-4 rounded-lg bg-[#070B14] border border-slate-800">
              <div className="text-xs text-slate-400">Classification</div>
              <div className="text-lg font-semibold text-white capitalize mt-1">
                {result.relationship.replace('_', ' ')}
              </div>
            </div>
          </div>
          <p className="text-xs text-slate-300">{result.notice}</p>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-6 space-y-3">
          <h3 className="text-sm font-semibold text-white">
            Duplicate Media Detection ({duplicateGroups.length} SHA-256 Clusters)
          </h3>
          {duplicateGroups.length === 0 ? (
            <p className="text-xs text-slate-400">
              No exact cryptographic duplicates detected across {evidenceList.length} vault files.
            </p>
          ) : (
            <div className="space-y-2">
              {duplicateGroups.map((group) => (
                <div key={group[0].sha256Hash} className="p-3 rounded-lg bg-[#070B14] border border-amber-500/30 text-xs space-y-1">
                  <div className="font-mono text-amber-300 truncate">
                    SHA-256: {group[0].sha256Hash}
                  </div>
                  <div className="text-slate-300">
                    Matching uploads: {group.map((g) => `${g.evidenceCode} (${g.originalFilename})`).join(', ')}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white">
              Historical Analysis Search ({matchingHistory.length})
            </h3>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2" />
              <input
                type="text"
                value={historyQuery}
                onChange={(e) => setHistoryQuery(e.target.value)}
                placeholder="Filter by file, module, verdict..."
                className="pl-8 pr-3 py-1.5 rounded-lg bg-[#070B14] border border-slate-700 text-xs text-white w-56"
              />
            </div>
          </div>

          <div className="space-y-2 max-h-64 overflow-y-auto">
            {matchingHistory.length === 0 ? (
              <p className="text-xs text-slate-400">No historical analysis records match your query.</p>
            ) : (
              (matchingHistory ?? []).slice(0, 20).map((a) => {
                const ev = evidenceList.find((e) => e.evidenceId === a.evidenceId);
                return (
                  <div key={a.analysisId} className="p-3 rounded-lg bg-[#070B14] border border-slate-800 text-xs flex justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-white font-medium truncate">
                        {ev ? `${ev.evidenceCode} — ${ev.originalFilename}` : a.evidenceId}
                      </div>
                      <div className="text-slate-400 font-mono text-[11px] uppercase">
                        {a.engineModule} · {a.modelVersion}
                      </div>
                    </div>
                    <div className="text-right font-mono shrink-0">
                      <div className="text-cyan-300">{(a.authenticityScore * 100).toFixed(1)}%</div>
                      <div className="text-slate-400 text-[11px]">{a.verdictLabel}</div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ReportsView({
  uid,
  cases,
  evidenceList,
  analyses,
  onNotify,
}: {
  uid: string;
  cases: InvestigationCase[];
  evidenceList: EvidenceItem[];
  analyses: AnalysisRecord[];
  onNotify: (type: 'success' | 'error', message: string) => void;
}) {
  const [selectedEvidenceId, setSelectedEvidenceId] = useState(evidenceList[0]?.evidenceId ?? '');
  const effectiveEvidenceId = selectedEvidenceId || evidenceList[0]?.evidenceId || '';
  const selectedEvidence = evidenceList.find((e) => e.evidenceId === effectiveEvidenceId);
  const matchingCase = cases.find((c) => c.caseId === selectedEvidence?.caseId);
  const matchingAnalyses = analyses.filter((a) => a.evidenceId === effectiveEvidenceId);

  const handleExport = async (format: 'PDF' | 'JSON') => {
    if (!selectedEvidence) return;
    try {
      const custodyEvents = await listCustodyEvents(selectedEvidence.evidenceId);
      if (format === 'PDF') {
        exportPdfForensicReport({
          investigationCase: matchingCase,
          evidence: selectedEvidence,
          analyses: matchingAnalyses,
          custodyEvents,
        });
      } else {
        exportStructuredJsonReport({
          investigationCase: matchingCase,
          evidence: selectedEvidence,
          analyses: matchingAnalyses,
          custodyEvents,
        });
      }
      await recordReportExportEvent({ uid, evidence: selectedEvidence, format });
      onNotify('success', `Exported ${format} forensic report for ${selectedEvidence.evidenceCode}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Report export failed.');
    }
  };

  return (
    <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-6 space-y-5">
      <div className="flex items-center gap-2.5">
        <FileText className="w-5 h-5 text-cyan-400" />
        <h2 className="text-base font-semibold text-white">Forensic Investigation Reports</h2>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <select
          value={effectiveEvidenceId}
          onChange={(e) => setSelectedEvidenceId(e.target.value)}
          className="flex-1 min-w-[240px] px-3 py-2 rounded-lg bg-[#070B14] border border-slate-700 text-xs text-white"
        >
          <option value="">Select preserved evidence...</option>
          {evidenceList.map((e) => (
            <option key={e.evidenceId} value={e.evidenceId}>
              {e.evidenceCode} — {e.originalFilename}
            </option>
          ))}
        </select>

        <button
          type="button"
          disabled={!selectedEvidence}
          onClick={() => handleExport('PDF')}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Export PDF Report
        </button>

        <button
          type="button"
          disabled={!selectedEvidence}
          onClick={() => handleExport('JSON')}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 text-xs font-medium cursor-pointer"
        >
          <FileJson className="w-3.5 h-3.5" />
          Export JSON
        </button>
      </div>

      {selectedEvidence && (
        <div className="p-4 rounded-lg bg-[#070B14] border border-slate-800 space-y-2 text-xs">
          <div className="font-semibold text-white">
            Report Preview: {selectedEvidence.evidenceCode} ({selectedEvidence.originalFilename})
          </div>
          <div className="text-slate-400 font-mono">SHA-256: {selectedEvidence.sha256Hash}</div>
          <div className="text-slate-300">
            Linked Case: {matchingCase ? `${matchingCase.caseCode} — ${matchingCase.title}` : selectedEvidence.caseId}
          </div>
          <div className="text-slate-300">
            Completed Analysis Runs Included: <span className="font-mono text-cyan-300">{matchingAnalyses.length}</span>
          </div>
        </div>
      )}
    </div>
  );
}
