import fs from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createBackendApp } from '../backend/app.ts';
import type { ServerConfig } from '../backend/core/config.ts';
import { computeSha256Hex } from '../backend/forensic/hashing.ts';
import type { AuthenticatedRequest } from '../backend/security/authMiddleware.ts';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))
  );
});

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

describe('Phase 2 Express Forensic API Foundation', () => {
  it('serves /api/health without auth and blocks unauthenticated /api/system/capabilities', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'truthlens-api-'));
    tempDirs.push(tmpRoot);

    const config: ServerConfig = {
      port: 0,
      maxUploadBytes: 5 * 1024 * 1024,
      vaultRootDir: tmpRoot,
      rateLimitPerMinute: 60,
      nodeEnv: 'test',
    };

    const app = createBackendApp({ config });

    await withServer(app, async (baseUrl) => {
      const healthRes = await fetch(`${baseUrl}/api/health`);
      expect(healthRes.status).toBe(200);
      const healthJson = await healthRes.json();
      expect(healthJson.status).toBe('ok');
      expect(healthJson.phase).toBe(10);

      const unauthRes = await fetch(`${baseUrl}/api/system/capabilities`);
      expect(unauthRes.status).toBe(401);
    });
  });

  it('ingests valid PNG, rejects disguised HTML, and verifies stored SHA-256 integrity', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'truthlens-api-'));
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
          uid: 'test_investigator_01',
          email: 'investigator@truthlens.test',
          emailVerified: true,
        };
        next();
      },
    });

    await withServer(app, async (baseUrl) => {
      // 1. Disguised HTML upload must be rejected (415)
      const maliciousForm = new FormData();
      maliciousForm.append('organizationId', 'org_test_01');
      maliciousForm.append('caseId', 'case_test_01');
      maliciousForm.append(
        'file',
        new Blob(['<html><script>alert(1)</script></html>'], { type: 'image/png' }),
        'fake_image.png'
      );

      const rejectRes = await fetch(`${baseUrl}/api/evidence/ingest`, {
        method: 'POST',
        body: maliciousForm,
      });
      expect(rejectRes.status).toBe(415);

      // 2. Valid PNG upload must succeed (201) with exact SHA-256
      const pngBytes = Buffer.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44,
        0x52,
      ]);
      const expectedSha = computeSha256Hex(pngBytes);

      const validForm = new FormData();
      validForm.append('organizationId', 'org_test_01');
      validForm.append('caseId', 'case_test_01');
      validForm.append('file', new Blob([pngBytes], { type: 'image/png' }), '../../evil.png');

      const ingestRes = await fetch(`${baseUrl}/api/evidence/ingest`, {
        method: 'POST',
        body: validForm,
      });
      expect(ingestRes.status).toBe(201);
      const receipt = await ingestRes.json();
      expect(receipt.sha256Hash).toBe(expectedSha);
      expect(receipt.originalFilename).toBe('evil.png');
      expect(receipt.mediaType).toBe('image');

      // 3. Verify integrity endpoint confirms stored digest matches
      const verifyOk = await fetch(`${baseUrl}/api/evidence/verify-integrity`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storageKey: receipt.sanitizedStorageKey,
          expectedSha256: expectedSha,
        }),
      });
      expect(verifyOk.status).toBe(200);
      const verifyOkJson = await verifyOk.json();
      expect(verifyOkJson.verified).toBe(true);

      // 4. Tampered expected hash reports mismatch
      const verifyFail = await fetch(`${baseUrl}/api/evidence/verify-integrity`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storageKey: receipt.sanitizedStorageKey,
          expectedSha256: 'f'.repeat(64),
        }),
      });
      expect(verifyFail.status).toBe(200);
      const verifyFailJson = await verifyFail.json();
      expect(verifyFailJson.verified).toBe(false);
    });
  });
});
