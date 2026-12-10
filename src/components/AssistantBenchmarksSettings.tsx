import { useEffect, useState, type FormEvent } from 'react';
import { Bot, Cpu, KeyRound, Send, Settings as SettingsIcon, Trash2 } from 'lucide-react';
import {
  fetchBenchmarkSuite,
  generateTenantApiKey,
  queryForensicAssistant,
} from '../services/apiClient';
import { persistApiKeyRecord, revokeApiKeyRecord } from '../services/firestoreService';
import type {
  AnalysisRecord,
  ApiKeyRecord,
  BenchmarkSuiteResponse,
  EvidenceItem,
  InvestigationCase,
  Organization,
  UserPublicProfile,
} from '../types/forensics';

export function AiForensicAssistantView({
  cases,
  evidenceList,
  analyses,
}: {
  cases: InvestigationCase[];
  evidenceList: EvidenceItem[];
  analyses: AnalysisRecord[];
}) {
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<{ role: 'user' | 'assistant'; text: string; meta?: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const askAssistant = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed) return;
    setErrorMsg(null);
    setMessages((prev) => [...prev, { role: 'user', text: trimmed }]);
    setQuestion('');
    setBusy(true);
    try {
      const res = await queryForensicAssistant({
        question: trimmed,
        cases,
        evidence: evidenceList,
        analyses,
      });
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: res.answer,
          meta: `Grounded in ${res.groundedEvidenceCount} evidence items · ${res.groundedAnalysisCount} analysis records`,
        },
      ]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Assistant request failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void askAssistant(question);
  };

  return (
    <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Bot className="w-5 h-5 text-cyan-400" />
          <h2 className="text-base font-semibold text-white">Module H: Grounded AI Forensic Assistant</h2>
        </div>
        <div className="text-xs text-slate-400 font-mono">
          Context: {cases.length} cases · {evidenceList.length} evidence · {analyses.length} analyses
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {[
          'Summarize all completed forensic findings and their uncertainty margins.',
          'Compare the highest-risk and lowest-risk evidence assessments.',
          'Explain why SHA-256 verification does not prove media authenticity.',
        ].map((preset) => (
          <button
            key={preset}
            type="button"
            disabled={busy}
            onClick={() => askAssistant(preset)}
            className="px-3 py-1.5 rounded-lg bg-[#070B14] hover:bg-slate-800 border border-slate-800 text-xs text-slate-300 transition-colors cursor-pointer"
          >
            {preset}
          </button>
        ))}
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      <div className="bg-[#070B14] border border-slate-800 rounded-xl p-4 min-h-[280px] max-h-[420px] overflow-y-auto space-y-4">
        {messages.length === 0 ? (
          <p className="text-xs text-slate-500">
            Ask a question about your preserved cases, SHA-256 evidence records, calibrated scores,
            or digital forensics concepts. Responses are strictly grounded in persisted records.
          </p>
        ) : (
          messages.map((m, idx) => (
            <div
              key={idx}
              className={`p-3.5 rounded-lg text-xs leading-relaxed whitespace-pre-wrap ${
                m.role === 'user'
                  ? 'bg-cyan-950/30 border border-cyan-500/30 text-cyan-100 ml-8'
                  : 'bg-[#0D1322] border border-slate-800 text-slate-200 mr-8'
              }`}
            >
              <div>{m.text}</div>
              {m.meta && <div className="mt-2 text-[11px] text-slate-500 font-mono">{m.meta}</div>}
            </div>
          ))
        )}
      </div>

      <form onSubmit={handleSubmit} className="flex gap-3">
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about an evidence item, compare runs, or draft a case summary..."
          className="flex-1 px-4 py-2.5 rounded-lg bg-[#070B14] border border-slate-700 text-xs text-white focus:outline-none focus:border-cyan-500"
        />
        <button
          type="submit"
          disabled={busy || !question.trim()}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" />
          {busy ? 'Analyzing...' : 'Ask'}
        </button>
      </form>
    </div>
  );
}

