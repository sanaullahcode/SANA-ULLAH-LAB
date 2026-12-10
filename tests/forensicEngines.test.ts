import fs from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { afterEach, describe, expect, it } from 'vitest';
import { createBackendApp } from '../backend/app.ts';
import type { ServerConfig } from '../backend/core/config.ts';
import { analyzeAudioBuffer } from '../backend/forensic/audioEngine.ts';
import { calibrateForensicScore } from '../backend/forensic/calibration.ts';
import { computeSha256Hex } from '../backend/forensic/hashing.ts';
import { analyzeImageBuffer } from '../backend/forensic/imageEngine.ts';
import { comparePerceptualFingerprints } from '../backend/forensic/mediaIntelligence.ts';
import { analyzeMultimodalMedia } from '../backend/forensic/multimodalEngine.ts';
import { analyzeVideoBuffer } from '../backend/forensic/videoEngine.ts';
import type { AuthenticatedRequest } from '../backend/security/authMiddleware.ts';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))
  );
});

function buildSyntheticPng(width = 64, height = 64): Buffer {
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (width * y + x) << 2;
      png.data[idx] = (x * 4) & 0xff;
      png.data[idx + 1] = (y * 4) & 0xff;
      png.data[idx + 2] = ((x + y) * 2) & 0xff;
      png.data[idx + 3] = 255;
    }
  }
  return PNG.sync.write(png);
}

function buildSyntheticJpegBase64(width = 64, height = 64, shift = 0): string {
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (width * y + x) << 2;
      data[idx] = (x * 3 + shift) & 0xff;
      data[idx + 1] = (y * 3 + shift) & 0xff;
      data[idx + 2] = ((x + y) * 2 + shift) & 0xff;
      data[idx + 3] = 255;
    }
  }
  const encoded = jpeg.encode({ width, height, data }, 88);
  return encoded.data.toString('base64');
}

function buildSyntheticWav(sampleRate = 16000, durationSec = 1.0): Buffer {
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataSize = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22); // mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const sample = 0.45 * Math.sin(2 * Math.PI * 440 * t) + 0.15 * Math.sin(2 * Math.PI * 1320 * t);
    buffer.writeInt16LE(Math.round(sample * 32767), 44 + i * 2);
  }
  return buffer;
}

function buildMinimalMp4Buffer(): Buffer {
  const buf = Buffer.alloc(1024);
  buf.writeUInt32BE(24, 0);
  buf.write('ftyp', 4, 'ascii');
  buf.write('isom', 8, 'ascii');
  buf.write('vide', 64, 'ascii');
  buf.write('soun', 80, 'ascii');
  return buf;
}

async function withServer(
  app: ReturnType<typeof createBackendApp>,
  fn: (baseUrl: string) => Promise<void>
) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
}

