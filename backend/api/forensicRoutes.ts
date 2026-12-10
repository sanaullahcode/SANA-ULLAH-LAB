import fs from 'node:fs/promises';
import { Router } from 'express';
import { z } from 'zod';
import type { ServerConfig } from '../core/config.ts';
import { analyzeAudioBuffer } from '../forensic/audioEngine.ts';
import { computeSha256Hex, timingSafeHashEquals } from '../forensic/hashing.ts';
import { analyzeImageBuffer } from '../forensic/imageEngine.ts';
import { comparePerceptualFingerprints } from '../forensic/mediaIntelligence.ts';
import { analyzeMultimodalMedia } from '../forensic/multimodalEngine.ts';
import { analyzeVideoBuffer } from '../forensic/videoEngine.ts';
import { detectMediaByMagicBytes, resolveConfinedVaultPath } from '../security/fileValidator.ts';
import type { AuthenticatedRequest } from '../security/authMiddleware.ts';

const BaseVaultTargetSchema = z.object({
  storageKey: z
    .string()
    .min(10)
    .max(255)
    .regex(/^[a-zA-Z0-9_-]{1,64}\/[a-f0-9-]{36}\.[a-z0-9]{2,5}$/),
  expectedSha256: z.string().length(64).regex(/^[a-f0-9]{64}$/i),
});

const VideoAnalyzeSchema = BaseVaultTargetSchema.extend({
  maxFrames: z.number().int().min(1).max(16).optional(),
  sampledFrames: z
    .array(
      z.object({
        timestampSec: z.number().min(0),
        jpegBase64: z.string().min(32).max(2_000_000),
      })
    )
    .max(16)
    .optional(),
});

const AudioAnalyzeSchema = BaseVaultTargetSchema.extend({
  clientPcmSamples: z.array(z.number().min(-2).max(2)).max(400_000).optional(),
  clientSampleRate: z.number().int().min(8000).max(96000).optional(),
  clientDurationSec: z.number().min(0).max(3600).optional(),
});

const MultimodalAnalyzeSchema = BaseVaultTargetSchema.extend({
  audioStorageKey: z
    .string()
    .min(10)
    .max(255)
    .regex(/^[a-zA-Z0-9_-]{1,64}\/[a-f0-9-]{36}\.[a-z0-9]{2,5}$/)
    .optional(),
  audioExpectedSha256: z.string().length(64).regex(/^[a-f0-9]{64}$/i).optional(),
  sampledFrames: VideoAnalyzeSchema.shape.sampledFrames,
  clientPcmSamples: AudioAnalyzeSchema.shape.clientPcmSamples,
  clientSampleRate: AudioAnalyzeSchema.shape.clientSampleRate,
  clientDurationSec: AudioAnalyzeSchema.shape.clientDurationSec,
});

const CompareMediaSchema = z.object({
  hashA: z.string().min(1).max(64),
  hashB: z.string().min(1).max(64),
  sha256A: z.string().length(64).regex(/^[a-f0-9]{64}$/i),
  sha256B: z.string().length(64).regex(/^[a-f0-9]{64}$/i),
});

async function loadVerifiedVaultMedia(
  vaultRootDir: string,
  storageKey: string,
  expectedSha256: string
): Promise<{ buffer: Buffer; mimeType: string }> {
  const targetPath = resolveConfinedVaultPath(vaultRootDir, storageKey);
  const buffer = await fs.readFile(targetPath);
  const actualHash = computeSha256Hex(buffer);
  if (!timingSafeHashEquals(actualHash, expectedSha256)) {
    throw new Error('HASH_MISMATCH');
  }
  const detected = detectMediaByMagicBytes(buffer);
  if (!detected) {
    throw new Error('UNSUPPORTED_MEDIA');
  }
  return { buffer, mimeType: detected.mimeType };
}

