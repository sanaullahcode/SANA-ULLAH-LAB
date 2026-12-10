import { calibrateForensicScore, type CalibratedPrediction } from './calibration.ts';
import { analyzeImageBuffer, type SignalContribution } from './imageEngine.ts';
import { hammingDistanceHex } from './mediaIntelligence.ts';

export interface SampledVideoFrameInput {
  timestampSec: number;
  jpegBase64: string;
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

export interface VideoContainerMetadata {
  mimeType: string;
  byteSize: number;
  majorBrand: string | null;
  durationSec: number | null;
  atomBoxes: string[];
  hasAudioTrackHint: boolean;
  hasVideoTrackHint: boolean;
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
  container: VideoContainerMetadata;
  calibration: CalibratedPrediction;
  frameTimeline: FrameTimelinePoint[];
  suspiciousFrames: FrameTimelinePoint[];
  signals: SignalContribution[];
  summary: string;
  limitations: string;
}

export function inspectVideoContainer(buffer: Buffer, mimeType: string): VideoContainerMetadata {
  const atomBoxes: string[] = [];
  let majorBrand: string | null = null;
  let durationSec: number | null = null;
  let hasAudioTrackHint = false;
  let hasVideoTrackHint = false;

  if (mimeType === 'video/mp4' || mimeType === 'video/quicktime') {
    if (buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
      majorBrand = buffer.subarray(8, 12).toString('ascii').replace(/[^\x20-\x7e]/g, '');
    }
    let offset = 0;
    while (offset + 8 <= buffer.length && atomBoxes.length < 32) {
      const size = buffer.readUInt32BE(offset);
      const boxType = buffer.subarray(offset + 4, offset + 8).toString('ascii');
      if (/^[a-zA-Z0-9 ]{4}$/.test(boxType)) {
        atomBoxes.push(boxType.trim());
      }
      if (size < 8) break;
      offset += size;
    }
    const scanLen = Math.min(buffer.length, 262144);
    const asciiScan = buffer.subarray(0, scanLen).toString('latin1');
    hasAudioTrackHint = asciiScan.includes('soun') || asciiScan.includes('mp4a');
    hasVideoTrackHint = asciiScan.includes('vide') || asciiScan.includes('avc1') || asciiScan.includes('hvc1');

    const mvhdIdx = buffer.indexOf('mvhd');
    if (mvhdIdx !== -1 && mvhdIdx + 24 < buffer.length) {
      const version = buffer[mvhdIdx + 4];
      if (version === 0 && mvhdIdx + 24 <= buffer.length) {
        const timescale = buffer.readUInt32BE(mvhdIdx + 16);
        const duration = buffer.readUInt32BE(mvhdIdx + 20);
        if (timescale > 0 && duration > 0) {
          durationSec = Number((duration / timescale).toFixed(2));
        }
      }
    }
  } else if (mimeType === 'video/webm') {
    atomBoxes.push('EBML', 'Segment');
    const scanLen = Math.min(buffer.length, 131072);
    const asciiScan = buffer.subarray(0, scanLen).toString('latin1');
    hasVideoTrackHint = asciiScan.includes('V_VP8') || asciiScan.includes('V_VP9') || asciiScan.includes('V_AV1');
    hasAudioTrackHint = asciiScan.includes('A_OPUS') || asciiScan.includes('A_VORBIS');
  }

  return {
    mimeType,
    byteSize: buffer.length,
    majorBrand,
    durationSec,
    atomBoxes,
    hasAudioTrackHint,
    hasVideoTrackHint,
  };
}

function computeChunkEntropy(slice: Buffer): number {
  if (slice.length === 0) return 0;
  const counts = new Uint32Array(256);
  for (let i = 0; i < slice.length; i++) {
    counts[slice[i]] += 1;
  }
  let entropy = 0;
  for (let i = 0; i < 256; i++) {
    if (counts[i] > 0) {
      const p = counts[i] / slice.length;
      entropy -= p * Math.log2(p);
    }
  }
  return entropy / 8; // Normalized 0..1
}

export function analyzeVideoBuffer(params: {
  buffer: Buffer;
  mimeType: string;
  sampledFrames?: SampledVideoFrameInput[];
  maxFrames?: number;
}): VideoForensicResult {
  const startedAt = performance.now();
  const maxFrames = Math.min(16, Math.max(1, params.maxFrames ?? 8));
  const container = inspectVideoContainer(params.buffer, params.mimeType);

  const validFrames = (params.sampledFrames ?? []).slice(0, maxFrames);

  if (validFrames.length > 0) {
    const timeline: FrameTimelinePoint[] = [];
    let prevScore: number | null = null;
    let prevHash: string | null = null;
    let temporalSpikeSum = 0;
    let frameScoreSum = 0;

    for (let i = 0; i < validFrames.length; i++) {
      const frame = validFrames[i];
      const rawBytes = Buffer.from(frame.jpegBase64.replace(/^data:image\/\w+;base64,/, ''), 'base64');
      const imgRes = analyzeImageBuffer(rawBytes, 'image/jpeg');
      const score = imgRes.calibration.calibratedScore;
      const hashDelta = prevHash ? hammingDistanceHex(prevHash, imgRes.perceptualDHash) / 64 : 0;
      const scoreJump = prevScore !== null ? Math.abs(score - prevScore) : 0;
      const temporalDelta = Number(Math.min(1, scoreJump * 1.8 + hashDelta * 0.6).toFixed(4));

      const flagged = score >= 0.62 || temporalDelta >= 0.38;
      timeline.push({
        frameIndex: i,
        timestampSec: Number(frame.timestampSec.toFixed(2)),
        frameScore: score,
        temporalDelta,
        dHash: imgRes.perceptualDHash,
        flagged,
        note: flagged
          ? 'Elevated spatial residual or abrupt inter-frame consistency shift'
          : 'Frame residual and temporal continuity within nominal baseline range',
      });

      frameScoreSum += score;
      temporalSpikeSum += temporalDelta;
      prevScore = score;
      prevHash = imgRes.perceptualDHash;
    }

    const avgFrameScore = frameScoreSum / timeline.length;
    const avgTemporalDelta = timeline.length > 1 ? temporalSpikeSum / (timeline.length - 1) : 0;
    const suspiciousFrames = timeline.filter((pt) => pt.flagged);
    const suspiciousRatio = suspiciousFrames.length / timeline.length;

    const rawVideoScore = avgFrameScore * 0.55 + Math.min(1, avgTemporalDelta * 1.5) * 0.25 + suspiciousRatio * 0.2;
    const calibration = calibrateForensicScore({
      rawManipulationScore: rawVideoScore,
      temperature: 1.35,
      degradationPenalty: timeline.length < 4 ? 0.08 : 0.03,
    });

    const signals: SignalContribution[] = [
      {
        signal: 'Sampled Frame Spatial Artifacts',
        value: Number(avgFrameScore.toFixed(3)),
        weight: 0.55,
        contribution: Number((avgFrameScore * 0.55).toFixed(3)),
        interpretation: `Mean calibrated residual risk across ${timeline.length} sampled keyframes.`,
      },
      {
        signal: 'Inter-Frame Temporal Consistency',
        value: Number(avgTemporalDelta.toFixed(3)),
        weight: 0.25,
        contribution: Number((avgTemporalDelta * 0.25).toFixed(3)),
        interpretation:
          avgTemporalDelta > 0.28
            ? 'Detected abrupt inter-frame residual or perceptual hash jumps across consecutive keyframes.'
            : 'Temporal transitions between sampled keyframes remain steady.',
      },
      {
        signal: 'Flagged Keyframe Concentration',
        value: Number(suspiciousRatio.toFixed(3)),
        weight: 0.2,
        contribution: Number((suspiciousRatio * 0.2).toFixed(3)),
        interpretation: `${suspiciousFrames.length} of ${timeline.length} sampled keyframes exceeded baseline threshold.`,
      },
    ];

    return {
      engineModule: 'video',
      modelVersion: 'TruthLens-Vid-Baseline-v1.0 (Keyframes+TemporalDelta)',
      modelStatus: 'baseline',
      inferenceTimeMs: Math.max(1, Math.round(performance.now() - startedAt)),
      samplingConfig: {
        requestedMaxFrames: maxFrames,
        sampledFrameCount: timeline.length,
        samplingMode: 'client_decoded_keyframes',
      },
      container,
      calibration,
      frameTimeline: timeline,
      suspiciousFrames,
      signals,
      summary: `Sampled ${timeline.length} keyframes (${container.durationSec ? `${container.durationSec}s` : 'duration unindexed'}). Calibrated video risk: ${(calibration.calibratedScore * 100).toFixed(1)}% ± ${(calibration.uncertaintyMargin * 100).toFixed(1)}%. Flagged ${suspiciousFrames.length} suspicious frame(s).`,
      limitations:
        'CPU baseline inspects configurable sampled keyframes rather than all 30/60 FPS frames. H.264/VP9 inter-frame compression and rapid camera cuts can raise temporal delta; pending Temporal Transformer weights trained on FaceForensics++/DFDC.',
    };
  }

  // Server-only fallback when no browser-decoded keyframes were supplied
  const chunkCount = Math.min(maxFrames, 8);
  const chunkSize = Math.max(256, Math.floor(params.buffer.length / chunkCount));
  const timeline: FrameTimelinePoint[] = [];
  let prevEntropy: number | null = null;
  let deltaSum = 0;

  for (let i = 0; i < chunkCount; i++) {
    const start = i * chunkSize;
    const end = Math.min(params.buffer.length, start + chunkSize);
    const entropy = computeChunkEntropy(params.buffer.subarray(start, end));
    const delta = prevEntropy !== null ? Math.abs(entropy - prevEntropy) : 0;
    const chunkScore = Number(Math.min(0.85, Math.max(0.2, 0.35 + delta * 2.2)).toFixed(4));
    const flagged = delta > 0.08;
    timeline.push({
      frameIndex: i,
      timestampSec: container.durationSec ? Number(((i / chunkCount) * container.durationSec).toFixed(2)) : i,
      frameScore: chunkScore,
      temporalDelta: Number(delta.toFixed(4)),
      dHash: 'container_chunk',
      flagged,
      note: 'Container stream segment entropy baseline (decode video in browser console for pixel-level keyframe inspection)',
    });
    deltaSum += delta;
    prevEntropy = entropy;
  }

  const avgDelta = chunkCount > 1 ? deltaSum / (chunkCount - 1) : 0;
  const calibration = calibrateForensicScore({
    rawManipulationScore: 0.46 + Math.min(0.25, avgDelta * 1.5),
    temperature: 1.45,
    degradationPenalty: 0.16,
  });

  return {
    engineModule: 'video',
    modelVersion: 'TruthLens-Vid-Baseline-v1.0 (ContainerStreamFallback)',
    modelStatus: 'baseline',
    inferenceTimeMs: Math.max(1, Math.round(performance.now() - startedAt)),
    samplingConfig: {
      requestedMaxFrames: maxFrames,
      sampledFrameCount: timeline.length,
      samplingMode: 'container_chunk_fallback',
    },
    container,
    calibration,
    frameTimeline: timeline,
    suspiciousFrames: timeline.filter((t) => t.flagged),
    signals: [
      {
        signal: 'Container Bitstream Variance',
        value: Number(avgDelta.toFixed(3)),
        weight: 1.0,
        contribution: Number(avgDelta.toFixed(3)),
        interpretation: 'Analyzed container atoms and bitstream entropy without decoded pixel frames.',
      },
    ],
    summary: `Container-level video inspection completed across ${timeline.length} stream segments. Uncertainty is elevated because pixel keyframes were not decoded.`,
    limitations:
      'Pure container-level fallback has high epistemic uncertainty. Run analysis from the Video Intelligence UI to extract decoded browser keyframes for pixel-level ELA and temporal consistency inspection.',
  };
}
