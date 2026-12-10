import { AlertCircle, CheckCircle2, HelpCircle, ShieldAlert } from 'lucide-react';
import type { CalibratedPrediction, SignalContribution } from '../types/forensics';

interface CalibrationCardProps {
  title: string;
  modelVersion: string;
  modelStatus: string;
  inferenceTimeMs: number;
  calibration: CalibratedPrediction;
  summary: string;
  limitations: string;
  signals: SignalContribution[];
}

const VERDICT_META: Record<
  CalibratedPrediction['verdictLabel'],
  { label: string; colorClass: string; Icon: typeof CheckCircle2 }
> = {
  low_risk: {
    label: 'Low Anomaly Risk',
    colorClass: 'text-emerald-400',
    Icon: CheckCircle2,
  },
  inconclusive: {
    label: 'Inconclusive / Elevated Uncertainty',
    colorClass: 'text-amber-400',
    Icon: HelpCircle,
  },
  elevated_risk: {
    label: 'Elevated Manipulation Risk',
    colorClass: 'text-amber-300',
    Icon: AlertCircle,
  },
  high_risk: {
    label: 'High Anomaly Risk',
    colorClass: 'text-rose-400',
    Icon: ShieldAlert,
  },
};

export function CalibrationCard({
  title,
  modelVersion,
  modelStatus,
  inferenceTimeMs,
  calibration,
  summary,
  limitations,
  signals,
}: CalibrationCardProps) {
  const verdict = VERDICT_META[calibration.verdictLabel];
  const VerdictIcon = verdict.Icon;
  const riskPct = (calibration.calibratedScore * 100).toFixed(1);
  const marginPct = (calibration.uncertaintyMargin * 100).toFixed(1);
  const confPct = (calibration.calibratedConfidence * 100).toFixed(1);

  return (
    <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h3 className="text-base font-semibold text-white">{title}</h3>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span className="font-mono">{modelVersion}</span>
            <span aria-hidden="true">·</span>
            <span className="capitalize">{modelStatus} engine</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{inferenceTimeMs} ms CPU</span>
          </div>
        </div>

        <div className={`flex items-center gap-2 text-sm font-semibold ${verdict.colorClass}`}>
          <VerdictIcon className="w-4 h-4 shrink-0" />
          <span>{verdict.label}</span>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-[#070B14] border border-slate-800 rounded-lg p-4">
          <div className="text-xs text-slate-400 mb-1">Calibrated Anomaly Score</div>
          <div className="text-2xl font-semibold text-white font-mono tabular-nums">
            {riskPct}% <span className="text-sm text-slate-400">± {marginPct}%</span>
          </div>
          <div className="mt-2 h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-cyan-500 transition-all duration-300"
              style={{ width: `${Math.min(100, calibration.calibratedScore * 100)}%` }}
            />
          </div>
        </div>

        <div className="bg-[#070B14] border border-slate-800 rounded-lg p-4">
          <div className="text-xs text-slate-400 mb-1">Calibrated Confidence</div>
          <div className="text-2xl font-semibold text-cyan-300 font-mono tabular-nums">
            {confPct}%
          </div>
          <div className="text-xs text-slate-500 mt-1">Bounded below 100% by policy</div>
        </div>

        <div className="bg-[#070B14] border border-slate-800 rounded-lg p-4">
          <div className="text-xs text-slate-400 mb-1">Predictive Entropy</div>
          <div className="text-2xl font-semibold text-slate-200 font-mono tabular-nums">
            {calibration.shannonEntropy.toFixed(3)}
          </div>
          <div className="text-xs text-slate-500 mt-1">Raw pre-scale: {(calibration.rawScore * 100).toFixed(1)}%</div>
        </div>
      </div>

      <p className="text-sm text-slate-300 leading-relaxed">{summary}</p>

      <div className="space-y-2.5">
        <h4 className="text-xs font-semibold text-slate-300 tracking-wide">
          Contributing Forensic Signals
        </h4>
        <div className="divide-y divide-slate-800/80 border border-slate-800 rounded-lg bg-[#070B14]">
          {signals.map((sig) => (
            <div key={sig.signal} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="space-y-0.5">
                <div className="text-xs font-medium text-white">{sig.signal}</div>
                <div className="text-xs text-slate-400">{sig.interpretation}</div>
              </div>
              <div className="shrink-0 text-right font-mono tabular-nums text-xs">
                <div className="text-cyan-300">{(sig.value * 100).toFixed(1)}%</div>
                <div className="text-slate-500">wt {(sig.weight * 100).toFixed(0)}%</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="p-3.5 rounded-lg bg-amber-500/5 border border-amber-500/20 text-xs text-amber-200/90 leading-relaxed">
        <strong className="font-semibold text-amber-300">Model Limitations & Scope: </strong>
        {limitations}
      </div>
    </div>
  );
}
