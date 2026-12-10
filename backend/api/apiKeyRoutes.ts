import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { computeSha256Hex } from '../forensic/hashing.ts';
import type { AuthenticatedRequest } from '../security/authMiddleware.ts';

const CreateApiKeySchema = z.object({
  label: z.string().min(2).max(80),
});

export function createApiKeyRouter(): Router {
  const router = Router();

  router.post('/generate', (req: AuthenticatedRequest, res) => {
    const parsed = CreateApiKeySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Key label must be between 2 and 80 characters.' });
      return;
    }

    const rawSecret = `tl_live_${crypto.randomBytes(24).toString('hex')}`;
    const keyPrefix = rawSecret.slice(0, 14);
    const keySha256 = computeSha256Hex(Buffer.from(rawSecret, 'utf8'));

    res.status(201).json({
      label: parsed.data.label.trim(),
      plaintextKeyOnce: rawSecret,
      keyPrefix,
      keySha256,
      notice: 'Store this key securely now. Only the SHA-256 digest and prefix are persisted.',
    });
  });

  return router;
}
