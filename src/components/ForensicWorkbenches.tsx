import { useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  AudioLines,
  Film,
  Image as ImageIcon,
  Layers,
  Play,
  Upload,
} from 'lucide-react';
import {
  ingestEvidenceFile,
  runAudioAnalysis,
  runImageAnalysis,
  runMultimodalAnalysis,
  runVideoAnalysis,
} from '../services/apiClient';
import {
  persistForensicAnalysis,
  persistIngestedEvidence,
  updateEvidencePerceptualHash,
} from '../services/firestoreService';
import { extractBrowserAudioPcm, extractSampledVideoKeyframes } from '../services/mediaExtractor';
import type {
  AnalysisRecord,
  AudioForensicResult,
  EvidenceItem,
  ImageForensicResult,
  InvestigationCase,
  MultimodalForensicResult,
  VideoForensicResult,
} from '../types/forensics';
import { CalibrationCard } from './CalibrationGauge';
import {
  ImageHeatmapOverlay,
  MelSpectrogramViewer,
  VideoTimelineChart,
} from './ForensicVisualizers';

interface WorkbenchProps {
  uid: string;
  organizationId: string;
  cases: InvestigationCase[];
  evidenceList: EvidenceItem[];
  onEvidenceAdded: (ev: EvidenceItem) => void;
  onAnalysisAdded: (ana: AnalysisRecord) => void;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export function ImageForensicsView({
  uid,
  organizationId,
  cases,
  evidenceList,
  onEvidenceAdded,
  onAnalysisAdded,
  onNotify,
}: WorkbenchProps) {
  const imageEvidence = evidenceList.filter((e) => e.mediaType === 'image');
  const [selectedCaseId, setSelectedCaseId] = useState(cases[0]?.caseId ?? '');
  const [selectedEvidenceId, setSelectedEvidenceId] = useState(imageEvidence[0]?.evidenceId ?? '');
  const effectiveCaseId = selectedCaseId || cases[0]?.caseId || '';
  const effectiveEvidenceId = selectedEvidenceId || imageEvidence[0]?.evidenceId || '';
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [result, setResult] = useState<ImageForensicResult | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleUploadAndAnalyze = async (e: FormEvent) => {
    e.preventDefault();
    if (!effectiveCaseId || !uploadFile) return;
    setBusy(true);
    try {
      const receipt = await ingestEvidenceFile({
        organizationId,
        caseId: effectiveCaseId,
        file: uploadFile,
      });
      const { evidence } = await persistIngestedEvidence({ uid, receipt });
      onEvidenceAdded(evidence);
      setSelectedEvidenceId(evidence.evidenceId);

      if (previewUrl) URL.revokeObjectURL(previewUrl);
      const objUrl = URL.createObjectURL(uploadFile);
      setPreviewUrl(objUrl);

      const res = await runImageAnalysis({
        storageKey: evidence.sanitizedStorageKey,
        expectedSha256: evidence.sha256Hash,
      });
      setResult(res);

      await updateEvidencePerceptualHash({
        evidenceId: evidence.evidenceId,
        perceptualHash: res.perceptualDHash,
      });
      const ana = await persistForensicAnalysis({
        uid,
        evidence: { ...evidence, perceptualHash: res.perceptualDHash },
        engineModule: 'image',
        modelVersion: res.modelVersion,
        modelStatus: res.modelStatus,
        calibration: res.calibration,
        summary: res.summary,
        limitations: res.limitations,
        inferenceTimeMs: res.inferenceTimeMs,
        signals: res.signals,
      });
      onAnalysisAdded(ana);
      onNotify('success', `Image forensics completed for ${evidence.evidenceCode}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Image analysis failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleAnalyzeExisting = async () => {
    const ev = imageEvidence.find((i) => i.evidenceId === effectiveEvidenceId);
    if (!ev) return;
    setBusy(true);
    try {
      const res = await runImageAnalysis({
        storageKey: ev.sanitizedStorageKey,
        expectedSha256: ev.sha256Hash,
      });
      setResult(res);
      await updateEvidencePerceptualHash({
        evidenceId: ev.evidenceId,
        perceptualHash: res.perceptualDHash,
      });
      const ana = await persistForensicAnalysis({
        uid,
        evidence: { ...ev, perceptualHash: res.perceptualDHash },
        engineModule: 'image',
        modelVersion: res.modelVersion,
        modelStatus: res.modelStatus,
        calibration: res.calibration,
        summary: res.summary,
        limitations: res.limitations,
        inferenceTimeMs: res.inferenceTimeMs,
        signals: res.signals,
      });
      onAnalysisAdded(ana);
      onNotify('success', `Image forensics completed for ${ev.evidenceCode}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Image analysis failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-6">
        <div className="flex items-center gap-2.5 mb-4">
          <ImageIcon className="w-5 h-5 text-cyan-400" />
          <h2 className="text-base font-semibold text-white">Module A: Image Forensics Engine</h2>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={handleUploadAndAnalyze} className="space-y-3">
            <div className="text-xs font-medium text-slate-300">
              Option 1: Ingest New Image & Analyze
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={effectiveCaseId}
                onChange={(e) => setSelectedCaseId(e.target.value)}
                className="px-3 py-2 rounded-lg bg-[#070B14] border border-slate-700 text-xs text-white"
              >
                <option value="">{cases.length === 0 ? 'Create a case first...' : 'Select target case...'}</option>
                {cases.map((c) => (
                  <option key={c.caseId} value={c.caseId}>
                    {c.caseCode} — {c.title}
                  </option>
                ))}
              </select>

              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
                className="text-xs text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-slate-800 file:text-cyan-300 cursor-pointer"
              />
            </div>
            <button
              type="submit"
              disabled={busy || !effectiveCaseId || !uploadFile}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-medium transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              {busy ? 'Running ELA & Frequency Analysis...' : 'Ingest & Run Image Forensics'}
            </button>
          </form>

          <div className="space-y-3">
            <div className="text-xs font-medium text-slate-300">
              Option 2: Re-Analyze Existing Vault Image ({imageEvidence.length})
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={effectiveEvidenceId}
                onChange={(e) => {
                  setSelectedEvidenceId(e.target.value);
                  setPreviewUrl(null);
                }}
                className="flex-1 min-w-[200px] px-3 py-2 rounded-lg bg-[#070B14] border border-slate-700 text-xs text-white"
              >
                <option value="">Select vault image...</option>
                {imageEvidence.map((ev) => (
                  <option key={ev.evidenceId} value={ev.evidenceId}>
                    {ev.evidenceCode} — {ev.originalFilename}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={busy || !effectiveEvidenceId}
                onClick={handleAnalyzeExisting}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-cyan-300 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Analyze Vault Item
              </button>
            </div>
          </div>
        </div>
      </div>

      {result && (
        <>
          <CalibrationCard
            title="Image Authenticity & Manipulation Baseline"
            modelVersion={result.modelVersion}
            modelStatus={result.modelStatus}
            inferenceTimeMs={result.inferenceTimeMs}
            calibration={result.calibration}
            summary={result.summary}
            limitations={result.limitations}
            signals={result.signals}
          />

          <ImageHeatmapOverlay
            previewUrl={previewUrl}
            heatmapGrid={result.heatmapGrid}
            suspiciousRegions={result.suspiciousRegions}
          />

          <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-6 space-y-3">
            <h3 className="text-sm font-semibold text-white">Extracted Metadata & Fingerprint</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-[#070B14] border border-slate-800">
                <div className="text-slate-400">Dimensions</div>
                <div className="font-mono text-white mt-0.5">
                  {result.metadata.width} × {result.metadata.height}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#070B14] border border-slate-800">
                <div className="text-slate-400">Perceptual dHash</div>
                <div className="font-mono text-cyan-300 mt-0.5">{result.perceptualDHash}</div>
              </div>
              <div className="p-3 rounded-lg bg-[#070B14] border border-slate-800">
                <div className="text-slate-400">Camera Device</div>
                <div className="text-white mt-0.5 truncate">
                  {result.metadata.cameraMake
                    ? `${result.metadata.cameraMake} ${result.metadata.cameraModel ?? ''}`
                    : 'Not present'}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#070B14] border border-slate-800">
                <div className="text-slate-400">Software Tag</div>
                <div className="text-white mt-0.5 truncate">
                  {result.metadata.softwareTag ?? 'None detected'}
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export function VideoIntelligenceView({
  uid,
  organizationId,
  cases,
  evidenceList,
  onEvidenceAdded,
  onAnalysisAdded,
  onNotify,
}: WorkbenchProps) {
  const videoEvidence = evidenceList.filter((e) => e.mediaType === 'video');
  const [selectedCaseId, setSelectedCaseId] = useState(cases[0]?.caseId ?? '');
  const [selectedEvidenceId, setSelectedEvidenceId] = useState(videoEvidence[0]?.evidenceId ?? '');
  const effectiveCaseId = selectedCaseId || cases[0]?.caseId || '';
  const effectiveEvidenceId = selectedEvidenceId || videoEvidence[0]?.evidenceId || '';
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [maxFrames, setMaxFrames] = useState(8);
  const [frameThumbnails, setFrameThumbnails] = useState<string[]>([]);
  const [result, setResult] = useState<VideoForensicResult | null>(null);
  const [busy, setBusy] = useState(false);

  const handleUploadAndAnalyze = async (e: FormEvent) => {
    e.preventDefault();
    if (!effectiveCaseId || !uploadFile) return;
    setBusy(true);
    try {
      const [receipt, sampledFrames] = await Promise.all([
        ingestEvidenceFile({ organizationId, caseId: effectiveCaseId, file: uploadFile }),
        extractSampledVideoKeyframes(uploadFile, maxFrames),
      ]);
      const { evidence } = await persistIngestedEvidence({ uid, receipt });
      onEvidenceAdded(evidence);
      setSelectedEvidenceId(evidence.evidenceId);
      setFrameThumbnails(sampledFrames.map((f) => f.jpegBase64));

      const res = await runVideoAnalysis({
        storageKey: evidence.sanitizedStorageKey,
        expectedSha256: evidence.sha256Hash,
        maxFrames,
        sampledFrames: sampledFrames.length > 0 ? sampledFrames : undefined,
      });
      setResult(res);

      const ana = await persistForensicAnalysis({
        uid,
        evidence,
        engineModule: 'video',
        modelVersion: res.modelVersion,
        modelStatus: res.modelStatus,
        calibration: res.calibration,
        summary: res.summary,
        limitations: res.limitations,
        inferenceTimeMs: res.inferenceTimeMs,
        signals: res.signals,
      });
      onAnalysisAdded(ana);
      onNotify('success', `Video intelligence completed (${res.samplingConfig.sampledFrameCount} frames sampled).`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Video analysis failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleAnalyzeExisting = async () => {
    const ev = videoEvidence.find((v) => v.evidenceId === effectiveEvidenceId);
    if (!ev) return;
    setBusy(true);
    setFrameThumbnails([]);
    try {
      const res = await runVideoAnalysis({
        storageKey: ev.sanitizedStorageKey,
        expectedSha256: ev.sha256Hash,
        maxFrames,
      });
      setResult(res);
      const ana = await persistForensicAnalysis({
        uid,
        evidence: ev,
        engineModule: 'video',
        modelVersion: res.modelVersion,
        modelStatus: res.modelStatus,
        calibration: res.calibration,
        summary: res.summary,
        limitations: res.limitations,
        inferenceTimeMs: res.inferenceTimeMs,
        signals: res.signals,
      });
      onAnalysisAdded(ana);
      onNotify('success', `Video container analysis completed for ${ev.evidenceCode}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Video analysis failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Film className="w-5 h-5 text-cyan-400" />
            <h2 className="text-base font-semibold text-white">Module B: Video Intelligence Engine</h2>
          </div>

          <label className="flex items-center gap-3 text-xs text-slate-300">
            <span>Max Keyframes Sampled: <strong className="font-mono text-cyan-300">{maxFrames}</strong></span>
            <input
              type="range"
              min={4}
              max={16}
              step={2}
              value={maxFrames}
              onChange={(e) => setMaxFrames(Number(e.target.value))}
              className="w-28 accent-cyan-500"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={handleUploadAndAnalyze} className="space-y-3">
            <div className="text-xs font-medium text-slate-300">
              Option 1: Ingest Video & Sample Keyframes on CPU
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={effectiveCaseId}
                onChange={(e) => setSelectedCaseId(e.target.value)}
                className="px-3 py-2 rounded-lg bg-[#070B14] border border-slate-700 text-xs text-white"
              >
                <option value="">{cases.length === 0 ? 'Create a case first...' : 'Select target case...'}</option>
                {cases.map((c) => (
                  <option key={c.caseId} value={c.caseId}>
                    {c.caseCode} — {c.title}
                  </option>
                ))}
              </select>
              <input
                type="file"
                accept="video/mp4,video/webm,video/quicktime"
                onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
                className="text-xs text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-slate-800 file:text-cyan-300 cursor-pointer"
              />
            </div>
            <button
              type="submit"
              disabled={busy || !effectiveCaseId || !uploadFile}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-medium transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              {busy ? 'Sampling Keyframes & Scoring...' : 'Ingest & Run Video Intelligence'}
            </button>
          </form>

          <div className="space-y-3">
            <div className="text-xs font-medium text-slate-300">
              Option 2: Inspect Existing Vault Video ({videoEvidence.length})
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={effectiveEvidenceId}
                onChange={(e) => setSelectedEvidenceId(e.target.value)}
                className="flex-1 min-w-[200px] px-3 py-2 rounded-lg bg-[#070B14] border border-slate-700 text-xs text-white"
              >
                <option value="">Select vault video...</option>
                {videoEvidence.map((ev) => (
                  <option key={ev.evidenceId} value={ev.evidenceId}>
                    {ev.evidenceCode} — {ev.originalFilename}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={busy || !effectiveEvidenceId}
                onClick={handleAnalyzeExisting}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-cyan-300 text-xs font-medium transition-colors cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Analyze Vault Item
              </button>
            </div>
          </div>
        </div>
      </div>

      {result && (
        <>
          <CalibrationCard
            title="Video Temporal & Frame-Sampling Assessment"
            modelVersion={result.modelVersion}
            modelStatus={result.modelStatus}
            inferenceTimeMs={result.inferenceTimeMs}
            calibration={result.calibration}
            summary={result.summary}
            limitations={result.limitations}
            signals={result.signals}
          />

          <VideoTimelineChart timeline={result.frameTimeline} />

          <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-6 space-y-4">
            <h3 className="text-sm font-semibold text-white">
              Flagged Keyframes ({result.suspiciousFrames.length}) & Container Atoms
            </h3>
            <div className="text-xs text-slate-400">
              Atoms: <span className="font-mono text-slate-200">{result.container.atomBoxes.join(' · ') || 'N/A'}</span>
              {' · '}
              Sampling Mode: <span className="font-mono text-cyan-300">{result.samplingConfig.samplingMode}</span>
            </div>

            {frameThumbnails.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-medium text-slate-300">
                  Visual Keyframe Strip ({frameThumbnails.length} sampled)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
                  {result.frameTimeline.map((pt, idx) => {
                    const thumb = frameThumbnails[idx];
                    if (!thumb) return null;
                    return (
                      <div
                        key={pt.frameIndex}
                        className={`rounded-lg overflow-hidden border bg-[#070B14] ${
                          pt.flagged ? 'border-rose-500/80' : 'border-slate-800'
                        }`}
                      >
                        <img
                          src={thumb}
                          alt={`Sampled frame at ${pt.timestampSec}s`}
                          className="w-full h-20 object-cover block"
                        />
                        <div className="px-2 py-1 text-[11px] font-mono flex justify-between">
                          <span className="text-slate-300">{pt.timestampSec}s</span>
                          <span className={pt.flagged ? 'text-rose-300' : 'text-cyan-300'}>
                            {(pt.frameScore * 100).toFixed(0)}%
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {result.suspiciousFrames.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                {result.suspiciousFrames.map((f) => (
                  <div
                    key={f.frameIndex}
                    className="p-3 rounded-lg bg-[#070B14] border border-rose-500/30 text-xs space-y-1"
                  >
                    <div className="flex justify-between font-mono text-rose-300">
                      <span>Frame #{f.frameIndex + 1} @ {f.timestampSec}s</span>
                      <span>Score {(f.frameScore * 100).toFixed(1)}% · Δ {(f.temporalDelta * 100).toFixed(1)}%</span>
                    </div>
                    <p className="text-slate-400">{f.note}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export function AudioAnalysisView({
  uid,
  organizationId,
  cases,
  evidenceList,
  onEvidenceAdded,
  onAnalysisAdded,
  onNotify,
}: WorkbenchProps) {
  const audioEvidence = evidenceList.filter((e) => e.mediaType === 'audio');
  const [selectedCaseId, setSelectedCaseId] = useState(cases[0]?.caseId ?? '');
  const [selectedEvidenceId, setSelectedEvidenceId] = useState(audioEvidence[0]?.evidenceId ?? '');
  const effectiveCaseId = selectedCaseId || cases[0]?.caseId || '';
  const effectiveEvidenceId = selectedEvidenceId || audioEvidence[0]?.evidenceId || '';
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [result, setResult] = useState<AudioForensicResult | null>(null);
  const [busy, setBusy] = useState(false);

  const handleUploadAndAnalyze = async (e: FormEvent) => {
    e.preventDefault();
    if (!effectiveCaseId || !uploadFile) return;
    setBusy(true);
    try {
      const [receipt, pcm] = await Promise.all([
        ingestEvidenceFile({ organizationId, caseId: effectiveCaseId, file: uploadFile }),
        extractBrowserAudioPcm(uploadFile),
      ]);
      const { evidence } = await persistIngestedEvidence({ uid, receipt });
      onEvidenceAdded(evidence);
      setSelectedEvidenceId(evidence.evidenceId);

      const res = await runAudioAnalysis({
        storageKey: evidence.sanitizedStorageKey,
        expectedSha256: evidence.sha256Hash,
        ...(pcm
          ? {
              clientPcmSamples: pcm.pcmSamples,
              clientSampleRate: pcm.sampleRate,
              clientDurationSec: pcm.durationSec,
            }
          : {}),
      });
      setResult(res);

      const ana = await persistForensicAnalysis({
        uid,
        evidence,
        engineModule: 'audio',
        modelVersion: res.modelVersion,
        modelStatus: res.modelStatus,
        calibration: res.calibration,
        summary: res.summary,
        limitations: res.limitations,
        inferenceTimeMs: res.inferenceTimeMs,
        signals: res.signals,
      });
      onAnalysisAdded(ana);
      onNotify('success', `Audio spectrogram forensics completed for ${evidence.evidenceCode}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Audio analysis failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleAnalyzeExisting = async () => {
    const ev = audioEvidence.find((a) => a.evidenceId === effectiveEvidenceId);
    if (!ev) return;
    setBusy(true);
    try {
      const res = await runAudioAnalysis({
        storageKey: ev.sanitizedStorageKey,
        expectedSha256: ev.sha256Hash,
      });
      setResult(res);
      const ana = await persistForensicAnalysis({
        uid,
        evidence: ev,
        engineModule: 'audio',
        modelVersion: res.modelVersion,
        modelStatus: res.modelStatus,
        calibration: res.calibration,
        summary: res.summary,
        limitations: res.limitations,
        inferenceTimeMs: res.inferenceTimeMs,
        signals: res.signals,
      });
      onAnalysisAdded(ana);
      onNotify('success', `Audio forensics completed for ${ev.evidenceCode}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Audio analysis failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <AudioLines className="w-5 h-5 text-cyan-400" />
          <h2 className="text-base font-semibold text-white">Module C: Audio Authenticity Engine</h2>
        </div>

        <p className="text-xs text-slate-400">
          Analyzes synthetic speech and vocoder artifacts via 24-band Mel spectrograms and spectral
          flatness. Strictly does not perform speaker biometric identification.
        </p>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={handleUploadAndAnalyze} className="space-y-3">
            <div className="text-xs font-medium text-slate-300">
              Option 1: Ingest Audio & Compute Mel Spectrogram
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={effectiveCaseId}
                onChange={(e) => setSelectedCaseId(e.target.value)}
                className="px-3 py-2 rounded-lg bg-[#070B14] border border-slate-700 text-xs text-white"
              >
                <option value="">{cases.length === 0 ? 'Create a case first...' : 'Select target case...'}</option>
                {cases.map((c) => (
                  <option key={c.caseId} value={c.caseId}>
                    {c.caseCode} — {c.title}
                  </option>
                ))}
              </select>
              <input
                type="file"
                accept="audio/wav,audio/mpeg,audio/flac,audio/ogg,audio/mp4"
                onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
                className="text-xs text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-slate-800 file:text-cyan-300 cursor-pointer"
              />
            </div>
            <button
              type="submit"
              disabled={busy || !effectiveCaseId || !uploadFile}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-medium transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              {busy ? 'Computing FFT & Mel Spectrogram...' : 'Ingest & Run Audio Forensics'}
            </button>
          </form>

          <div className="space-y-3">
            <div className="text-xs font-medium text-slate-300">
              Option 2: Re-Analyze Existing Vault Audio ({audioEvidence.length})
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={effectiveEvidenceId}
                onChange={(e) => setSelectedEvidenceId(e.target.value)}
                className="flex-1 min-w-[200px] px-3 py-2 rounded-lg bg-[#070B14] border border-slate-700 text-xs text-white"
              >
                <option value="">Select vault audio...</option>
                {audioEvidence.map((ev) => (
                  <option key={ev.evidenceId} value={ev.evidenceId}>
                    {ev.evidenceCode} — {ev.originalFilename}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={busy || !effectiveEvidenceId}
                onClick={handleAnalyzeExisting}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-cyan-300 text-xs font-medium transition-colors cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Analyze Vault Item
              </button>
            </div>
          </div>
        </div>
      </div>

      {result && (
        <>
          <CalibrationCard
            title="Synthetic Speech & Audio Manipulation Assessment"
            modelVersion={result.modelVersion}
            modelStatus={result.modelStatus}
            inferenceTimeMs={result.inferenceTimeMs}
            calibration={result.calibration}
            summary={result.summary}
            limitations={result.limitations}
            signals={result.signals}
          />

          <MelSpectrogramViewer
            melSpectrogram={result.melSpectrogram}
            frequencyProfile={result.frequencyProfile}
          />

          {result.suspiciousSegments.length > 0 && (
            <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-6 space-y-3">
              <h3 className="text-sm font-semibold text-white">
                Flagged Audio Segments ({result.suspiciousSegments.length})
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {result.suspiciousSegments.map((seg, i) => (
                  <div key={i} className="p-3 rounded-lg bg-[#070B14] border border-amber-500/30 text-xs space-y-1">
                    <div className="flex justify-between font-mono text-amber-300">
                      <span>{seg.startSec}s – {seg.endSec}s</span>
                      <span>Anomaly {(seg.anomalyScore * 100).toFixed(0)}%</span>
                    </div>
                    <p className="text-slate-400">{seg.reason}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function MultimodalVerificationView({
  uid,
  organizationId,
  cases,
  evidenceList,
  onEvidenceAdded,
  onAnalysisAdded,
  onNotify,
}: WorkbenchProps) {
  const videoEvidence = evidenceList.filter((e) => e.mediaType === 'video');
  const audioEvidence = evidenceList.filter((e) => e.mediaType === 'audio');
  const [selectedCaseId, setSelectedCaseId] = useState(cases[0]?.caseId ?? '');
  const [uploadVideoFile, setUploadVideoFile] = useState<File | null>(null);
  const [selectedVideoId, setSelectedVideoId] = useState(videoEvidence[0]?.evidenceId ?? '');
  const effectiveCaseId = selectedCaseId || cases[0]?.caseId || '';
  const effectiveVideoId = selectedVideoId || videoEvidence[0]?.evidenceId || '';
  const [selectedAudioId, setSelectedAudioId] = useState('');
  const [result, setResult] = useState<MultimodalForensicResult | null>(null);
  const [busy, setBusy] = useState(false);

  const handleUploadAndVerify = async (e: FormEvent) => {
    e.preventDefault();
    if (!effectiveCaseId || !uploadVideoFile) return;
    setBusy(true);
    try {
      const [receipt, sampledFrames, pcm] = await Promise.all([
        ingestEvidenceFile({ organizationId, caseId: effectiveCaseId, file: uploadVideoFile }),
        extractSampledVideoKeyframes(uploadVideoFile, 8),
        extractBrowserAudioPcm(uploadVideoFile),
      ]);
      const { evidence } = await persistIngestedEvidence({ uid, receipt });
      onEvidenceAdded(evidence);
      setSelectedVideoId(evidence.evidenceId);

      const res = await runMultimodalAnalysis({
        storageKey: evidence.sanitizedStorageKey,
        expectedSha256: evidence.sha256Hash,
        sampledFrames: sampledFrames.length > 0 ? sampledFrames : undefined,
        ...(pcm
          ? {
              clientPcmSamples: pcm.pcmSamples,
              clientSampleRate: pcm.sampleRate,
              clientDurationSec: pcm.durationSec,
            }
          : {}),
      });
      setResult(res);

      const ana = await persistForensicAnalysis({
        uid,
        evidence,
        engineModule: 'multimodal',
        modelVersion: res.modelVersion,
        modelStatus: res.modelStatus,
        calibration: res.calibration,
        summary: res.summary,
        limitations: res.limitations,
        inferenceTimeMs: res.inferenceTimeMs,
        signals: res.signals,
      });
      onAnalysisAdded(ana);
      onNotify('success', `Multimodal A/V verification completed for ${evidence.evidenceCode}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Multimodal verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyVaultPair = async () => {
    const vid = videoEvidence.find((v) => v.evidenceId === effectiveVideoId);
    if (!vid) return;
    const aud = audioEvidence.find((a) => a.evidenceId === selectedAudioId);

    setBusy(true);
    try {
      const res = await runMultimodalAnalysis({
        storageKey: vid.sanitizedStorageKey,
        expectedSha256: vid.sha256Hash,
        ...(aud
          ? {
              audioStorageKey: aud.sanitizedStorageKey,
              audioExpectedSha256: aud.sha256Hash,
            }
          : {}),
      });
      setResult(res);
      const ana = await persistForensicAnalysis({
        uid,
        evidence: vid,
        engineModule: 'multimodal',
        modelVersion: res.modelVersion,
        modelStatus: res.modelStatus,
        calibration: res.calibration,
        summary: res.summary,
        limitations: res.limitations,
        inferenceTimeMs: res.inferenceTimeMs,
        signals: res.signals,
      });
      onAnalysisAdded(ana);
      onNotify('success', `Multimodal A/V assessment completed for ${vid.evidenceCode}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Multimodal verification failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <Layers className="w-5 h-5 text-cyan-400" />
          <h2 className="text-base font-semibold text-white">
            Module D: Multimodal Audio-Video Verification
          </h2>
        </div>

        <p className="text-xs text-slate-400">
          Evaluates audio and video modalities independently, then estimates cross-modal temporal
          alignment. Synchronization offsets are advisory and never auto-classified as deepfakes.
        </p>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={handleUploadAndVerify} className="space-y-3">
            <div className="text-xs font-medium text-slate-300">
              Option 1: Ingest Combined A/V Clip & Run Dual-Branch Verification
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={effectiveCaseId}
                onChange={(e) => setSelectedCaseId(e.target.value)}
                className="px-3 py-2 rounded-lg bg-[#070B14] border border-slate-700 text-xs text-white"
              >
                <option value="">{cases.length === 0 ? 'Create a case first...' : 'Select target case...'}</option>
                {cases.map((c) => (
                  <option key={c.caseId} value={c.caseId}>
                    {c.caseCode} — {c.title}
                  </option>
                ))}
              </select>
              <input
                type="file"
                accept="video/mp4,video/webm,video/quicktime"
                onChange={(e) => setUploadVideoFile(e.target.files?.[0] ?? null)}
                className="text-xs text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-slate-800 file:text-cyan-300 cursor-pointer"
              />
            </div>
            <button
              type="submit"
              disabled={busy || !effectiveCaseId || !uploadVideoFile}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-medium transition-colors cursor-pointer"
            >
              <Activity className="w-3.5 h-3.5" />
              {busy ? 'Running Dual-Branch Fusion...' : 'Ingest & Run Multimodal Verification'}
            </button>
          </form>

          <div className="space-y-3">
            <div className="text-xs font-medium text-slate-300">
              Option 2: Cross-Verify Existing Vault Video + Optional Audio Track
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={effectiveVideoId}
                onChange={(e) => setSelectedVideoId(e.target.value)}
                className="px-3 py-2 rounded-lg bg-[#070B14] border border-slate-700 text-xs text-white"
              >
                <option value="">Select vault video...</option>
                {videoEvidence.map((v) => (
                  <option key={v.evidenceId} value={v.evidenceId}>
                    {v.evidenceCode} — {v.originalFilename}
                  </option>
                ))}
              </select>
              <select
                value={selectedAudioId}
                onChange={(e) => setSelectedAudioId(e.target.value)}
                className="px-3 py-2 rounded-lg bg-[#070B14] border border-slate-700 text-xs text-white"
              >
                <option value="">Embedded audio track (default)</option>
                {audioEvidence.map((a) => (
                  <option key={a.evidenceId} value={a.evidenceId}>
                    {a.evidenceCode} — {a.originalFilename}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              disabled={busy || !effectiveVideoId}
              onClick={handleVerifyVaultPair}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-cyan-300 text-xs font-medium transition-colors cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              Verify Selected Vault Media
            </button>
          </div>
        </div>
      </div>

      {result && (
        <>
          <CalibrationCard
            title="Combined Multimodal Assessment"
            modelVersion={result.modelVersion}
            modelStatus={result.modelStatus}
            inferenceTimeMs={result.inferenceTimeMs}
            calibration={result.calibration}
            summary={result.summary}
            limitations={result.limitations}
            signals={result.signals}
          />

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-5">
              <div className="text-xs text-slate-400">Independent Video Branch</div>
              <div className="text-xl font-semibold text-white font-mono tabular-nums mt-1">
                {(result.independentVideo.calibration.calibratedScore * 100).toFixed(1)}%
              </div>
              <div className="text-xs text-slate-400 mt-1">
                ± {(result.independentVideo.calibration.uncertaintyMargin * 100).toFixed(1)}%
              </div>
            </div>

            <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-5">
              <div className="text-xs text-slate-400">Independent Audio Branch</div>
              <div className="text-xl font-semibold text-white font-mono tabular-nums mt-1">
                {(result.independentAudio.calibration.calibratedScore * 100).toFixed(1)}%
              </div>
              <div className="text-xs text-slate-400 mt-1">
                ± {(result.independentAudio.calibration.uncertaintyMargin * 100).toFixed(1)}%
              </div>
            </div>

            <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-5">
              <div className="text-xs text-slate-400">Estimated A/V Sync Offset</div>
              <div className="text-xl font-semibold text-cyan-300 font-mono tabular-nums mt-1">
                {result.crossModalAlignment.estimatedSyncOffsetMs} ms
              </div>
              <div className="text-xs text-slate-400 mt-1">
                Correlation: {result.crossModalAlignment.temporalCorrelation}
              </div>
            </div>
          </div>

          <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-5 text-xs text-slate-300">
            <strong className="text-cyan-300">Cross-Modal Sync Advisory: </strong>
            {result.crossModalAlignment.syncAdvisory}
          </div>
        </>
      )}
    </div>
  );
}
