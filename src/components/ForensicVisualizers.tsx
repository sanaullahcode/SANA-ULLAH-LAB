import { useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { FrameTimelinePoint, SuspiciousRegion } from '../types/forensics';

export function ImageHeatmapOverlay({
  previewUrl,
  heatmapGrid,
  suspiciousRegions,
}: {
  previewUrl: string | null;
  heatmapGrid: number[][];
  suspiciousRegions: SuspiciousRegion[];
}) {
  const [showOverlay, setShowOverlay] = useState(true);
  const [opacity, setOpacity] = useState(0.58);

  return (
    <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-white">
            ELA & Spatial Residual Localization Map
          </h3>
          <p className="text-xs text-slate-400">
            16×16 block residual saliency overlay highlighting localized compression & edge anomalies
          </p>
        </div>

        <div className="flex items-center gap-4">
          <label className="flex items-center gap-2 text-xs text-slate-300">
            <span>Overlay</span>
            <input
              type="range"
              min={0.1}
              max={0.9}
              step={0.05}
              value={opacity}
              onChange={(e) => setOpacity(Number(e.target.value))}
              className="w-20 accent-cyan-500"
            />
          </label>
          <button
            type="button"
            onClick={() => setShowOverlay((v) => !v)}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {showOverlay ? 'Hide Heatmap' : 'Show Heatmap'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
        <div className="lg:col-span-2 relative rounded-lg overflow-hidden border border-slate-800 bg-[#070B14] min-h-[260px] flex items-center justify-center">
          {previewUrl ? (
            <img
              src={previewUrl}
              alt="Forensic evidence preview"
              referrerPolicy="no-referrer"
              className="w-full max-h-[380px] object-contain block"
            />
          ) : (
            <div className="p-8 text-center text-xs text-slate-500">
              Spatial heatmap rendered below (re-upload image in current session for pixel backdrop preview)
            </div>
          )}

          {showOverlay && (
            <div
              className="absolute inset-0 grid grid-cols-[repeat(16,minmax(0,1fr))] grid-rows-[repeat(16,minmax(0,1fr))] pointer-events-none"
              style={{ opacity }}
            >
              {heatmapGrid.flatMap((row, gy) =>
                row.map((val, gx) => {
                  const hue = Math.round((1 - val) * 210);
                  return (
                    <div
                      key={`${gy}-${gx}`}
                      style={{
                        backgroundColor: `hsla(${hue}, 90%, 50%, ${Math.max(0.08, val * 0.85)})`,
                      }}
                    />
                  );
                })
              )}
            </div>
          )}

          {showOverlay &&
            suspiciousRegions.map((reg, i) => (
              <div
                key={i}
                title={`${reg.reason} (${(reg.intensity * 100).toFixed(0)}%)`}
                className="absolute border border-rose-400/90 pointer-events-none"
                style={{
                  left: `${reg.xPct}%`,
                  top: `${reg.yPct}%`,
                  width: `${reg.wPct}%`,
                  height: `${reg.hPct}%`,
                }}
              />
            ))}
        </div>

        <div className="space-y-3">
          <h4 className="text-xs font-semibold text-slate-300">
            Localized Anomalous Patches ({suspiciousRegions.length})
          </h4>
          {suspiciousRegions.length === 0 ? (
            <p className="text-xs text-slate-400">
              No localized spatial patches exceeded the dispersion threshold.
            </p>
          ) : (
            <div className="space-y-2">
              {suspiciousRegions.map((reg, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-lg bg-[#070B14] border border-slate-800 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between font-mono tabular-nums">
                    <span className="text-rose-300">
                      Region #{idx + 1} ({reg.xPct}%, {reg.yPct}%)
                    </span>
                    <span className="text-cyan-300">{(reg.intensity * 100).toFixed(0)}%</span>
                  </div>
                  <p className="text-slate-400">{reg.reason}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function VideoTimelineChart({ timeline }: { timeline: FrameTimelinePoint[] }) {
  return (
    <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-6 space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-white">
          Sampled Frame Risk & Temporal Consistency Timeline
        </h3>
        <p className="text-xs text-slate-400">
          Per-keyframe spatial anomaly score vs. inter-frame temporal delta across sampled timestamps
        </p>
      </div>

      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={timeline} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
            <XAxis
              dataKey="timestampSec"
              tick={{ fill: '#94A3B8', fontSize: 11 }}
              tickFormatter={(v) => `${v}s`}
            />
            <YAxis domain={[0, 1]} tick={{ fill: '#94A3B8', fontSize: 11 }} />
            <Tooltip
              contentStyle={{
                backgroundColor: '#070B14',
                borderColor: '#334155',
                fontSize: '12px',
                color: '#F1F5F9',
              }}
            />
            <Area
              type="monotone"
              dataKey="frameScore"
              name="Frame Anomaly Score"
              stroke="#06B6D4"
              fill="#06B6D4"
              fillOpacity={0.2}
            />
            <Area
              type="monotone"
              dataKey="temporalDelta"
              name="Temporal Delta"
              stroke="#F59E0B"
              fill="#F59E0B"
              fillOpacity={0.14}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export function MelSpectrogramViewer({
  melSpectrogram,
  frequencyProfile,
}: {
  melSpectrogram: number[][];
  frequencyProfile: { bandHz: string; energy: number }[];
}) {
  // Transpose time x bands -> bands (top high freq to bottom low freq) x time
  const numSlices = melSpectrogram.length;
  const numBands = melSpectrogram[0]?.length ?? 24;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-6 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-white">24-Band Log-Mel Spectrogram</h3>
          <p className="text-xs text-slate-400">
            Time frames (left to right) vs. logarithmic Mel frequency bands (low to high bottom-up)
          </p>
        </div>

        <div className="rounded-lg overflow-hidden border border-slate-800 bg-[#070B14] p-2">
          <div className="flex flex-col gap-0.5">
            {Array.from({ length: numBands }).map((_, revBandIdx) => {
              const bandIdx = numBands - 1 - revBandIdx;
              return (
                <div key={bandIdx} className="flex gap-0.5 h-2.5">
                  {Array.from({ length: numSlices }).map((__, timeIdx) => {
                    const val = melSpectrogram[timeIdx]?.[bandIdx] ?? 0;
                    const lightness = Math.round(12 + val * 56);
                    const hue = Math.round(215 - val * 165);
                    return (
                      <div
                        key={timeIdx}
                        className="flex-1 rounded-[1px]"
                        style={{ backgroundColor: `hsl(${hue}, 88%, ${lightness}%)` }}
                        title={`Slice ${timeIdx + 1}, Band ${bandIdx + 1}: ${(val * 100).toFixed(0)}%`}
                      />
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="bg-[#0D1322] border border-slate-800 rounded-xl p-6 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-white">Frequency-Domain Energy Profile</h3>
          <p className="text-xs text-slate-400">
            Mean spectral energy distribution across frequency bands (detects vocoder cutoffs)
          </p>
        </div>

        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={frequencyProfile} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
              <XAxis dataKey="bandHz" tick={{ fill: '#94A3B8', fontSize: 10 }} />
              <YAxis domain={[0, 1]} tick={{ fill: '#94A3B8', fontSize: 11 }} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#070B14',
                  borderColor: '#334155',
                  fontSize: '12px',
                  color: '#F1F5F9',
                }}
              />
              <Bar dataKey="energy" name="Normalized Energy" fill="#06B6D4" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
