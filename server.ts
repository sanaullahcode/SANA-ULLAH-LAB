import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { createBackendApp } from './backend/app.ts';
import { loadServerConfig } from './backend/core/config.ts';

async function startServer() {
  const config = loadServerConfig();
  const app = createBackendApp({ config });

  if (config.nodeEnv !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(config.port, '0.0.0.0', () => {
    console.log(`TruthLens AI server listening on port ${config.port}`);
  });
}

startServer().catch((error) => {
  console.error('Failed to start TruthLens AI server:', error);
  process.exit(1);
});
