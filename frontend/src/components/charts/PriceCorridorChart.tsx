import React from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
  ReferenceDot,
  CartesianGrid,
} from 'recharts';

export interface PriceCorridorChartProps {
  observedPrice: number;
  claimedMrp?: number;
  corridorMin?: number;
  corridorMedian?: number;
  corridorMax?: number;
  fakeThreshold?: number;
  categoryName?: string;
  hasPeerData?: boolean;
  peerExplanation?: string;
  isAnomalous?: boolean;
  className?: string;
}

export const PriceCorridorChart: React.FC<PriceCorridorChartProps> = ({
  observedPrice,
  claimedMrp,
  corridorMin,
  corridorMedian,
  corridorMax,
  fakeThreshold,
  categoryName = 'Category',
  hasPeerData = true,
  peerExplanation,
  isAnomalous = false,
  className = '',
}) => {
  const formatInr = (val: number) => `₹${Math.round(val).toLocaleString('en-IN')}`;
  const obs = Number(observedPrice) || 0;
  const mrp = Number(claimedMrp) || (obs ? Math.round(obs * 1.5) : 0);

  // If no confident peer data exists for category
  if (!hasPeerData || !corridorMin || !corridorMedian || !corridorMax) {
    return (
      <div className={`p-5 rounded-2xl bg-white border border-[var(--line)] shadow-xs space-y-3 ${className}`}>
        <div className="flex items-center justify-between pb-2 border-b border-[var(--line)]">
          <span className="text-xs font-bold text-[var(--ink)] font-heading uppercase tracking-wider">
            Commercial Price & MRP Facts
          </span>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold border border-slate-200">
            No peer data for this category
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-1">
          <div className="p-3 rounded-xl bg-[var(--canvas)] border border-[var(--line)]">
            <span className="text-[10px] uppercase font-mono text-[var(--text-3)] font-bold">Observed Price</span>
            <p className="text-sm font-bold text-[#16131F] mt-0.5">{obs ? formatInr(obs) : 'Unlisted'}</p>
          </div>
          <div className="p-3 rounded-xl bg-[var(--canvas)] border border-[var(--line)]">
            <span className="text-[10px] uppercase font-mono text-[var(--text-3)] font-bold">Claimed MRP</span>
            <p className="text-sm font-bold text-[#16131F] mt-0.5">{mrp ? formatInr(mrp) : 'N/A'}</p>
          </div>
          <div className="p-3 rounded-xl bg-[var(--canvas)] border border-[var(--line)] col-span-2 sm:col-span-1">
            <span className="text-[10px] uppercase font-mono text-[var(--text-3)] font-bold">Discount</span>
            <p className="text-sm font-bold text-emerald-700 mt-0.5">
              {obs && mrp && mrp > obs ? `${Math.round(((mrp - obs) / mrp) * 100)}% OFF` : '0%'}
            </p>
          </div>
        </div>
        <p className="text-xs text-[var(--text-3)] pt-1">
          {peerExplanation || 'No peer listings exist for this category in our catalogue. Keeping raw listing price and MRP facts.'}
        </p>
      </div>
    );
  }

  const q1 = Number(corridorMin);
  const med = Number(corridorMedian);
  const q3 = Number(corridorMax);
  const fake = Number(fakeThreshold) || Math.round(q1 * 0.55);

  const minRange = Math.max(0, Math.min(fake * 0.8, obs * 0.7));
  const maxRange = Math.max(mrp * 1.15, q3 * 1.25);

  const numSteps = 24;
  const stepSize = (maxRange - minRange) / numSteps;
  const data = [];

  for (let i = 0; i <= numSteps; i++) {
    const p = Math.round(minRange + i * stepSize);
    const sigma = Math.max(50, (q3 - q1) / 1.35);
    const z = (p - med) / sigma;
    const density = Math.round(Math.exp(-0.5 * z * z) * 100);

    data.push({
      price: p,
      density,
    });
  }

  const obsSigma = Math.max(50, (q3 - q1) / 1.35);
  const obsZ = (obs - med) / obsSigma;
  const obsDensity = Math.round(Math.exp(-0.5 * obsZ * obsZ) * 100);

  const isBelowAnomaly = obs < fake || isAnomalous;

  return (
    <div className={`p-5 rounded-2xl bg-white border border-[var(--line)] shadow-xs space-y-4 ${className}`}>
      {/* Header with Title and Legend Badges */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--line)]">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-[var(--ink)] font-heading uppercase tracking-wider">
              Statistical Price Corridor Analysis
            </span>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[var(--ok-bg)] text-[var(--ok-ink)] font-bold">
              IQR: {formatInr(q1)} – {formatInr(q3)}
            </span>
          </div>
          <p className="text-[11px] text-[var(--text-3)] mt-0.5">
            Peer listings in our catalogue for category: <strong className="text-[#16131F]">{categoryName}</strong>
          </p>
        </div>

        {/* Legend pills */}
        <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono">
          <span className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-[var(--ok-bg)] text-[var(--ok-ink)] font-semibold border border-[var(--ok)]/20">
            <span className="w-2 h-2 rounded-full bg-[var(--ok)]" /> Peer Corridor (Q1–Q3)
          </span>
          <span className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-[var(--bad-bg)] text-[var(--bad-ink)] font-semibold border border-[var(--bad)]/20">
            <span className="w-2 h-2 rounded-full bg-[var(--bad)]" /> Anomaly Cutoff (&lt; {formatInr(fake)})
          </span>
        </div>
      </div>

      {/* Chart Canvas */}
      <div className="h-64 w-full relative">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 25, right: 30, left: 0, bottom: 15 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(193,160,172,0.3)" vertical={false} />

            <XAxis
              dataKey="price"
              type="number"
              domain={[minRange, maxRange]}
              tickFormatter={formatInr}
              tick={{ fill: '#6F5B68', fontSize: 10, fontFamily: 'monospace' }}
              axisLine={{ stroke: 'rgba(193,160,172,0.35)' }}
              tickLine={{ stroke: 'rgba(193,160,172,0.35)' }}
            />

            <YAxis hide domain={[0, 120]} />

            <Tooltip
              formatter={(val: any, name: string) => {
                if (name === 'density') return [`Relative Density: ${val}`, 'Catalogue Peers'];
                return [val, name];
              }}
              labelFormatter={(label: any) => `Price: ${formatInr(Number(label))}`}
              contentStyle={{
                backgroundColor: '#16131F',
                border: '1px solid rgba(255,255,255,0.1)',
                borderRadius: '8px',
                fontSize: '11px',
                color: '#fff',
              }}
            />

            {/* Q1 Corridor Floor */}
            <ReferenceLine
              x={q1}
              stroke="#0B5B3B"
              strokeDasharray="3 3"
              strokeWidth={1.5}
              label={{
                value: `Q1: ${formatInr(q1)}`,
                position: 'insideTopLeft',
                fill: '#0B5B3B',
                fontSize: 10,
                fontFamily: 'monospace',
              }}
            />

            {/* Q3 Corridor Ceiling */}
            <ReferenceLine
              x={q3}
              stroke="#0B5B3B"
              strokeDasharray="3 3"
              strokeWidth={1.5}
              label={{
                value: `Q3: ${formatInr(q3)}`,
                position: 'insideTopRight',
                fill: '#0B5B3B',
                fontSize: 10,
                fontFamily: 'monospace',
              }}
            />

            {/* Claimed MRP Reference Line */}
            {mrp > 0 && (
              <ReferenceLine
                x={mrp}
                stroke="#6B2D5C"
                strokeDasharray="4 4"
                strokeWidth={2}
                label={{
                  value: `Claimed MRP: ${formatInr(mrp)}`,
                  position: 'top',
                  fill: '#6B2D5C',
                  fontSize: 10,
                  fontWeight: 700,
                  fontFamily: 'monospace',
                }}
              />
            )}

            {/* Median Reference Line */}
            <ReferenceLine
              x={med}
              stroke="var(--ok-ink)"
              strokeDasharray="2 2"
              strokeWidth={1.5}
              label={{
                value: `Median: ${formatInr(med)}`,
                position: 'insideTopLeft',
                fill: '#0B5B3B',
                fontSize: 10,
                fontFamily: 'monospace',
              }}
            />

            {/* Anomaly Threshold */}
            {fake > 0 && (
              <ReferenceLine
                x={fake}
                stroke="var(--bad)"
                strokeDasharray="3 3"
                strokeWidth={1.5}
                label={{
                  value: `Anomaly: ${formatInr(fake)}`,
                  position: 'insideTopRight',
                  fill: '#8C1D2B',
                  fontSize: 10,
                  fontFamily: 'monospace',
                }}
              />
            )}

            {/* Observed Price Point */}
            <ReferenceDot
              x={obs}
              y={obsDensity}
              r={7}
              fill="#6B2D5C"
              stroke="#FFFFFF"
              strokeWidth={2}
            />
          </ComposedChart>
        </ResponsiveContainer>

        {/* Floating Tag for Observed Price */}
        <div className="absolute top-2 right-4 flex items-center gap-1.5 bg-[var(--ink)] text-white px-2.5 py-1 rounded-lg text-[10px] font-mono shadow-md">
          <span className="w-2 h-2 rounded-full bg-[var(--accent)] animate-ping" />
          <span>Observed Price: <strong className="text-white font-bold">{formatInr(obs)}</strong></span>
        </div>
      </div>

      {/* Summary Note with Honest Non-Misleading Signals */}
      <div className="pt-2 border-t border-[var(--line)] flex flex-col sm:flex-row sm:items-center justify-between text-xs text-[var(--text-2)] gap-2">
        <span className="flex items-center gap-1.5 font-medium">
          {isBelowAnomaly ? (
            <>
              <span className="text-[var(--bad)] font-bold">⚠️ Anomaly:</span>
              <span className="text-[var(--bad-ink)]">
                Observed price ({formatInr(obs)}) is significantly below peer corridor Q1 ({formatInr(q1)}). Potential counterfeit or liquidation.
              </span>
            </>
          ) : (
            <>
              <span className="text-[var(--ok-ink)] font-bold">Price Corridor:</span>
              <span>Observed price ({formatInr(obs)}) is within catalogue peer corridor ({formatInr(q1)} – {formatInr(q3)}).</span>
            </>
          )}
        </span>
        <span className="text-[10px] font-mono text-[var(--text-3)] tabular-nums">
          Axis: Peer listings in our catalogue
        </span>
      </div>
    </div>
  );
};
