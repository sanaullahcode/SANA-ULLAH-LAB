export function hammingDistanceHex(hexA: string, hexB: string): number {
  if (!hexA || !hexB || hexA.length !== hexB.length) {
    return 64;
  }
  let dist = 0;
  for (let i = 0; i < hexA.length; i++) {
    const xor = Number.parseInt(hexA[i], 16) ^ Number.parseInt(hexB[i], 16);
    if (!Number.isFinite(xor)) return 64;
    let v = xor;
    while (v > 0) {
      dist += v & 1;
      v >>= 1;
    }
  }
  return dist;
}

export function comparePerceptualFingerprints(params: {
  hashA: string;
  hashB: string;
  sha256A: string;
  sha256B: string;
}): {
  exactByteDuplicate: boolean;
  hammingDistance: number;
  similarityPct: number;
  relationship: 'exact_duplicate' | 'near_duplicate' | 'visually_related' | 'distinct';
  notice: string;
} {
  const exactByteDuplicate = params.sha256A.toLowerCase() === params.sha256B.toLowerCase();
  if (exactByteDuplicate) {
    return {
      exactByteDuplicate: true,
      hammingDistance: 0,
      similarityPct: 100,
      relationship: 'exact_duplicate',
      notice:
        'Exact cryptographic SHA-256 match. Media bytes are identical; original external provenance remains unverified without external source records.',
    };
  }

  const hammingDistance = hammingDistanceHex(params.hashA, params.hashB);
  const similarityPct = Number((((64 - hammingDistance) / 64) * 100).toFixed(1));
  const relationship =
    hammingDistance <= 4
      ? 'near_duplicate'
      : hammingDistance <= 14
        ? 'visually_related'
        : 'distinct';

  return {
    exactByteDuplicate: false,
    hammingDistance,
    similarityPct,
    relationship,
    notice:
      'Perceptual dHash comparison measures visual similarity across vault evidence; it does not assert which file is the original external source.',
  };
}
