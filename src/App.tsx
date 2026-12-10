import { useCallback, useEffect, useState } from 'react';
import {
  AudioLines,
  Bot,
  CheckCircle2,
  Cpu,
  FileText,
  Film,
  FolderKanban,
  GitCompare,
  HardDrive,
  Image as ImageIcon,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  AiForensicAssistantView,
  ModelPerformanceView,
  SettingsView,
} from './components/AssistantBenchmarksSettings';
import {
  DashboardView,
  EvidenceVaultView,
  InvestigationCasesView,
  MediaComparisonView,
  ReportsView,
} from './components/CaseAndVaultViews';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  AudioAnalysisView,
  ImageForensicsView,
  MultimodalVerificationView,
  VideoIntelligenceView,
} from './components/ForensicWorkbenches';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { fetchSystemCapabilities } from './services/apiClient';
import {
  listApiKeys,
  listUserAnalyses,
  listUserAuditLogs,
  listUserCases,
  listUserEvidence,
} from './services/firestoreService';
import type {
  AnalysisRecord,
  ApiKeyRecord,
  AuditLog,
  CaseStatus,
  EvidenceItem,
  InvestigationCase,
  SystemCapabilitiesResponse,
} from './types/forensics';

type NavTabId =
  | 'dashboard'
  | 'image'
  | 'video'
  | 'audio'
  | 'multimodal'
  | 'vault'
  | 'cases'
  | 'comparison'
  | 'assistant'
  | 'reports'
  | 'performance'
  | 'settings';

const NAV_ITEMS: { id: NavTabId; label: string; Icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard },
  { id: 'image', label: 'Image Forensics', Icon: ImageIcon },
  { id: 'video', label: 'Video Intelligence', Icon: Film },
  { id: 'audio', label: 'Audio Analysis', Icon: AudioLines },
  { id: 'multimodal', label: 'Multimodal Verification', Icon: Layers },
  { id: 'vault', label: 'Evidence Vault', Icon: HardDrive },
  { id: 'cases', label: 'Investigation Cases', Icon: FolderKanban },
  { id: 'comparison', label: 'Media Comparison', Icon: GitCompare },
  { id: 'assistant', label: 'AI Forensic Assistant', Icon: Bot },
  { id: 'reports', label: 'Reports', Icon: FileText },
  { id: 'performance', label: 'Model Performance', Icon: Cpu },
  { id: 'settings', label: 'Settings', Icon: Settings },
];