function sendForensicError(res: { status: (code: number) => { json: (body: unknown) => void } }, err: unknown, context: string): void {
  const code = (err as NodeJS.ErrnoException)?.code;
  const msg = err instanceof Error ? err.message : '';
  if (msg === 'HASH_MISMATCH') {
    res.status(409).json({ error: `Vault integrity check failed before ${context}; SHA-256 mismatch.` });
    return;
  }
  if (msg === 'UNSUPPORTED_MEDIA') {
    res.status(415).json({ error: 'Stored evidence binary has an unsupported media signature.' });
    return;
  }
  if (code === 'ENOENT') {
    res.status(404).json({ error: 'Evidence binary unavailable in vault storage. Re-upload media if the temporary container restarted.' });
    return;
  }
  res.status(500).json({ error: `Forensic ${context} failed safely.` });
}

export function createForensicRouter(config: ServerConfig): Router {
  const router = Router();

  router.post('/analyze-image', async (req: AuthenticatedRequest, res) => {
    const parsed = BaseVaultTargetSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid image analysis request.', details: parsed.error.flatten() });
      return;
    }

    try {
      const { buffer, mimeType } = await loadVerifiedVaultMedia(
        config.vaultRootDir,
        parsed.data.storageKey,
        parsed.data.expectedSha256
      );
      if (!mimeType.startsWith('image/')) {
        res.status(400).json({ error: `Evidence is ${mimeType}, not an image file.` });
        return;
      }
      const result = analyzeImageBuffer(buffer, mimeType);
      res.status(200).json(result);
    } catch (err) {
      sendForensicError(res, err, 'image analysis');
    }
  });

  router.post('/analyze-video', async (req: AuthenticatedRequest, res) => {
    const parsed = VideoAnalyzeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid video analysis request.', details: parsed.error.flatten() });
      return;
    }

    try {
      const { buffer, mimeType } = await loadVerifiedVaultMedia(
        config.vaultRootDir,
        parsed.data.storageKey,
        parsed.data.expectedSha256
      );
      if (!mimeType.startsWith('video/')) {
        res.status(400).json({ error: `Evidence is ${mimeType}, not a video file.` });
        return;
      }
      const result = analyzeVideoBuffer({
        buffer,
        mimeType,
        sampledFrames: parsed.data.sampledFrames,
        maxFrames: parsed.data.maxFrames,
      });
      res.status(200).json(result);
    } catch (err) {
      sendForensicError(res, err, 'video analysis');
    }
  });

  router.post('/analyze-audio', async (req: AuthenticatedRequest, res) => {
    const parsed = AudioAnalyzeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid audio analysis request.', details: parsed.error.flatten() });
      return;
    }

    try {
      const { buffer, mimeType } = await loadVerifiedVaultMedia(
        config.vaultRootDir,
        parsed.data.storageKey,
        parsed.data.expectedSha256
      );
      if (!mimeType.startsWith('audio/')) {
        res.status(400).json({ error: `Evidence is ${mimeType}, not an audio file.` });
        return;
      }
      const result = analyzeAudioBuffer({
        buffer,
        mimeType,
        clientPcmSamples: parsed.data.clientPcmSamples,
        clientSampleRate: parsed.data.clientSampleRate,
        clientDurationSec: parsed.data.clientDurationSec,
      });
      res.status(200).json(result);
    } catch (err) {
      sendForensicError(res, err, 'audio analysis');
    }
  });

  router.post('/analyze-multimodal', async (req: AuthenticatedRequest, res) => {
    const parsed = MultimodalAnalyzeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid multimodal analysis request.', details: parsed.error.flatten() });
      return;
    }

    try {
      const videoMedia = await loadVerifiedVaultMedia(
        config.vaultRootDir,
        parsed.data.storageKey,
        parsed.data.expectedSha256
      );
      let audioMedia: { buffer: Buffer; mimeType: string } | undefined;
      if (parsed.data.audioStorageKey && parsed.data.audioExpectedSha256) {
        audioMedia = await loadVerifiedVaultMedia(
          config.vaultRootDir,
          parsed.data.audioStorageKey,
          parsed.data.audioExpectedSha256
        );
      }

      const result = analyzeMultimodalMedia({
        videoBuffer: videoMedia.buffer,
        videoMimeType: videoMedia.mimeType,
        audioBuffer: audioMedia?.buffer,
        audioMimeType: audioMedia?.mimeType,
        sampledFrames: parsed.data.sampledFrames,
        clientPcmSamples: parsed.data.clientPcmSamples,
        clientSampleRate: parsed.data.clientSampleRate,
        clientDurationSec: parsed.data.clientDurationSec,
      });
      res.status(200).json(result);
    } catch (err) {
      sendForensicError(res, err, 'multimodal analysis');
    }
  });

  router.post('/compare-media', (req: AuthenticatedRequest, res) => {
    const parsed = CompareMediaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid comparison payload.' });
      return;
    }
    res.status(200).json(comparePerceptualFingerprints(parsed.data));
  });

  router.get('/benchmark-suite', (_req: AuthenticatedRequest, res) => {
    const mem = process.memoryUsage();
    res.status(200).json({
      runtimeHost: {
        executionMode: 'CPU (Node.js Signal/ELA/FFT Baseline)',
        heapUsedMb: Number((mem.heapUsed / (1024 * 1024)).toFixed(1)),
        rssMb: Number((mem.rss / (1024 * 1024)).toFixed(1)),
      },
      models: [
        {
          id: 'img-baseline',
          name: 'TruthLens-Img-Baseline-v1.0',
          modality: 'image',
          architecture: 'ELA + Laplacian Residual + EXIF + Temperature Scaling',
          status: 'baseline',
          researchTarget: 'EfficientNet-B0 / DeiT-Tiny (ONNX CPU + Grad-CAM)',
          datasetProtocol: 'FaceForensics++ (C23/C40) -> Celeb-DF v2 Cross-Eval',
          benchmarkStatus: 'Pending local dataset download (zero fabricated metrics)',
        },
        {
          id: 'vid-baseline',
          name: 'TruthLens-Vid-Baseline-v1.0',
          modality: 'video',
          architecture: 'Configurable Keyframe Sampler + Spatial Residual + Temporal Delta',
          status: 'baseline',
          researchTarget: 'CNN Frame Encoder + Lightweight Temporal Transformer',
          datasetProtocol: 'DFDC + FaceForensics++ subject-independent splits',
          benchmarkStatus: 'Pending local dataset download (zero fabricated metrics)',
        },
        {
          id: 'aud-baseline',
          name: 'TruthLens-Aud-Baseline-v1.0',
          modality: 'audio',
          architecture: 'Radix-2 FFT + 24-Band Mel Spectrogram + Spectral Flatness',
          status: 'baseline',
          researchTarget: 'Log-Mel 2D-CNN / LCNN (EER & min-tDCF calibrated)',
          datasetProtocol: 'ASVspoof 2019 LA / 2021 Evaluation Protocol',
          benchmarkStatus: 'Pending local dataset download (zero fabricated metrics)',
        },
        {
          id: 'mm-baseline',
          name: 'TruthLens-MM-Baseline-v1.0',
          modality: 'multimodal',
          architecture: 'Dual-Branch Late Fusion + Cross-Modal Envelope Lag Advisory',
          status: 'baseline',
          researchTarget: 'Cross-Modal Attention + MC-Dropout Epistemic Uncertainty',
          datasetProtocol: 'FakeAVCeleb (4-Quadrant Audio/Video Manipulation Protocol)',
          benchmarkStatus: 'Pending local dataset download (zero fabricated metrics)',
        },
      ],
      ablationChecklist: [
        { study: 'A1: RGB Only vs. RGB + ELA/DCT Frequency Residuals', status: 'Script Ready (research/ablation_runner.py)' },
        { study: 'A2: Uncompressed vs. JPEG QF 50 / H.264 CRF 40 Robustness', status: 'Script Ready (research/ablation_runner.py)' },
        { study: 'A3: Uncalibrated Softmax vs. Temperature Scaling (ECE / Brier)', status: 'Active in CPU Baseline + Python Pipeline' },
        { study: 'A4: Single-Modality vs. Dual-Branch Late/Cross-Modal Fusion', status: 'Script Ready (research/ablation_runner.py)' },
      ],
    });
  });

  return router;
}
