import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export type SupportedMediaType = 'image' | 'video' | 'audio';

export interface ValidatedMediaSignature {
  mediaType: SupportedMediaType;
  mimeType: string;
  extension: string;
}

const SAFE_SEGMENT_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
const SAFE_STORAGE_KEY_REGEX = /^[a-zA-Z0-9_-]{1,64}\/[a-f0-9-]{36}\.[a-z0-9]{2,5}$/;

export function detectMediaByMagicBytes(buffer: Buffer): ValidatedMediaSignature | null {
  if (buffer.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mediaType: 'image', mimeType: 'image/jpeg', extension: 'jpg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mediaType: 'image', mimeType: 'image/png', extension: 'png' };
  }

  // RIFF container -> WEBP or WAV
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF') {
    const fourCC = buffer.subarray(8, 12).toString('ascii');
    if (fourCC === 'WEBP') {
      return { mediaType: 'image', mimeType: 'image/webp', extension: 'webp' };
    }
    if (fourCC === 'WAVE') {
      return { mediaType: 'audio', mimeType: 'audio/wav', extension: 'wav' };
    }
  }

  // MP4 / QuickTime MOV: 'ftyp' at bytes 4..8
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString('ascii');
    if (brand.startsWith('qt')) {
      return { mediaType: 'video', mimeType: 'video/quicktime', extension: 'mov' };
    }
    if (brand === 'M4A ') {
      return { mediaType: 'audio', mimeType: 'audio/mp4', extension: 'm4a' };
    }
    return { mediaType: 'video', mimeType: 'video/mp4', extension: 'mp4' };
  }

  // WebM / Matroska EBML header: 1A 45 DF A3
  if (
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3
  ) {
    return { mediaType: 'video', mimeType: 'video/webm', extension: 'webm' };
  }

  // MP3: ID3 tag or MPEG sync frame (FF FB / FF F3 / FF F2)
  if (
    buffer.subarray(0, 3).toString('ascii') === 'ID3' ||
    (buffer[0] === 0xff && (buffer[1] === 0xfb || buffer[1] === 0xf3 || buffer[1] === 0xf2))
  ) {
    return { mediaType: 'audio', mimeType: 'audio/mpeg', extension: 'mp3' };
  }

  // FLAC: 'fLaC'
  if (buffer.subarray(0, 4).toString('ascii') === 'fLaC') {
    return { mediaType: 'audio', mimeType: 'audio/flac', extension: 'flac' };
  }

  // OGG: 'OggS'
  if (buffer.subarray(0, 4).toString('ascii') === 'OggS') {
    return { mediaType: 'audio', mimeType: 'audio/ogg', extension: 'ogg' };
  }

  return null;
}

export function sanitizeDisplayFilename(rawName: string): string {
  const base = path.basename(rawName || 'evidence_upload');
  const cleaned = base
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]/g, '_')
    .trim();
  if (!cleaned) {
    return 'evidence_upload';
  }
  return cleaned.slice(0, 255);
}

export function resolveConfinedVaultPath(vaultRootDir: string, storageKey: string): string {
  if (!SAFE_STORAGE_KEY_REGEX.test(storageKey)) {
    throw new Error('Invalid storage key format.');
  }
  const normalizedRoot = path.resolve(vaultRootDir);
  const resolvedTarget = path.resolve(normalizedRoot, storageKey);
  if (!resolvedTarget.startsWith(normalizedRoot + path.sep)) {
    throw new Error('Path traversal attempt blocked.');
  }
  return resolvedTarget;
}

export async function writeImmutableEvidenceFile(
  vaultRootDir: string,
  organizationId: string,
  extension: string,
  bytes: Buffer
): Promise<{ storageKey: string; absolutePath: string }> {
  if (!SAFE_SEGMENT_REGEX.test(organizationId)) {
    throw new Error('Invalid organization identifier.');
  }
  if (!/^[a-z0-9]{2,5}$/.test(extension)) {
    throw new Error('Invalid media extension.');
  }

  const normalizedRoot = path.resolve(vaultRootDir);
  const orgDir = path.resolve(normalizedRoot, organizationId);
  if (!orgDir.startsWith(normalizedRoot + path.sep)) {
    throw new Error('Path traversal attempt blocked.');
  }

  await fs.mkdir(orgDir, { recursive: true });

  const fileUuid = crypto.randomUUID();
  const storageKey = `${organizationId}/${fileUuid}.${extension}`;
  const absolutePath = resolveConfinedVaultPath(normalizedRoot, storageKey);

  // Exclusive create ('wx') guarantees original evidence never overwrites an existing file
  await fs.writeFile(absolutePath, bytes, { flag: 'wx', mode: 0o444 });

  return { storageKey, absolutePath };
}
