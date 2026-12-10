import exifParser from 'exif-parser';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { calibrateForensicScore, type CalibratedPrediction } from './calibration.ts';

export interface SuspiciousRegion {
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  intensity: number;
  reason: string;
}

export interface SignalContribution {
  signal: string;
  value: number;
  weight: number;
  contribution: number;
  interpretation: string;
}

export interface ImageMetadataReport {
  format: string;
  width: number;
  height: number;
  hasExif: boolean;
  cameraMake: string | null;
  cameraModel: string | null;
  softwareTag: string | null;
  captureTimestamp: string | null;
  aiOrEditorSoftwareFlag: boolean;
  metadataNotes: string[];
}

export interface ImageForensicResult {
  engineModule: 'image';
  modelVersion: string;
  modelStatus: 'baseline';
  inferenceTimeMs: number;
  calibration: CalibratedPrediction;
  perceptualDHash: string;
  metadata: ImageMetadataReport;
  heatmapGrid: number[][];
  suspiciousRegions: SuspiciousRegion[];
  signals: SignalContribution[];
  summary: string;
  limitations: string;
}

const SUSPICIOUS_SOFTWARE_PATTERN =
  /(photoshop|gimp|stable\s*diffusion|midjourney|dall-?e|comfyui|automatic1111|firefly|runway|faceapp|deepfacelab|remini)/i;

interface DecodedRgbImage {
  width: number;
  height: number;
  rgba: Uint8Array;
}

function decodeImageBuffer(buffer: Buffer, mimeType: string): DecodedRgbImage | null {
  try {
    if (mimeType === 'image/jpeg') {
      const decoded = jpeg.decode(buffer, { useTArray: true, tolerantDecoding: true });
      if (!decoded || !decoded.width || !decoded.height || !decoded.data) {
        return null;
      }
      return {
        width: decoded.width,
        height: decoded.height,
        rgba: decoded.data,
      };
    }
    if (mimeType === 'image/png') {
      const png = PNG.sync.read(buffer);
      if (!png || !png.width || !png.height || !png.data) {
        return null;
      }
      return {
        width: png.width,
        height: png.height,
        rgba: new Uint8Array(png.data),
      };
    }
  } catch {
    return null;
  }
  return null;
}

function parseWebpDimensions(buffer: Buffer): { width: number; height: number } {
  if (buffer.length >= 30 && buffer.subarray(12, 16).toString('ascii') === 'VP8X') {
    const w = 1 + buffer.readUIntLE(24, 3);
    const h = 1 + buffer.readUIntLE(27, 3);
    return { width: w, height: h };
  }
  if (buffer.length >= 30 && buffer.subarray(12, 16).toString('ascii') === 'VP8 ') {
    const w = buffer.readUInt16LE(26) & 0x3fff;
    const h = buffer.readUInt16LE(28) & 0x3fff;
    return { width: w, height: h };
  }
  return { width: 0, height: 0 };
}

export function extractImageMetadata(buffer: Buffer, mimeType: string, decoded: DecodedRgbImage | null): ImageMetadataReport {
  const notes: string[] = [];
  let hasExif = false;
  let cameraMake: string | null = null;
  let cameraModel: string | null = null;
  let softwareTag: string | null = null;
  let captureTimestamp: string | null = null;
  let width = decoded?.width ?? 0;
  let height = decoded?.height ?? 0;

  if (mimeType === 'image/webp' && (!width || !height)) {
    const dims = parseWebpDimensions(buffer);
    width = dims.width;
    height = dims.height;
  }

  if (mimeType === 'image/jpeg') {
    try {
      const parsed = exifParser.create(buffer).parse();
      const tags = parsed.tags ?? {};
      if (Object.keys(tags).length > 0) {
        hasExif = true;
        cameraMake = typeof tags.Make === 'string' ? tags.Make.trim() : null;
        cameraModel = typeof tags.Model === 'string' ? tags.Model.trim() : null;
        softwareTag = typeof tags.Software === 'string' ? tags.Software.trim() : null;
        if (typeof tags.DateTimeOriginal === 'number') {
          captureTimestamp = new Date(tags.DateTimeOriginal * 1000).toISOString();
        }
      }
      if ((!width || !height) && parsed.imageSize) {
        width = parsed.imageSize.width ?? width;
        height = parsed.imageSize.height ?? height;
      }
    } catch {
      notes.push('EXIF segment unreadable or stripped.');
    }
  } else if (mimeType === 'image/png') {
    const asciiPreview = buffer.subarray(0, Math.min(buffer.length, 32768)).toString('latin1');
    const softwareMatch = asciiPreview.match(/(?:Software|Comment|parameters|prompt)\x00([^\x00]{2,120})/i);
    if (softwareMatch?.[1]) {
      softwareTag = softwareMatch[1].trim();
      hasExif = true;
    }
  }

  const aiOrEditorSoftwareFlag = Boolean(softwareTag && SUSPICIOUS_SOFTWARE_PATTERN.test(softwareTag));
  if (!hasExif) {
    notes.push('No camera EXIF metadata found (common on social-media re-uploads and generative exports).');
  }
  if (aiOrEditorSoftwareFlag && softwareTag) {
    notes.push(`Editing or generative tool indicator present in metadata: "${softwareTag}".`);
  }

  return {
    format: mimeType,
    width,
    height,
    hasExif,
    cameraMake,
    cameraModel,
    softwareTag,
    captureTimestamp,
    aiOrEditorSoftwareFlag,
    metadataNotes: notes,
  };
}