function TruthLensConsole() {
  const {
    user,
    profile,
    organization,
    authReady,
    workspaceLoading,
    authError,
    signInWithGoogle,
    signOutUser,
  } = useAuth();

  const [activeTab, setActiveTab] = useState<NavTabId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [capabilities, setCapabilities] = useState<SystemCapabilitiesResponse | null>(null);
  const [cases, setCases] = useState<InvestigationCase[]>([]);
  const [evidenceList, setEvidenceList] = useState<EvidenceItem[]>([]);
  const [analyses, setAnalyses] = useState<AnalysisRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKeyRecord[]>([]);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  const isAdmin = profile?.role === 'admin';

  const notify = useCallback((type: 'success' | 'error', message: string) => {
    setFeedback({ type, message });
  }, []);

  const loadWorkspaceData = useCallback(async () => {
    if (!user || !profile) return;

    fetchSystemCapabilities()
      .then((caps) => setCapabilities(caps))
      .catch(() => {
        // Keep workspace functional even if auxiliary capabilities fetch is transiently unavailable
      });

    try {
      const [fetchedCases, fetchedEvidence, fetchedAnalyses, fetchedLogs, fetchedKeys] =
        await Promise.all([
          listUserCases(user.uid, isAdmin),
          listUserEvidence(user.uid, isAdmin),
          listUserAnalyses(user.uid, isAdmin),
          listUserAuditLogs(user.uid, isAdmin),
          listApiKeys(user.uid, isAdmin),
        ]);
      setCases(fetchedCases ?? []);
      setEvidenceList(fetchedEvidence ?? []);
      setAnalyses(fetchedAnalyses ?? []);
      setAuditLogs(fetchedLogs ?? []);
      setApiKeys(fetchedKeys ?? []);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load workspace records.');
    }
  }, [user, profile, isAdmin, notify]);

  useEffect(() => {
    if (authReady && user && profile) {
      void loadWorkspaceData();
    }
  }, [authReady, user, profile, loadWorkspaceData]);

  if (!authReady || workspaceLoading) {
    return (
      <div className="min-h-screen bg-[#070B14] flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-cyan-400 text-sm font-medium">
          <Shield className="w-5 h-5 animate-pulse" />
          <span>Initializing TruthLens AI Console...</span>
        </div>
      </div>
    );
  }

  if (!user || !profile || !organization) {
    return (
      <div className="min-h-screen bg-[#070B14] text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-[#0D1322] border border-slate-800 rounded-xl p-8 space-y-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5 text-cyan-400" />
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-white">TruthLens AI</h1>
              <p className="text-xs text-slate-400">
                Multimodal Digital Forensics & Media Authenticity Intelligence
              </p>
            </div>
          </div>

          <p className="text-sm text-slate-300 leading-relaxed">
            Sign in with a verified investigator account to analyze images, video, audio, and
            cross-modal streams with calibrated uncertainty, immutable SHA-256 evidence vaults, and
            structured forensic reports.
          </p>

          {authError && (
            <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
              {authError}
            </div>
          )}

          <button
            type="button"
            onClick={signInWithGoogle}
            className="w-full py-2.5 px-4 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-medium text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <Lock className="w-4 h-4" />
            Sign In with Google
          </button>

          <p className="text-xs text-slate-500 leading-relaxed">
            Calibrated probabilistic assessments never claim 100% certainty. SHA-256 digests verify
            vault byte integrity since ingestion, not authenticity of external events.
          </p>
        </div>
      </div>
    );
  }

  const activeLabel = NAV_ITEMS.find((i) => i.id === activeTab)?.label ?? 'Dashboard';

  const handleSelectTab = (id: NavTabId) => {
    setActiveTab(id);
    setMobileMenuOpen(false);
    setFeedback(null);
  };

  const handleCaseStatusChanged = (caseId: string, status: CaseStatus) => {
    setCases((prev) => prev.map((c) => (c.caseId === caseId ? { ...c, status } : c)));
  };

  return (
    <div className="min-h-screen bg-[#070B14] text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 border-r border-slate-800 bg-[#0A101E]">
        <div className="h-16 px-5 border-b border-slate-800 flex items-center gap-2.5">
          <ShieldCheck className="w-5 h-5 text-cyan-400 shrink-0" />
          <span className="font-semibold text-white tracking-tight whitespace-nowrap">
            TruthLens AI
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => handleSelectTab(id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-cyan-500/10 text-cyan-300 border border-cyan-500/30'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50 border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 text-xs text-slate-400 space-y-1">
          <div className="text-slate-200 font-medium truncate">{organization.name}</div>
          <div className="capitalize">
            {organization.planTier} · {profile.role}
          </div>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 bg-[#0A101E] border-r border-slate-800 flex flex-col z-50">
            <div className="h-16 px-5 border-b border-slate-800 flex items-center justify-between">
              <span className="font-semibold text-white">TruthLens AI</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleSelectTab(id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    activeTab === id
                      ? 'bg-cyan-500/10 text-cyan-300 border border-cyan-500/30'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{label}</span>
                </button>
              ))}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 px-6 border-b border-slate-800 bg-[#0A101E]/90 backdrop-blur flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-300 hover:bg-slate-800"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-400 hidden sm:inline">TruthLens AI</span>
              <span className="text-slate-600 hidden sm:inline">/</span>
              <span className="font-semibold text-white truncate">{activeLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <div className="hidden sm:block text-xs text-slate-300 whitespace-nowrap">
              {profile.displayName} <span className="text-slate-500">·</span>{' '}
              <span className="capitalize text-cyan-300">{profile.role}</span>
            </div>
            <button
              type="button"
              onClick={signOutUser}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-7xl w-full mx-auto space-y-6">
          {feedback && (
            <div
              className={`p-3.5 rounded-lg border text-xs flex items-start justify-between gap-2.5 ${
                feedback.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
              }`}
            >
              <div className="flex items-start gap-2.5">
                {feedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5" />
                ) : (
                  <ShieldAlert className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                )}
                <span>{feedback.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                className="text-slate-400 hover:text-white shrink-0 cursor-pointer"
                aria-label="Dismiss message"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {activeTab === 'dashboard' && (
            <DashboardView
              cases={cases}
              evidenceList={evidenceList}
              analyses={analyses}
              auditLogs={auditLogs}
              capabilities={capabilities}
              onNavigate={(t) => handleSelectTab(t as NavTabId)}
            />
          )}

          {activeTab === 'image' && (
            <ImageForensicsView
              uid={user.uid}
              organizationId={organization.orgId}
              cases={cases}
              evidenceList={evidenceList}
              onEvidenceAdded={(ev) => setEvidenceList((p) => [ev, ...p])}
              onAnalysisAdded={(a) => setAnalyses((p) => [a, ...p])}
              onNotify={notify}
            />
          )}

          {activeTab === 'video' && (
            <VideoIntelligenceView
              uid={user.uid}
              organizationId={organization.orgId}
              cases={cases}
              evidenceList={evidenceList}
              onEvidenceAdded={(ev) => setEvidenceList((p) => [ev, ...p])}
              onAnalysisAdded={(a) => setAnalyses((p) => [a, ...p])}
              onNotify={notify}
            />
          )}

          {activeTab === 'audio' && (
            <AudioAnalysisView
              uid={user.uid}
              organizationId={organization.orgId}
              cases={cases}
              evidenceList={evidenceList}
              onEvidenceAdded={(ev) => setEvidenceList((p) => [ev, ...p])}
              onAnalysisAdded={(a) => setAnalyses((p) => [a, ...p])}
              onNotify={notify}
            />
          )}

          {activeTab === 'multimodal' && (
            <MultimodalVerificationView
              uid={user.uid}
              organizationId={organization.orgId}
              cases={cases}
              evidenceList={evidenceList}
              onEvidenceAdded={(ev) => setEvidenceList((p) => [ev, ...p])}
              onAnalysisAdded={(a) => setAnalyses((p) => [a, ...p])}
              onNotify={notify}
            />
          )}

          {activeTab === 'vault' && (
            <EvidenceVaultView
              uid={user.uid}
              organizationId={organization.orgId}
              cases={cases}
              evidenceList={evidenceList}
              onEvidenceAdded={(ev) => setEvidenceList((p) => [ev, ...p])}
              onNotify={notify}
            />
          )}

          {activeTab === 'cases' && (
            <InvestigationCasesView
              uid={user.uid}
              organizationId={organization.orgId}
              cases={cases}
              evidenceList={evidenceList}
              analyses={analyses}
              onCaseCreated={(c) => setCases((p) => [c, ...p])}
              onCaseStatusChanged={handleCaseStatusChanged}
              onNotify={notify}
            />
          )}

          {activeTab === 'comparison' && (
            <MediaComparisonView evidenceList={evidenceList} analyses={analyses} onNotify={notify} />
          )}

          {activeTab === 'assistant' && (
            <AiForensicAssistantView
              cases={cases}
              evidenceList={evidenceList}
              analyses={analyses}
            />
          )}

          {activeTab === 'reports' && (
            <ReportsView
              uid={user.uid}
              cases={cases}
              evidenceList={evidenceList}
              analyses={analyses}
              onNotify={notify}
            />
          )}

          {activeTab === 'performance' && <ModelPerformanceView analyses={analyses} />}

          {activeTab === 'settings' && (
            <SettingsView
              uid={user.uid}
              profile={profile}
              organization={organization}
              apiKeys={apiKeys}
              onApiKeyAdded={(k) => setApiKeys((p) => [k, ...p])}
              onApiKeyRevoked={(id) =>
                setApiKeys((p) =>
                  p.map((item) => (item.keyId === id ? { ...item, status: 'revoked' } : item))
                )
              }
              onNotify={notify}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <TruthLensConsole />
      </AuthProvider>
    </ErrorBoundary>
  );
}
