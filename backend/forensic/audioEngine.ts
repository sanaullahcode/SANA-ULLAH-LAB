import { calibrateForensicScore, type CalibratedPrediction } from './calibration.ts';
import type { SignalContribution } from './imageEngine.ts';

export interface SuspiciousAudioSegment {
  startSec: number;
  endSec: number;
  anomalyScore: number;
  spectralFlatness: number;
  reason: string;
}

export interface AudioForensicResult {
  engineModule: 'audio';
  modelVersion: string;
  modelStatus: 'baseline';
  inferenceTimeMs: number;
  audioMetadata: {
    mimeType: string;
    sampleRate: number;
    channels: number;
    durationSec: number;
    decodeSource: 'wav_pcm' | 'client_decoded_pcm' | 'container_header_fallback';
  };
  calibration: CalibratedPrediction;
  melSpectrogram: number[][]; // timeFrames x 24 mel bands (0..1)
  frequencyProfile: { bandHz: string; energy: number }[];
  suspiciousSegments: SuspiciousAudioSegment[];
  signals: SignalContribution[];
  summary: string;
  limitations: string;
}

function parseWavPcm(buffer: Buffer): { sampleRate: number; channels: number; samples: Float32Array } | null {
  if (buffer.length < 44 || buffer.subarray(0, 4).toString('ascii') !== 'RIFF') {
    return null;
  }
  const channels = buffer.readUInt16LE(22) || 1;
  const sampleRate = buffer.readUInt32LE(24) || 16000;
  const bitsPerSample = buffer.readUInt16LE(34) || 16;

  let offset = 12;
  let dataStart = -1;
  let dataSize = 0;
  while (offset + 8 <= buffer.length) {
    const id = buffer.subarray(offset, offset + 4).toString('ascii');
    const size = buffer.readUInt32LE(offset + 4);
    if (id === 'data') {
      dataStart = offset + 8;
      dataSize = Math.min(size, buffer.length - dataStart);
      break;
    }
    offset += 8 + size + (size % 2);
  }
  if (dataStart < 0 || dataSize <= 0) return null;

  const bytesPerSample = Math.max(1, bitsPerSample / 8);
  const frameSize = bytesPerSample * channels;
  const totalFrames = Math.min(Math.floor(dataSize / frameSize), sampleRate * 30);
  const samples = new Float32Array(totalFrames);

  for (let i = 0; i < totalFrames; i++) {
    const pos = dataStart + i * frameSize;
    if (bitsPerSample === 16 && pos + 2 <= buffer.length) {
      samples[i] = buffer.readInt16LE(pos) / 32768;
    } else if (bitsPerSample === 8 && pos + 1 <= buffer.length) {
      samples[i] = (buffer[pos] - 128) / 128;
    } else if (bitsPerSample === 32 && pos + 4 <= buffer.length) {
      samples[i] = buffer.readFloatLE(pos);
    }
  }

  return { sampleRate, channels, samples };
}

function radix2FftMagnitude(frame: Float32Array): Float32Array {
  const n = frame.length;
  const real = new Float32Array(n);
  const imag = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    // Hann window
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
    real[i] = frame[i] * w;
  }

  // Bit-reversal permutation
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (i < j) {
      const tr = real[i];
      real[i] = real[j];
      real[j] = tr;
    }
    let m = n >> 1;
    while (m >= 1 && j >= m) {
      j -= m;
      m >>= 1;
    }
    j += m;
  }

  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const step = (-2 * Math.PI) / size;
    for (let i = 0; i < n; i += size) {
      for (let k = 0; k < half; k++) {
        const angle = k * step;
        const wr = Math.cos(angle);
        const wi = Math.sin(angle);
        const tr = wr * real[i + k + half] - wi * imag[i + k + half];
        const ti = wr * imag[i + k + half] + wi * real[i + k + half];
        real[i + k + half] = real[i + k] - tr;
        imag[i + k + half] = imag[i + k] - ti;
        real[i + k] += tr;
        imag[i + k] += ti;
      }
    }
  }

  const bins = n >> 1;
  const mag = new Float32Array(bins);
  for (let k = 0; k < bins; k++) {
    mag[k] = Math.sqrt(real[k] * real[k] + imag[k] * imag[k]);
  }
  return mag;
}