export function ModelPerformanceView({ analyses }: { analyses: AnalysisRecord[] }) {
  const [suite, setSuite] = useState<BenchmarkSuiteResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadSuite = () => {
    setLoadError(null);
    fetchBenchmarkSuite()
      .then(setSuite)
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : 'Unable to reach benchmark service.');
      });
  };

  useEffect(() => {
    loadSuite();
  }, []);

  const latencies = analyses
    .map((a) => a.inferenceTimeMs)
    .filter((v): v is number => typeof v === 'number');
  const avgLatency =
    latencies.length > 0
      ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
      : null;

  return (
    <div className="space-y-6">
      {loadError && (
        <div className="p-3.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 flex items-center justify-between gap-3">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={loadSuite}
            className="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 shrink-0 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-400">Measured Mean CPU Latency</div>
          <div className="text-2xl font-semibold text-cyan-300 font-mono tabular-nums mt-1">
            {avgLatency !== null ? `${avgLatency} ms` : 'No runs yet'}
          </div>
          <div className="text-xs text-slate-500 mt-1">Across {latencies.length} real session analyses</div>
        </div>

        <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-400">Backend Heap / RSS Memory</div>
          <div className="text-2xl font-semibold text-white font-mono tabular-nums mt-1">
            {suite
              ? `${suite.runtimeHost.heapUsedMb} / ${suite.runtimeHost.rssMb} MB`
              : loadError
                ? 'Unavailable'
                : 'Loading...'}
          </div>
          <div className="text-xs text-slate-500 mt-1">CPU-only Node.js forensic runtime</div>
        </div>

        <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-400">Cross-Dataset Benchmarks</div>
          <div className="text-sm font-semibold text-amber-300 mt-2">
            Pending Dataset Execution
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Zero fabricated AUC/EER metrics (run research/evaluate_benchmarks.py)
          </div>
        </div>
      </div>

      <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <Cpu className="w-5 h-5 text-cyan-400" />
          <h2 className="text-base font-semibold text-white">Model Registry & Research Roadmap</h2>
        </div>

        <div className="divide-y divide-slate-800 border border-slate-800 rounded-lg bg-[#070B14]">
          {(suite?.models ?? []).map((m) => (
            <div key={m.id} className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
              <div className="space-y-1">
                <div className="font-semibold text-white">
                  {m.name} <span className="font-mono text-cyan-300 ml-1">({m.status})</span>
                </div>
                <div className="text-slate-400">{m.architecture}</div>
                <div className="text-slate-500">
                  Target Research Architecture: {m.researchTarget} · Protocol: {m.datasetProtocol}
                </div>
              </div>
              <div className="text-amber-300 font-mono shrink-0">{m.benchmarkStatus}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-6 space-y-3">
        <h3 className="text-sm font-semibold text-white">Controlled Ablation Studies</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {(suite?.ablationChecklist ?? []).map((item) => (
            <div key={item.study} className="p-3.5 rounded-lg bg-[#070B14] border border-slate-800 text-xs">
              <div className="text-white font-medium">{item.study}</div>
              <div className="text-cyan-300 font-mono mt-1">{item.status}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function SettingsView({
  uid,
  profile,
  organization,
  apiKeys,
  onApiKeyAdded,
  onApiKeyRevoked,
  onNotify,
}: {
  uid: string;
  profile: UserPublicProfile;
  organization: Organization;
  apiKeys: ApiKeyRecord[];
  onApiKeyAdded: (k: ApiKeyRecord) => void;
  onApiKeyRevoked: (keyId: string) => void;
  onNotify: (type: 'success' | 'error', message: string) => void;
}) {
  const [label, setLabel] = useState('');
  const [plaintextKey, setPlaintextKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleGenerateKey = async (e: FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return;
    setBusy(true);
    try {
      const generated = await generateTenantApiKey(label.trim());
      const persisted = await persistApiKeyRecord({
        uid,
        organizationId: organization.orgId,
        label: generated.label,
        keyPrefix: generated.keyPrefix,
        keySha256: generated.keySha256,
      });
      setPlaintextKey(generated.plaintextKeyOnce);
      setLabel('');
      onApiKeyAdded(persisted);
      onNotify('success', 'API key generated. Copy it now—only its SHA-256 hash is stored.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to generate API key.');
    } finally {
      setBusy(false);
    }
  };

  const handleRevoke = async (keyId: string) => {
    try {
      await revokeApiKeyRecord(keyId);
      onApiKeyRevoked(keyId);
      onNotify('success', 'API key revoked.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to revoke key.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <SettingsIcon className="w-5 h-5 text-cyan-400" />
          <h2 className="text-base font-semibold text-white">Organization & SaaS Configuration</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div className="p-4 rounded-lg bg-[#070B14] border border-slate-800">
            <div className="text-slate-400">Tenant Organization</div>
            <div className="text-sm font-medium text-white mt-1">{organization.name}</div>
            <div className="text-slate-500 font-mono mt-1">{organization.orgId}</div>
          </div>
          <div className="p-4 rounded-lg bg-[#070B14] border border-slate-800">
            <div className="text-slate-400">Subscription Tier & Monthly Quota</div>
            <div className="text-sm font-medium text-cyan-300 capitalize mt-1">
              {organization.planTier} ({organization.usedThisMonth} / {organization.monthlyQuota})
            </div>
          </div>
          <div className="p-4 rounded-lg bg-[#070B14] border border-slate-800">
            <div className="text-slate-400">Investigator Role (RBAC)</div>
            <div className="text-sm font-medium text-white capitalize mt-1">{profile.role}</div>
          </div>
        </div>
      </div>

      <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <KeyRound className="w-5 h-5 text-cyan-400" />
          <h3 className="text-sm font-semibold text-white">Tenant API Keys (SHA-256 Hashed)</h3>
        </div>

        <form onSubmit={handleGenerateKey} className="flex flex-wrap gap-3">
          <input
            type="text"
            required
            minLength={2}
            maxLength={80}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Key label (e.g., CI Forensic Pipeline)"
            className="flex-1 min-w-[220px] px-3 py-2 rounded-lg bg-[#070B14] border border-slate-700 text-xs text-white"
          />
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium cursor-pointer"
          >
            {busy ? 'Generating...' : 'Generate API Key'}
          </button>
        </form>

        {plaintextKey && (
          <div className="p-3.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs space-y-1">
            <div className="font-semibold text-emerald-300">
              One-Time Secret Key (copy now — not recoverable later):
            </div>
            <div className="font-mono text-white break-all">{plaintextKey}</div>
          </div>
        )}

        <div className="divide-y divide-slate-800 border border-slate-800 rounded-lg bg-[#070B14]">
          {apiKeys.length === 0 ? (
            <div className="p-3.5 text-xs text-slate-400">No tenant API keys issued yet.</div>
          ) : (
            apiKeys.map((k) => (
              <div key={k.keyId} className="p-3.5 flex items-center justify-between gap-3 text-xs">
                <div>
                  <div className="text-white font-medium">{k.label}</div>
                  <div className="font-mono text-slate-400 mt-0.5">
                    {k.keyPrefix}... · {k.status}
                  </div>
                </div>
                {k.status === 'active' && (
                  <button
                    type="button"
                    onClick={() => handleRevoke(k.keyId)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-rose-950/60 text-rose-300 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Revoke
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
