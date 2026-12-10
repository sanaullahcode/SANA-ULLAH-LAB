import path from 'node:path';

export interface ServerConfig {
  port: number;
  maxUploadBytes: number;
  vaultRootDir: string;
  rateLimitPerMinute: number;
  nodeEnv: string;
}

export function loadServerConfig(): ServerConfig {
  const maxMbRaw = Number.parseInt(process.env.TRUTHLENS_UPLOAD_MAX_MB ?? '50', 10);
  const maxMb = Number.isFinite(maxMbRaw) && maxMbRaw > 0 && maxMbRaw <= 500 ? maxMbRaw : 50;

  const rateRaw = Number.parseInt(process.env.TRUTHLENS_RATE_LIMIT_PER_MIN ?? '60', 10);
  const rateLimitPerMinute = Number.isFinite(rateRaw) && rateRaw > 0 ? rateRaw : 60;

  const vaultDirName = (process.env.TRUTHLENS_VAULT_DIR ?? '.vault_storage').trim() || '.vault_storage';
  const vaultRootDir = path.resolve(process.cwd(), vaultDirName);

  return {
    port: Number.parseInt(process.env.PORT ?? '3000', 10) || 3000,
    maxUploadBytes: maxMb * 1024 * 1024,
    vaultRootDir,
    rateLimitPerMinute,
    nodeEnv: process.env.NODE_ENV ?? 'development',
  };
}