describe('Forensic Engines & Calibration Suites (Modules A-G)', () => {
  it('bounds calibrated confidence strictly below 100% and handles inconclusive boundary', () => {
    const extremeHigh = calibrateForensicScore({ rawManipulationScore: 0.9999 });
    expect(extremeHigh.calibratedScore).toBeLessThan(0.99);
    expect(extremeHigh.calibratedConfidence).toBeLessThan(1);
    expect(extremeHigh.uncertaintyMargin).toBeGreaterThanOrEqual(0.06);

    const midBoundary = calibrateForensicScore({ rawManipulationScore: 0.5 });
    expect(midBoundary.verdictLabel).toBe('inconclusive');
  });

  it('produces 16x16 ELA heatmap, 64-bit dHash, and calibrated metrics for PNG image', () => {
    const pngBuf = buildSyntheticPng(64, 64);
    const res = analyzeImageBuffer(pngBuf, 'image/png');
    expect(res.engineModule).toBe('image');
    expect(res.modelStatus).toBe('baseline');
    expect(res.metadata.width).toBe(64);
    expect(res.metadata.height).toBe(64);
    expect(res.perceptualDHash).toMatch(/^[0-9a-f]{16}$/);
    expect(res.heatmapGrid.length).toBe(16);
    expect(res.heatmapGrid[0].length).toBe(16);
    expect(res.signals.length).toBeGreaterThanOrEqual(3);
  });

  it('extracts 24-band Mel spectrogram and frequency profile from WAV PCM audio without speaker ID', () => {
    const wavBuf = buildSyntheticWav(16000, 1.0);
    const res = analyzeAudioBuffer({ buffer: wavBuf, mimeType: 'audio/wav' });
    expect(res.engineModule).toBe('audio');
    expect(res.audioMetadata.decodeSource).toBe('wav_pcm');
    expect(res.audioMetadata.sampleRate).toBe(16000);
    expect(res.melSpectrogram.length).toBeGreaterThan(0);
    expect(res.melSpectrogram[0].length).toBe(24);
    expect(res.frequencyProfile.length).toBe(24);
    expect(res.limitations.toLowerCase()).toContain('speaker');
  });

  it('analyzes sampled keyframes for video and preserves sync-difference advisory policy in multimodal fusion', () => {
    const mp4 = buildMinimalMp4Buffer();
    const frames = [
      { timestampSec: 0, jpegBase64: buildSyntheticJpegBase64(64, 64, 0) },
      { timestampSec: 0.5, jpegBase64: buildSyntheticJpegBase64(64, 64, 40) },
      { timestampSec: 1.0, jpegBase64: buildSyntheticJpegBase64(64, 64, 80) },
    ];
    const videoRes = analyzeVideoBuffer({
      buffer: mp4,
      mimeType: 'video/mp4',
      sampledFrames: frames,
      maxFrames: 6,
    });
    expect(videoRes.samplingConfig.samplingMode).toBe('client_decoded_keyframes');
    expect(videoRes.frameTimeline.length).toBe(3);

    const wavBuf = buildSyntheticWav(16000, 1.0);
    const mmRes = analyzeMultimodalMedia({
      videoBuffer: mp4,
      videoMimeType: 'video/mp4',
      audioBuffer: wavBuf,
      audioMimeType: 'audio/wav',
      sampledFrames: frames,
    });
    expect(mmRes.engineModule).toBe('multimodal');
    expect(mmRes.independentVideo.engineModule).toBe('video');
    expect(mmRes.independentAudio.engineModule).toBe('audio');
    expect(mmRes.limitations.toLowerCase()).toContain('sync');
  });

  it('compares perceptual fingerprints and exact SHA-256 duplicates accurately', () => {
    const sha = 'a'.repeat(64);
    const exact = comparePerceptualFingerprints({
      hashA: '00ff00ff00ff00ff',
      hashB: '00ff00ff00ff00ff',
      sha256A: sha,
      sha256B: sha,
    });
    expect(exact.exactByteDuplicate).toBe(true);
    expect(exact.relationship).toBe('exact_duplicate');

    const near = comparePerceptualFingerprints({
      hashA: '00ff00ff00ff00ff',
      hashB: '00ff00ff00ff00fe',
      sha256A: 'a'.repeat(64),
      sha256B: 'b'.repeat(64),
    });
    expect(near.exactByteDuplicate).toBe(false);
    expect(near.hammingDistance).toBe(1);
    expect(near.relationship).toBe('near_duplicate');
  });
});

