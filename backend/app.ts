import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { createApiKeyRouter } from './api/apiKeyRoutes.ts';
import { createAssistantRouter } from './api/assistantRoutes.ts';
import { createEvidenceRouter } from './api/evidenceRoutes.ts';
import { createForensicRouter } from './api/forensicRoutes.ts';
import { createHealthRouter } from './api/healthRoutes.ts';
import { createSystemRouter } from './api/systemRoutes.ts';
import { loadServerConfig, type ServerConfig } from './core/config.ts';
import { requireFirebaseAuth, type AuthenticatedRequest } from './security/authMiddleware.ts';
import { createRateLimitMiddleware } from './security/rateLimiter.ts';

export interface AppDependencies {
  config?: ServerConfig;
  authMiddleware?: (req: AuthenticatedRequest, res: Response, next: NextFunction) => Promise<void> | void;
}

export function createBackendApp(deps: AppDependencies = {}): Express {
  const config = deps.config ?? loadServerConfig();
  const authMiddleware = deps.authMiddleware ?? requireFirebaseAuth;
  const rateLimiter = createRateLimitMiddleware(config.rateLimitPerMinute);

  const app = express();
  app.set('trust proxy', 1);

  // Baseline security headers (avoid X-Frame-Options to remain compatible with AI Studio iframe)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '15mb' }));

  // Unauthenticated readiness probe
  app.use('/api', createHealthRouter());

  // Protected forensic & system routes
  app.use('/api/system', authMiddleware, rateLimiter, createSystemRouter(config));
  app.use('/api/evidence', authMiddleware, rateLimiter, createEvidenceRouter(config));
  app.use('/api/forensic', authMiddleware, rateLimiter, createForensicRouter(config));
  app.use('/api/assistant', authMiddleware, rateLimiter, createAssistantRouter());
  app.use('/api/keys', authMiddleware, rateLimiter, createApiKeyRouter());

  // Safe JSON error fallback for API routes
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Forensic API endpoint not found.' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof SyntaxError) {
      res.status(400).json({ error: 'Malformed JSON request payload.' });
      return;
    }
    res.status(500).json({ error: 'Internal forensic service error.' });
  });

  return app;
}