export function computePerceptualDHash(img: DecodedRgbImage): string {
  // 9x8 luminance downsample -> 64 horizontal gradient bits -> 16-char hex
  const cols = 9;
  const rows = 8;
  const luma: number[] = [];

  for (let y = 0; y < rows; y++) {
    const py = Math.min(img.height - 1, Math.floor(((y + 0.5) / rows) * img.height));
    for (let x = 0; x < cols; x++) {
      const px = Math.min(img.width - 1, Math.floor(((x + 0.5) / cols) * img.width));
      const idx = (py * img.width + px) * 4;
      const gray = 0.299 * img.rgba[idx] + 0.587 * img.rgba[idx + 1] + 0.114 * img.rgba[idx + 2];
      luma.push(gray);
    }
  }

  let bits = '';
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < rows; x++) {
      const left = luma[y * cols + x];
      const right = luma[y * cols + x + 1];
      bits += left > right ? '1' : '0';
    }
  }

  let hex = '';
  for (let i = 0; i < 64; i += 4) {
    hex += Number.parseInt(bits.slice(i, i + 4), 2).toString(16);
  }
  return hex;
}

function downsampleIfNeeded(img: DecodedRgbImage, maxDim = 256): DecodedRgbImage {
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  if (scale >= 1) return img;
  const w = Math.max(16, Math.round(img.width * scale));
  const h = Math.max(16, Math.round(img.height * scale));
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(img.height - 1, Math.floor((y / h) * img.height));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(img.width - 1, Math.floor((x / w) * img.width));
      const dstIdx = (y * w + x) * 4;
      const srcIdx = (sy * img.width + sx) * 4;
      rgba[dstIdx] = img.rgba[srcIdx];
      rgba[dstIdx + 1] = img.rgba[srcIdx + 1];
      rgba[dstIdx + 2] = img.rgba[srcIdx + 2];
      rgba[dstIdx + 3] = 255;
    }
  }
  return { width: w, height: h, rgba };
}

