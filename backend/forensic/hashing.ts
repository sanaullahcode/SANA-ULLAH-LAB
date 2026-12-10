import crypto from 'node:crypto';
import fs from 'node:fs/promises';

export function computeSha256Hex(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export async function computeFileSha256Hex(filePath: string): Promise<string> {
  const data = await fs.readFile(filePath);
  return computeSha256Hex(data);
}

export function timingSafeHashEquals(a: string, b: string): boolean {
  if (a.length !== 64 || b.length !== 64) {
    return false;
  }
  const bufA = Buffer.from(a.toLowerCase(), 'utf8');
  const bufB = Buffer.from(b.toLowerCase(), 'utf8');
  return crypto.timingSafeEqual(bufA, bufB);
}
