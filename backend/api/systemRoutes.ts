import { Router } from 'express';
import type { ServerConfig } from '../core/config.ts';
import type { AuthenticatedRequest } from '../security/authMiddleware.ts';

export function createSystemRouter(config: ServerConfig): Router {
  const router = Router();

  router.get('/capabilities', (req: AuthenticatedRequest, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    const assistantReady = Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
    res.status(200).json({
      platform: 'TruthLens AI',
      currentPhase: 'Full Platform (Phases 1-10 Operational Baseline)',
      executionMode: 'CPU-Compatible Node.js + Express + Firestore',
      maxUploadMb: Math.round(config.maxUploadBytes / (1024 * 1024)),
      rateLimitPerMinute: config.rateLimitPerMinute,
      assistantReady,
      authenticatedActorUid: req.authUser?.uid ?? null,
      modules: [
        { id: 'foundation', name: 'Auth, RBAC, Multi-Tenancy & Vault Ingestion', status: 'active' },
        { id: 'module_a', name: 'Module A: Image Forensics Engine (ELA+Freq+EXIF)', status: 'active_baseline' },
        { id: 'module_b', name: 'Module B: Video Intelligence Engine (Keyframe+Temporal)', status: 'active_baseline' },
        { id: 'module_c', name: 'Module C: Audio Authenticity Engine (Mel+Spectral)', status: 'active_baseline' },
        { id: 'module_d', name: 'Module D: Multimodal A/V Verification', status: 'active_baseline' },
        { id: 'module_e', name: 'Module E: Explainable AI & Calibration', status: 'active' },
        { id: 'module_f', name: 'Module F: Digital Evidence & Chain of Custody', status: 'active' },
        { id: 'module_g', name: 'Module G: Media Intelligence & Similarity', status: 'active' },
        { id: 'module_h', name: 'Module H: Grounded AI Forensic Assistant', status: assistantReady ? 'active' : 'standby' },
      ],
      epistemicNotice:
        'Probabilistic forensic outputs never assert 100% certainty. Cryptographic SHA-256 verification confirms byte integrity since ingestion, not authenticity of real-world events.',
    });
  });

  return router;
}
