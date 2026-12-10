import { analyzeAudioBuffer, type AudioForensicResult } from './audioEngine.ts';
import { calibrateForensicScore, type CalibratedPrediction } from './calibration.ts';
import type { SignalContribution } from './imageEngine.ts';
import { analyzeVideoBuffer, type SampledVideoFrameInput, type VideoForensicResult } from './videoEngine.ts';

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

export function analyzeMultimodalMedia(params: {
  videoBuffer: Buffer;
  videoMimeType: string;
  audioBuffer?: Buffer;
  audioMimeType?: string;
  sampledFrames?: SampledVideoFrameInput[];
  clientPcmSamples?: number[];
  clientSampleRate?: number;
  clientDurationSec?: number;
}): MultimodalForensicResult {
  const startedAt = performance.now();

  const independentVideo = analyzeVideoBuffer({
    buffer: params.videoBuffer,
    mimeType: params.videoMimeType,
    sampledFrames: params.sampledFrames,
    maxFrames: 10,
  });

  const independentAudio = analyzeAudioBuffer({
    buffer: params.audioBuffer ?? params.videoBuffer,
    mimeType: params.audioMimeType ?? 'audio/mp4',
    clientPcmSamples: params.clientPcmSamples,
    clientSampleRate: params.clientSampleRate,
    clientDurationSec: params.clientDurationSec,
  });

  // Cross-modal temporal envelope correlation between visual frame deltas & Mel energy contour
  const videoDeltas = independentVideo.frameTimeline.map((f) => f.temporalDelta);
  const audioEnergies = independentAudio.melSpectrogram.map(
    (row) => row.reduce((a, b) => a + b, 0) / Math.max(1, row.length)
  );

  const n = Math.min(videoDeltas.length, audioEnergies.length);
  let temporalCorrelation = 0.5;
  let estimatedSyncOffsetMs = 0;

  if (n >= 3) {
    const vSlice = videoDeltas.slice(0, n);
    const aSlice = audioEnergies.slice(0, n);
    const vMean = vSlice.reduce((a, b) => a + b, 0) / n;
    const aMean = aSlice.reduce((a, b) => a + b, 0) / n;

    let num = 0;
    let denV = 0;
    let denA = 0;
    for (let i = 0; i < n; i++) {
      const dv = vSlice[i] - vMean;
      const da = aSlice[i] - aMean;
      num += dv * da;
      denV += dv * dv;
      denA += da * da;
    }
    const denom = Math.sqrt(denV * denA);
    temporalCorrelation = denom > 1e-6 ? Number(((num / denom + 1) / 2).toFixed(3)) : 0.5;

    // Estimate peak lag offset in steps (~180ms per step)
    let bestLag = 0;
    let bestCorr = -Infinity;
    for (let lag = -2; lag <= 2; lag++) {
      let c = 0;
      for (let i = 0; i < n; i++) {
        const j = i + lag;
        if (j >= 0 && j < n) {
          c += (vSlice[i] - vMean) * (aSlice[j] - aMean);
        }
      }
      if (c > bestCorr) {
        bestCorr = c;
        bestLag = lag;
      }
    }
    estimatedSyncOffsetMs = bestLag * 180;
  }

  const syncDriftDetected = Math.abs(estimatedSyncOffsetMs) >= 180 || temporalCorrelation < 0.35;
  const syncAdvisory = syncDriftDetected
    ? 'Observed A/V timing offset or low cross-modal envelope correlation. NOTE: Legitimate video editing, dubbing, re-encoding, or Bluetooth/camera latency frequently causes sync offsets — synchronization difference alone is NOT classified as a deepfake.'
    : 'Audio speech energy and visual temporal transitions remain broadly aligned within baseline tolerance.';

  // Policy enforcement: sync drift has minimal weight and never forces a deepfake verdict alone
  const videoWeight = 0.48;
  const audioWeight = 0.42;
  const crossModalWeight = 0.1;

  const crossModalAnomaly = syncDriftDetected ? 0.56 : 0.32;
  const rawCombined =
    independentVideo.calibration.calibratedScore * videoWeight +
    independentAudio.calibration.calibratedScore * audioWeight +
    crossModalAnomaly * crossModalWeight;

  const calibration = calibrateForensicScore({
    rawManipulationScore: rawCombined,
    temperature: 1.35,
    degradationPenalty:
      Math.max(
        independentVideo.calibration.uncertaintyMargin,
        independentAudio.calibration.uncertaintyMargin
      ) * 0.35,
  });

  const signals: SignalContribution[] = [
    {
      signal: 'Independent Video Assessment',
      value: independentVideo.calibration.calibratedScore,
      weight: videoWeight,
      contribution: Number((independentVideo.calibration.calibratedScore * videoWeight).toFixed(3)),
      interpretation: independentVideo.summary,
    },
    {
      signal: 'Independent Audio Assessment',
      value: independentAudio.calibration.calibratedScore,
      weight: audioWeight,
      contribution: Number((independentAudio.calibration.calibratedScore * audioWeight).toFixed(3)),
      interpretation: independentAudio.summary,
    },
    {
      signal: 'Cross-Modal Temporal Alignment (Advisory)',
      value: crossModalAnomaly,
      weight: crossModalWeight,
      contribution: Number((crossModalAnomaly * crossModalWeight).toFixed(3)),
      interpretation: syncAdvisory,
    },
  ];

  return {
    engineModule: 'multimodal',
    modelVersion: 'TruthLens-MM-Baseline-v1.0 (LateFusion+SyncAdvisory)',
    modelStatus: 'baseline',
    inferenceTimeMs: Math.max(1, Math.round(performance.now() - startedAt)),
    independentVideo,
    independentAudio,
    crossModalAlignment: {
      estimatedSyncOffsetMs,
      temporalCorrelation,
      syncDriftDetected,
      syncAdvisory,
    },
    calibration,
    signals,
    summary: `Multimodal fusion combined independent Video (${(independentVideo.calibration.calibratedScore * 100).toFixed(1)}%) and Audio (${(independentAudio.calibration.calibratedScore * 100).toFixed(1)}%) branches into calibrated risk ${(calibration.calibratedScore * 100).toFixed(1)}% ± ${(calibration.uncertaintyMargin * 100).toFixed(1)}%.`,
    limitations:
      'Late-fusion baseline combines CPU visual keyframe and Mel-spectral branches without lip-landmark phoneme cross-attention. Sync offsets are strictly advisory and never treated as proof of deepfake manipulation; pending FakeAVCeleb cross-attention training.',
  };
}