export function analyzeImageBuffer(buffer: Buffer, mimeType: string): ImageForensicResult {
  const startedAt = performance.now();
  const decodedRaw = decodeImageBuffer(buffer, mimeType);
  const metadata = extractImageMetadata(buffer, mimeType, decodedRaw);

  // Fallback path if WEBP/exotic container without pure-JS pixel decoder
  if (!decodedRaw || decodedRaw.width < 8 || decodedRaw.height < 8) {
    const byteEntropyPenalty = 0.18;
    const calibration = calibrateForensicScore({
      rawManipulationScore: metadata.aiOrEditorSoftwareFlag ? 0.68 : 0.48,
      degradationPenalty: byteEntropyPenalty,
    });
    const grid = Array.from({ length: 16 }, () => Array.from({ length: 16 }, () => 0.25));
    return {
      engineModule: 'image',
      modelVersion: 'TruthLens-Img-Baseline-v1.0 (ELA+Freq+EXIF)',
      modelStatus: 'baseline',
      inferenceTimeMs: Math.round(performance.now() - startedAt),
      calibration,
      perceptualDHash: '0000000000000000',
      metadata,
      heatmapGrid: grid,
      suspiciousRegions: [],
      signals: [
        {
          signal: 'Metadata Provenance Check',
          value: metadata.aiOrEditorSoftwareFlag ? 0.8 : 0.45,
          weight: 0.5,
          contribution: metadata.aiOrEditorSoftwareFlag ? 0.4 : 0.225,
          interpretation: 'Container format decoded at header level; pixel ELA requires JPEG/PNG.',
        },
      ],
      summary:
        'Header-level forensic inspection completed. Full spatial ELA heatmap requires decoded JPEG or PNG pixel buffers.',
      limitations:
        'Baseline heuristic + signal-processing detector (not yet fine-tuned on FaceForensics++/Celeb-DF). WEBP pixel-level decoding is limited in CPU baseline mode.',
    };
  }

  const perceptualDHash = computePerceptualDHash(decodedRaw);
  const workImg = downsampleIfNeeded(decodedRaw, 256);

  // 1. Error Level Analysis (re-encode at JPEG q=90 and compare residual differences)
  let redecodedData: Uint8Array = workImg.rgba;
  try {
    const reencoded = jpeg.encode({ width: workImg.width, height: workImg.height, data: workImg.rgba }, 90);
    const redecoded = jpeg.decode(reencoded.data, { useTArray: true });
    if (redecoded?.data && redecoded.data.length >= workImg.rgba.length) {
      redecodedData = redecoded.data;
    }
  } catch {
    redecodedData = workImg.rgba;
  }

  const gridSize = 16;
  const gridSums = Array.from({ length: gridSize }, () => new Float64Array(gridSize));
  const gridCounts = Array.from({ length: gridSize }, () => new Uint32Array(gridSize));

  let totalEla = 0;
  let totalLaplacian = 0;
  let pixelCount = 0;

  for (let y = 1; y < workImg.height - 1; y++) {
    const gy = Math.min(gridSize - 1, Math.floor((y / workImg.height) * gridSize));
    for (let x = 1; x < workImg.width - 1; x++) {
      const gx = Math.min(gridSize - 1, Math.floor((x / workImg.width) * gridSize));
      const idx = (y * workImg.width + x) * 4;

      const elaDiff =
        (Math.abs(workImg.rgba[idx] - redecodedData[idx]) +
          Math.abs(workImg.rgba[idx + 1] - redecodedData[idx + 1]) +
          Math.abs(workImg.rgba[idx + 2] - redecodedData[idx + 2])) /
        (3 * 255);

      const centerGray = 0.299 * workImg.rgba[idx] + 0.587 * workImg.rgba[idx + 1] + 0.114 * workImg.rgba[idx + 2];
      const upIdx = ((y - 1) * workImg.width + x) * 4;
      const downIdx = ((y + 1) * workImg.width + x) * 4;
      const leftIdx = (y * workImg.width + (x - 1)) * 4;
      const rightIdx = (y * workImg.width + (x + 1)) * 4;
      const lap =
        Math.abs(
          4 * centerGray -
            (0.299 * workImg.rgba[upIdx] + 0.587 * workImg.rgba[upIdx + 1] + 0.114 * workImg.rgba[upIdx + 2]) -
            (0.299 * workImg.rgba[downIdx] + 0.587 * workImg.rgba[downIdx + 1] + 0.114 * workImg.rgba[downIdx + 2]) -
            (0.299 * workImg.rgba[leftIdx] + 0.587 * workImg.rgba[leftIdx + 1] + 0.114 * workImg.rgba[leftIdx + 2]) -
            (0.299 * workImg.rgba[rightIdx] + 0.587 * workImg.rgba[rightIdx + 1] + 0.114 * workImg.rgba[rightIdx + 2])
        ) / 255;

      gridSums[gy][gx] += elaDiff * 0.7 + lap * 0.3;
      gridCounts[gy][gx] += 1;
      totalEla += elaDiff;
      totalLaplacian += lap;
      pixelCount += 1;
    }
  }

  const rawGrid: number[][] = [];
  let maxCell = 0.0001;
  let cellMeanSum = 0;
  const cellValues: number[] = [];

  for (let gy = 0; gy < gridSize; gy++) {
    const row: number[] = [];
    for (let gx = 0; gx < gridSize; gx++) {
      const val = gridCounts[gy][gx] > 0 ? gridSums[gy][gx] / gridCounts[gy][gx] : 0;
      row.push(val);
      cellValues.push(val);
      cellMeanSum += val;
      if (val > maxCell) maxCell = val;
    }
    rawGrid.push(row);
  }

  const cellMean = cellMeanSum / cellValues.length;
  const cellVariance =
    cellValues.reduce((acc, v) => acc + (v - cellMean) ** 2, 0) / cellValues.length;
  const elaStd = Math.sqrt(cellVariance);

  // Normalize heatmap 0..1 for Grad-CAM / ELA visual overlay
  const heatmapGrid = rawGrid.map((row) =>
    row.map((val) => Number(Math.min(1, val / maxCell).toFixed(3)))
  );

  // Localize top anomalous spatial cells (> mean + 1.4 * std)
  const suspiciousRegions: SuspiciousRegion[] = [];
  const threshold = cellMean + 1.35 * elaStd;
  for (let gy = 0; gy < gridSize; gy++) {
    for (let gx = 0; gx < gridSize; gx++) {
      if (rawGrid[gy][gx] > threshold && suspiciousRegions.length < 6) {
        suspiciousRegions.push({
          xPct: Number(((gx / gridSize) * 100).toFixed(1)),
          yPct: Number(((gy / gridSize) * 100).toFixed(1)),
          wPct: Number((100 / gridSize).toFixed(1)),
          hPct: Number((100 / gridSize).toFixed(1)),
          intensity: heatmapGrid[gy][gx],
          reason: 'Elevated compression residual & local edge energy variance',
        });
      }
    }
  }

  const meanEla = pixelCount > 0 ? totalEla / pixelCount : 0;
  const meanLap = pixelCount > 0 ? totalLaplacian / pixelCount : 0;

  // Signal 1: Spatial ELA dispersion (spliced/edited regions exhibit localized ELA spikes vs uniform background)
  const elaDispersionSignal = Math.min(1, (elaStd / Math.max(0.004, meanEla)) * 0.48);
  // Signal 2: High-frequency noise residual anomaly (either overly smooth AI synthesis or sharpened artifacts)
  const noiseAnomalySignal =
    meanLap < 0.03 ? 0.65 : meanLap > 0.28 ? 0.62 : Math.min(0.45, Math.abs(meanLap - 0.11) * 2.2);
  // Signal 3: Metadata provenance signal
  const metadataSignal = metadata.aiOrEditorSoftwareFlag
    ? 0.85
    : !metadata.hasExif
      ? 0.56
      : metadata.cameraMake
        ? 0.18
        : 0.42;

  const rawManipulationScore =
    elaDispersionSignal * 0.45 + noiseAnomalySignal * 0.3 + metadataSignal * 0.25;

  const lowResPenalty = Math.min(decodedRaw.width, decodedRaw.height) < 320 ? 0.08 : 0;
  const missingExifPenalty = !metadata.hasExif ? 0.05 : 0;

  const calibration = calibrateForensicScore({
    rawManipulationScore,
    temperature: 1.35,
    degradationPenalty: lowResPenalty + missingExifPenalty,
  });

  const signals: SignalContribution[] = [
    {
      signal: 'ELA Spatial Dispersion',
      value: Number(elaDispersionSignal.toFixed(3)),
      weight: 0.45,
      contribution: Number((elaDispersionSignal * 0.45).toFixed(3)),
      interpretation:
        elaDispersionSignal > 0.55
          ? 'Localized compression residual spikes suggest possible region splicing or selective retouching.'
          : 'Compression residuals appear relatively uniform across image blocks.',
    },
    {
      signal: 'High-Frequency Texture Residual',
      value: Number(noiseAnomalySignal.toFixed(3)),
      weight: 0.3,
      contribution: Number((noiseAnomalySignal * 0.3).toFixed(3)),
      interpretation:
        meanLap < 0.03
          ? 'Unusually low micro-texture variance (consistent with synthetic smoothing or heavy denoising).'
          : 'Laplacian high-frequency residual falls within typical photographic range.',
    },
    {
      signal: 'EXIF & Provenance Metadata',
      value: Number(metadataSignal.toFixed(3)),
      weight: 0.25,
      contribution: Number((metadataSignal * 0.25).toFixed(3)),
      interpretation: metadata.aiOrEditorSoftwareFlag
        ? `Software tag indicates editing/generative tooling (${metadata.softwareTag}).`
        : metadata.hasExif
          ? `Camera metadata present (${metadata.cameraMake ?? 'Unknown'} ${metadata.cameraModel ?? ''}).`
          : 'Camera EXIF metadata absent; common after social-platform re-encoding.',
    },
  ];

  const summary = `Baseline Image Forensics (${decodedRaw.width}x${decodedRaw.height} ${mimeType}) produced calibrated risk ${(calibration.calibratedScore * 100).toFixed(1)}% ± ${(calibration.uncertaintyMargin * 100).toFixed(1)}% (${calibration.verdictLabel.replace('_', ' ')}). Localized ${suspiciousRegions.length} elevated-residual spatial patch(es).`;

  return {
    engineModule: 'image',
    modelVersion: 'TruthLens-Img-Baseline-v1.0 (ELA+Freq+EXIF)',
    modelStatus: 'baseline',
    inferenceTimeMs: Math.max(1, Math.round(performance.now() - startedAt)),
    calibration,
    perceptualDHash,
    metadata,
    heatmapGrid,
    suspiciousRegions,
    signals,
    summary,
    limitations:
      'Baseline signal-processing & ELA detector calibrated on CPU. Cannot distinguish benign Photoshop color grading or social-media recompression from adversarial deepfakes with certainty; pending fine-tuned EfficientNet/ViT weights trained on FF++/Celeb-DF.',
  };
}
