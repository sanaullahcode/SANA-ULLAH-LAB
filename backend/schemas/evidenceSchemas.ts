import { z } from 'zod';

export const SafeIdSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9_-]+$/, 'Identifier must contain only alphanumeric characters, underscores, or hyphens.');

export const IngestEvidenceBodySchema = z.object({
  organizationId: SafeIdSchema,
  caseId: SafeIdSchema,
});

export const VerifyIntegrityBodySchema = z.object({
  storageKey: z
    .string()
    .min(10)
    .max(255)
    .regex(/^[a-zA-Z0-9_-]{1,64}\/[a-f0-9-]{36}\.[a-z0-9]{2,5}$/, 'Invalid storageKey format.'),
  expectedSha256: z
    .string()
    .length(64)
    .regex(/^[a-f0-9]{64}$/i, 'Invalid SHA-256 hex digest.'),
});
