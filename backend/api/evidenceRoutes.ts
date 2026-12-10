import { Router } from 'express';
import multer from 'multer';
import type { ServerConfig } from '../core/config.ts';
import { computeFileSha256Hex, computeSha256Hex, timingSafeHashEquals } from '../forensic/hashing.ts';
import { IngestEvidenceBodySchema, VerifyIntegrityBodySchema } from '../schemas/evidenceSchemas.ts';
import type { AuthenticatedRequest } from '../security/authMiddleware.ts';
import {
  detectMediaByMagicBytes,
  resolveConfinedVaultPath,
  sanitizeDisplayFilename,
  writeImmutableEvidenceFile,
} from '../security/fileValidator.ts';

export function createEvidenceRouter(config: ServerConfig): Router {
  const router = Router();

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: config.maxUploadBytes,
      files: 1,
    },
  });

  router.post(
    '/ingest',
    (req, res, next) => {
      upload.single('file')(req, res, (err: unknown) => {
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            res.status(413).json({
              error: `File exceeds maximum allowed upload limit (${Math.round(config.maxUploadBytes / (1024 * 1024))} MB).`,
            });
            return;
          }
          res.status(400).json({ error: `Upload rejected: ${err.message}` });
          return;
        }
        if (err) {
          res.status(400).json({ error: 'Invalid multipart upload request.' });
          return;
        }
        next();
      });
    },
    async (req: AuthenticatedRequest, res) => {
      try {
        const parsedBody = IngestEvidenceBodySchema.safeParse(req.body);
        if (!parsedBody.success) {
          res.status(400).json({
            error: 'Invalid case or organization metadata.',
            details: parsedBody.error.flatten().fieldErrors,
          });
          return;
        }

        const uploaded = req.file;
        if (!uploaded || !uploaded.buffer || uploaded.buffer.length === 0) {
          res.status(400).json({ error: 'No non-empty media file provided.' });
          return;
        }

        const detected = detectMediaByMagicBytes(uploaded.buffer);
        if (!detected) {
          res.status(415).json({
            error: 'Unsupported or unverified media binary signature. Only valid JPEG, PNG, WEBP, MP4, MOV, WEBM, WAV, MP3, FLAC, or OGG files are accepted.',
          });
          return;
        }

        const sha256Hash = computeSha256Hex(uploaded.buffer);
        const sanitizedFilename = sanitizeDisplayFilename(uploaded.originalname);

        const { storageKey } = await writeImmutableEvidenceFile(
          config.vaultRootDir,
          parsedBody.data.organizationId,
          detected.extension,
          uploaded.buffer
        );

        res.status(201).json({
          ingestedAt: new Date().toISOString(),
          actorUid: req.authUser?.uid,
          organizationId: parsedBody.data.organizationId,
          caseId: parsedBody.data.caseId,
          originalFilename: sanitizedFilename,
          sanitizedStorageKey: storageKey,
          mediaType: detected.mediaType,
          mimeType: detected.mimeType,
          byteSize: uploaded.buffer.length,
          sha256Hash,
          integrityStatus: 'verified',
          notice:
            'Original file bytes preserved read-only. SHA-256 proves integrity since ingestion and does not assert media authenticity.',
        });
      } catch {
        res.status(500).json({ error: 'Evidence ingestion failed safely.' });
      }
    }
  );

  router.post('/verify-integrity', async (req: AuthenticatedRequest, res) => {
    const parsed = VerifyIntegrityBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid integrity verification payload.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    try {
      const targetPath = resolveConfinedVaultPath(config.vaultRootDir, parsed.data.storageKey);
      const computedSha256 = await computeFileSha256Hex(targetPath);
      const verified = timingSafeHashEquals(computedSha256, parsed.data.expectedSha256);

      res.status(200).json({
        verified,
        computedSha256,
        expectedSha256: parsed.data.expectedSha256.toLowerCase(),
        checkedAt: new Date().toISOString(),
        checkedByUid: req.authUser?.uid,
        notice:
          'Cryptographic verification confirms whether stored bytes match the ingestion SHA-256 digest; it does not evaluate deepfake manipulation.',
      });
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'ENOENT') {
        res.status(404).json({ error: 'Evidence binary not found in local vault storage.' });
        return;
      }
      res.status(400).json({ error: 'Unable to verify evidence integrity for the supplied storage key.' });
    }
  });

  return router;
}