export function analyzeAudioBuffer(params: {
  buffer: Buffer;
  mimeType: string;
  clientPcmSamples?: number[];
  clientSampleRate?: number;
  clientDurationSec?: number;
}): AudioForensicResult {
  const startedAt = performance.now();

  let samples: Float32Array | null = null;
  let sampleRate = 16000;
  let channels = 1;
  let durationSec = 0;
  let decodeSource: 'wav_pcm' | 'client_decoded_pcm' | 'container_header_fallback' =
    'container_header_fallback';

  if (params.clientPcmSamples && params.clientPcmSamples.length >= 512) {
    samples = Float32Array.from(params.clientPcmSamples.slice(0, 16000 * 25));
    sampleRate = params.clientSampleRate && params.clientSampleRate >= 8000 ? params.clientSampleRate : 16000;
    durationSec = params.clientDurationSec ?? Number((samples.length / sampleRate).toFixed(2));
    decodeSource = 'client_decoded_pcm';
  } else if (params.mimeType === 'audio/wav') {
    const wav = parseWavPcm(params.buffer);
    if (wav && wav.samples.length >= 512) {
      samples = wav.samples;
      sampleRate = wav.sampleRate;
      channels = wav.channels;
      durationSec = Number((wav.samples.length / wav.sampleRate).toFixed(2));
      decodeSource = 'wav_pcm';
    }
  }

  if (!samples) {
    const calibration = calibrateForensicScore({
      rawManipulationScore: 0.49,
      temperature: 1.45,
      degradationPenalty: 0.2,
    });
    const emptySpec = Array.from({ length: 16 }, () => Array.from({ length: 24 }, () => 0.15));
    return {
      engineModule: 'audio',
      modelVersion: 'TruthLens-Aud-Baseline-v1.0 (MelSpec+SpectralForensics)',
      modelStatus: 'baseline',
      inferenceTimeMs: Math.max(1, Math.round(performance.now() - startedAt)),
      audioMetadata: {
        mimeType: params.mimeType,
        sampleRate,
        channels,
        durationSec: 0,
        decodeSource: 'container_header_fallback',
      },
      calibration,
      melSpectrogram: emptySpec,
      frequencyProfile: [],
      suspiciousSegments: [],
      signals: [
        {
          signal: 'Compressed Audio Fallback',
          value: 0.49,
          weight: 1.0,
          contribution: 0.49,
          interpretation: 'PCM waveform was not decoded; upload WAV or run from Audio Analysis UI for Web Audio PCM decoding.',
        },
      ],
      summary:
        'Compressed audio container preserved safely, but full Mel spectrogram forensics requires decoded PCM waveform samples.',
      limitations:
        'Never performs biometric speaker identification. Compressed MP3/OGG/M4A files analyzed outside the browser Web Audio decoder fall back to header-level inspection.',
    };
  }

  // Compute 24-band Mel Spectrogram across up to 32 frames
  const fftSize = 512;
  const numMelBands = 24;
  const maxSlices = 32;
  const step = Math.max(fftSize, Math.floor((samples.length - fftSize) / maxSlices));

  const melSpectrogram: number[][] = [];
  const bandTotals = new Float64Array(numMelBands);
  const sfmList: number[] = [];
  const zcrList: number[] = [];
  const hfRatioList: number[] = [];
  const suspiciousSegments: SuspiciousAudioSegment[] = [];

  for (let pos = 0; pos + fftSize <= samples.length && melSpectrogram.length < maxSlices; pos += step) {
    const frame = samples.subarray(pos, pos + fftSize);
    const mag = radix2FftMagnitude(frame);

    // Zero crossing rate
    let zc = 0;
    for (let i = 1; i < frame.length; i++) {
      if ((frame[i] >= 0 && frame[i - 1] < 0) || (frame[i] < 0 && frame[i - 1] >= 0)) zc += 1;
    }
    zcrList.push(zc / frame.length);

    // Spectral flatness & high-frequency ratio
    let logSum = 0;
    let arithSum = 0;
    let hfEnergy = 0;
    const nyquistBins = mag.length;
    const hfStart = Math.floor(nyquistBins * 0.55);

    for (let k = 1; k < nyquistBins; k++) {
      const e = mag[k] + 1e-6;
      logSum += Math.log(e);
      arithSum += e;
      if (k >= hfStart) hfEnergy += e;
    }
    const geomMean = Math.exp(logSum / Math.max(1, nyquistBins - 1));
    const arithMean = arithSum / Math.max(1, nyquistBins - 1);
    const sfm = Math.min(1, geomMean / Math.max(1e-6, arithMean));
    const hfRatio = hfEnergy / Math.max(1e-6, arithSum);
    sfmList.push(sfm);
    hfRatioList.push(hfRatio);

    // Map FFT bins logarithmically into 24 Mel-like bands
    const melRow: number[] = [];
    for (let b = 0; b < numMelBands; b++) {
      const f0 = Math.floor(Math.pow(nyquistBins, b / numMelBands));
      const f1 = Math.max(f0 + 1, Math.floor(Math.pow(nyquistBins, (b + 1) / numMelBands)));
      let bandEnergy = 0;
      for (let k = f0; k < Math.min(nyquistBins, f1); k++) {
        bandEnergy += mag[k];
      }
      const logEnergy = Math.min(1, Math.log1p(bandEnergy / (f1 - f0)) / 4.2);
      const rounded = Number(logEnergy.toFixed(3));
      melRow.push(rounded);
      bandTotals[b] += rounded;
    }
    melSpectrogram.push(melRow);

    // Check segment-level spectral anomaly (extreme vocoder buzz / unnaturally flat HF cutoff)
    const segAnomaly = sfm > 0.42 || hfRatio < 0.04 ? Math.min(0.92, 0.5 + sfm * 0.6) : 0.2;
    if (segAnomaly > 0.62 && suspiciousSegments.length < 5) {
      const startSec = Number((pos / sampleRate).toFixed(2));
      const endSec = Number(((pos + fftSize) / sampleRate).toFixed(2));
      suspiciousSegments.push({
        startSec,
        endSec,
        anomalyScore: Number(segAnomaly.toFixed(3)),
        spectralFlatness: Number(sfm.toFixed(3)),
        reason:
          hfRatio < 0.04
            ? 'Sharp high-frequency spectral cutoff (common in low-bandwidth neural vocoders)'
            : 'Elevated spectral flatness suggesting phase/harmonic vocoder synthesis artifacts',
      });
    }
  }

  const avgSfm = sfmList.reduce((a, b) => a + b, 0) / Math.max(1, sfmList.length);
  const avgHfRatio = hfRatioList.reduce((a, b) => a + b, 0) / Math.max(1, hfRatioList.length);
  const zcrMean = zcrList.reduce((a, b) => a + b, 0) / Math.max(1, zcrList.length);
  const zcrVar =
    zcrList.reduce((a, v) => a + (v - zcrMean) ** 2, 0) / Math.max(1, zcrList.length);

  // Signal 1: Spectral flatness anomaly (neural TTS/VC often exhibits buzz/flatness in upper bands)
  const sfmSignal = Math.min(1, avgSfm * 1.65);
  // Signal 2: Bandwidth cutoff anomaly (neural vocoders often truncate >8kHz energy)
  const cutoffSignal = avgHfRatio < 0.06 ? 0.78 : avgHfRatio < 0.12 ? 0.52 : 0.22;
  // Signal 3: Prosodic / ZCR micro-variance (over-regular cadence vs natural speech)
  const zcrRegSignal = zcrVar < 0.0015 ? 0.66 : 0.28;

  const rawAudioScore = sfmSignal * 0.4 + cutoffSignal * 0.35 + zcrRegSignal * 0.25;
  const calibration = calibrateForensicScore({
    rawManipulationScore: rawAudioScore,
    temperature: 1.35,
    degradationPenalty: durationSec < 1.5 ? 0.1 : 0.04,
  });

  const frequencyProfile = Array.from(bandTotals).map((sum, idx) => {
    const approxHz = Math.round(((sampleRate / 2) * (idx + 1)) / numMelBands);
    return {
      bandHz: approxHz >= 1000 ? `${(approxHz / 1000).toFixed(1)}k` : `${approxHz}`,
      energy: Number((sum / Math.max(1, melSpectrogram.length)).toFixed(3)),
    };
  });

  const signals: SignalContribution[] = [
    {
      signal: 'Spectral Flatness Measure (SFM)',
      value: Number(sfmSignal.toFixed(3)),
      weight: 0.4,
      contribution: Number((sfmSignal * 0.4).toFixed(3)),
      interpretation:
        avgSfm > 0.35
          ? 'Higher spectral flatness suggests potential vocoder harmonic smoothing or noise injection.'
          : 'Harmonic-to-noise spectral balance aligns with typical natural acoustic capture.',
    },
    {
      signal: 'High-Frequency Roll-off & Cutoff',
      value: Number(cutoffSignal.toFixed(3)),
      weight: 0.35,
      contribution: Number((cutoffSignal * 0.35).toFixed(3)),
      interpretation:
        avgHfRatio < 0.08
          ? 'Marked attenuation in upper frequency bands (can occur from neural vocoders or aggressive telephony codecs).'
          : 'Upper-band spectral energy extends naturally relative to sample rate.',
    },
    {
      signal: 'Zero-Crossing Cadence Variance',
      value: Number(zcrRegSignal.toFixed(3)),
      weight: 0.25,
      contribution: Number((zcrRegSignal * 0.25).toFixed(3)),
      interpretation:
        zcrVar < 0.0015
          ? 'Unusually uniform zero-crossing cadence across frames.'
          : 'Natural frame-to-frame micro-variation in voiced/unvoiced transitions.',
    },
  ];

  return {
    engineModule: 'audio',
    modelVersion: 'TruthLens-Aud-Baseline-v1.0 (MelSpec+SpectralForensics)',
    modelStatus: 'baseline',
    inferenceTimeMs: Math.max(1, Math.round(performance.now() - startedAt)),
    audioMetadata: {
      mimeType: params.mimeType,
      sampleRate,
      channels,
      durationSec,
      decodeSource,
    },
    calibration,
    melSpectrogram,
    frequencyProfile,
    suspiciousSegments,
    signals,
    summary: `Analyzed ${durationSec}s audio (${sampleRate} Hz) across ${melSpectrogram.length} Mel-spectrogram frames. Calibrated synthetic-speech risk: ${(calibration.calibratedScore * 100).toFixed(1)}% ± ${(calibration.uncertaintyMargin * 100).toFixed(1)}%. No speaker identity attribution performed.`,
    limitations:
      'Baseline signal-processing & Mel-band detector calibrated on CPU. Phone/AAC/MP3 compression also attenuates upper frequencies; pending ASVspoof/FakeAVCeleb fine-tuned LCNN/RawNet weights. Strictly never identifies real-world speaker identity.',
  };
}
