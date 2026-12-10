import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { computeFileSha256Hex, computeSha256Hex, timingSafeHashEquals } from '../backend/forensic/hashing.ts';
import {
  detectMediaByMagicBytes,
  resolveConfinedVaultPath,
  sanitizeDisplayFilename,
  writeImmutableEvidenceFile,
} from '../backend/security/fileValidator.ts';
import { SlidingWindowRateLimiter } from '../backend/security/rateLimiter.ts';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))
  );
});

describe('Magic-Byte File Validation & Path Confinement', () => {
  it('accepts valid PNG, JPEG, WAV, and MP4 signatures', () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
    const wav = Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt ', 'binary');
    const mp4 = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);

    expect(detectMediaByMagicBytes(png)?.mimeType).toBe('image/png');
    expect(detectMediaByMagicBytes(jpg)?.mimeType).toBe('image/jpeg');
    expect(detectMediaByMagicBytes(wav)?.mimeType).toBe('audio/wav');
    expect(detectMediaByMagicBytes(mp4)?.mimeType).toBe('video/mp4');
  });

  it('rejects disguised HTML scripts, SVG, ELF binaries, and tiny buffers', () => {
    const htmlScript = Buffer.from('<html><script>alert(1)</script></html>', 'utf8');
    const svgXss = Buffer.from('<svg onload=alert(1)></svg>', 'utf8');
    const elfBinary = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00]);

    expect(detectMediaByMagicBytes(htmlScript)).toBeNull();
    expect(detectMediaByMagicBytes(svgXss)).toBeNull();
    expect(detectMediaByMagicBytes(elfBinary)).toBeNull();
    expect(detectMediaByMagicBytes(Buffer.from([0x89, 0x50]))).toBeNull();
  });

  it('sanitizes malicious filenames and blocks path traversal storage keys', () => {
    expect(sanitizeDisplayFilename('../../etc/passwd')).toBe('passwd');
    expect(sanitizeDisplayFilename('clip<script>.mp4')).toBe('clip_script_.mp4');

    const root = '/tmp/truthlens_vault_test';
    expect(() => resolveConfinedVaultPath(root, '../etc/passwd')).toThrow();
    expect(() => resolveConfinedVaultPath(root, 'org1/../../secret.png')).toThrow();
    expect(() => resolveConfinedVaultPath(root, 'org1/not-a-uuid.png')).toThrow();

    const validKey = 'org_abc123/123e4567-e89b-12d3-a456-426614174000.png';
    expect(resolveConfinedVaultPath(root, validKey)).toBe(path.resolve(root, validKey));
  });
});

describe('Cryptographic Hashing & Immutable Vault Storage', () => {
  it('writes evidence bytes read-only and verifies exact SHA-256 digest', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'truthlens-vault-'));
    tempDirs.push(tmpRoot);

    const payload = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x11, 0x22, 0x33, 0x44]);
    const expectedHash = computeSha256Hex(payload);

    const { storageKey, absolutePath } = await writeImmutableEvidenceFile(
      tmpRoot,
      'org_test01',
      'png',
      payload
    );

    expect(storageKey.startsWith('org_test01/')).toBe(true);
    const computedFromDisk = await computeFileSha256Hex(absolutePath);
    expect(timingSafeHashEquals(computedFromDisk, expectedHash)).toBe(true);
    expect(timingSafeHashEquals(computedFromDisk, '0'.repeat(64))).toBe(false);
  });
});

describe('SlidingWindowRateLimiter', () => {
  it('enforces per-window quotas and returns retry-after when exceeded', () => {
    const limiter = new SlidingWindowRateLimiter(2, 60_000);
    const t0 = 1_000_000;

    expect(limiter.check('uid:u1', t0).allowed).toBe(true);
    expect(limiter.check('uid:u1', t0 + 100).allowed).toBe(true);

    const blocked = limiter.check('uid:u1', t0 + 200);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);

    // Resets after window elapses
    expect(limiter.check('uid:u1', t0 + 60_001).allowed).toBe(true);
  });
});
