export type VerdictLabel = 'low_risk' | 'inconclusive' | 'elevated_risk' | 'high_risk';

export interface CalibratedPrediction {
  rawScore: number;
  calibratedScore: number;
  calibratedConfidence: number;
  uncertaintyMargin: number;
  verdictLabel: VerdictLabel;
  shannonEntropy: number;
}

export function clampProbability(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  return Math.min(0.985, Math.max(0.015, value));
}

export function temperatureScaleProbability(rawProb: number, temperature = 1.35): number {
  const p = clampProbability(rawProb);
  const logit = Math.log(p / (1 - p));
  const scaled = 1 / (1 + Math.exp(-logit / Math.max(0.5, temperature)));
  return Number(clampProbability(scaled).toFixed(4));
}

export function computeBinaryEntropy(prob: number): number {
  const p = clampProbability(prob);
  const h = -(p * Math.log2(p) + (1 - p) * Math.log2(1 - p));
  return Number(Math.min(1, Math.max(0, h)).toFixed(4));
}

export function calibrateForensicScore(params: {
  rawManipulationScore: number;
  temperature?: number;
  degradationPenalty?: number;
}): CalibratedPrediction {
  const rawScore = clampProbability(params.rawManipulationScore);
  const calibratedScore = temperatureScaleProbability(rawScore, params.temperature ?? 1.35);
  const shannonEntropy = computeBinaryEntropy(calibratedScore);

  const degradation = Math.min(0.25, Math.max(0, params.degradationPenalty ?? 0));
  // Epistemic uncertainty reflects boundary proximity + signal degradation; never zero
  const uncertaintyMargin = Number(
    Math.min(0.35, Math.max(0.06, 0.06 + shannonEntropy * 0.14 + degradation)).toFixed(4)
  );

  // Calibrated confidence is bounded below 0.96 to uphold anti-100%-certainty policy
  const distanceFromBoundary = Math.abs(calibratedScore - 0.5) * 2;
  const calibratedConfidence = Number(
    Math.min(0.95, Math.max(0.2, 0.45 + distanceFromBoundary * 0.45 - degradation * 0.6)).toFixed(4)
  );

  let verdictLabel: VerdictLabel = 'inconclusive';
  if (uncertaintyMargin >= 0.24 || (calibratedScore >= 0.42 && calibratedScore <= 0.58)) {
    verdictLabel = 'inconclusive';
  } else if (calibratedScore < 0.42) {
    verdictLabel = 'low_risk';
  } else if (calibratedScore < 0.72) {
    verdictLabel = 'elevated_risk';
  } else {
    verdictLabel = 'high_risk';
  }

  return {
    rawScore: Number(rawScore.toFixed(4)),
    calibratedScore,
    calibratedConfidence,
    uncertaintyMargin,
    verdictLabel,
    shannonEntropy,
  };
}