describe('Protected Forensic, Benchmark & API Key HTTP Routes', () => {
  it('analyzes ingested image & audio evidence, returns benchmark metadata, and generates hashed API keys', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'truthlens-forensic-'));
    tempDirs.push(tmpRoot);

    const config: ServerConfig = {
      port: 0,
      maxUploadBytes: 5 * 1024 * 1024,
      vaultRootDir: tmpRoot,
      rateLimitPerMinute: 60,
      nodeEnv: 'test',
    };

    const app = createBackendApp({
      config,
      authMiddleware: (req: AuthenticatedRequest, _res, next) => {
        req.authUser = {
          uid: 'test_analyst_02',
          email: 'analyst@truthlens.test',
          emailVerified: true,
        };
        next();
      },
    });

    await withServer(app, async (baseUrl) => {
      // Ingest image -> run image forensic analysis
      const pngBytes = buildSyntheticPng(48, 48);
      const imgForm = new FormData();
      imgForm.append('organizationId', 'org_lab_01');
      imgForm.append('caseId', 'case_lab_01');
      imgForm.append('file', new Blob([new Uint8Array(pngBytes)], { type: 'image/png' }), 'probe.png');

      const imgIngest = await fetch(`${baseUrl}/api/evidence/ingest`, { method: 'POST', body: imgForm });
      expect(imgIngest.status).toBe(201);
      const imgReceipt = await imgIngest.json();

      const imgAnalyze = await fetch(`${baseUrl}/api/forensic/analyze-image`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storageKey: imgReceipt.sanitizedStorageKey,
          expectedSha256: imgReceipt.sha256Hash,
        }),
      });
      expect(imgAnalyze.status).toBe(200);
      const imgAnalysisJson = await imgAnalyze.json();
      expect(imgAnalysisJson.heatmapGrid.length).toBe(16);

      // Ingest audio -> run audio forensic analysis
      const wavBytes = buildSyntheticWav(16000, 0.8);
      const audForm = new FormData();
      audForm.append('organizationId', 'org_lab_01');
      audForm.append('caseId', 'case_lab_01');
      audForm.append('file', new Blob([new Uint8Array(wavBytes)], { type: 'audio/wav' }), 'speech.wav');

      const audIngest = await fetch(`${baseUrl}/api/evidence/ingest`, { method: 'POST', body: audForm });
      expect(audIngest.status).toBe(201);
      const audReceipt = await audIngest.json();

      const audAnalyze = await fetch(`${baseUrl}/api/forensic/analyze-audio`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storageKey: audReceipt.sanitizedStorageKey,
          expectedSha256: audReceipt.sha256Hash,
        }),
      });
      expect(audAnalyze.status).toBe(200);
      const audAnalysisJson = await audAnalyze.json();
      expect(audAnalysisJson.audioMetadata.decodeSource).toBe('wav_pcm');

      // Benchmark suite reports honest pending status (no fabricated numbers)
      const benchRes = await fetch(`${baseUrl}/api/forensic/benchmark-suite`);
      expect(benchRes.status).toBe(200);
      const benchJson = await benchRes.json();
      expect(benchJson.models.length).toBe(4);
      expect(benchJson.models[0].benchmarkStatus).toContain('Pending');

      // API Key generation returns plaintext once + SHA-256 hash
      const keyRes = await fetch(`${baseUrl}/api/keys/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: 'Lab Automation Key' }),
      });
      expect(keyRes.status).toBe(201);
      const keyJson = await keyRes.json();
      expect(keyJson.plaintextKeyOnce).toMatch(/^tl_live_/);
      expect(keyJson.keySha256).toBe(computeSha256Hex(Buffer.from(keyJson.plaintextKeyOnce, 'utf8')));

      // Missing vault binary returns 404 with clear JSON error (never HTML)
      const missingRes = await fetch(`${baseUrl}/api/forensic/analyze-image`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storageKey: 'org_lab_01/00000000-0000-4000-8000-000000000000.jpg',
          expectedSha256: 'a'.repeat(64),
        }),
      });
      expect(missingRes.status).toBe(404);
      const missingJson = await missingRes.json();
      expect(missingJson.error).toContain('unavailable in vault storage');
    });
  });

  it('gracefully falls back on malformed JPEG bytes without crashing decodeImageBuffer', () => {
    const malformedJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x99, 0x99]);
    const res = analyzeImageBuffer(malformedJpeg, 'image/jpeg');
    expect(res.engineModule).toBe('image');
    expect(res.heatmapGrid.length).toBe(16);
    expect(res.perceptualDHash).toBe('0000000000000000');
  });
});
