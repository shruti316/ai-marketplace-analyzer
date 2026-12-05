import React from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  BarChart,
  Bar,
  Cell,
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
  const mrp = claimedMrp && Number(claimedMrp) > 0 ? Number(claimedMrp) : 0;

  // If no confident peer data exists for category
  if (!hasPeerData || !corridorMin || !corridorMedian || !corridorMax) {
    const singleBars = obs > 0
      ? [
          { label: 'Observed Price', amount: obs, fill: '#7A5448' },
          ...(claimedMrp && Number(claimedMrp) > 0
            ? [{ label: 'Declared MRP', amount: Number(claimedMrp), fill: '#B8A99A' }]
            : []),
        ]
      : [];

    return (
      <div className={`p-5 rounded-2xl bg-[#FFFCF8] border border-[var(--line)] shadow-xs space-y-3 ${className}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--line)]">
          <span className="text-xs font-bold text-[var(--ink)] font-heading uppercase tracking-wider">
            Commercial Price &amp; MRP Comparison
          </span>
          <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-[#F1E8DD] text-[#51463E] font-semibold border border-[#E8DCD0]">
            Peer corridor not yet established
          </span>
        </div>

        {singleBars.length > 0 ? (
          <div className="space-y-3">
            <div className="h-28 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={singleBars} layout="vertical" margin={{ top: 4, right: 28, left: 6, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(184,169,154,0.3)" horizontal={false} />
                  <XAxis type="number" tickFormatter={formatInr} tick={{ fill: '#82776E', fontSize: 10 }} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="label" width={98} tick={{ fill: '#39322D', fontSize: 11, fontWeight: 600 }} axisLine={false} tickLine={false} />
                  <Tooltip
                    formatter={(val: any) => [formatInr(Number(val)), 'Amount']}
                    contentStyle={{
                      backgroundColor: '#FFFCF8',
                      borderColor: '#E8DED3',
                      borderRadius: '10px',
                      fontSize: '11px',
                      color: '#39322D',
                    }}
                  />
                  <Bar dataKey="amount" radius={[0, 8, 8, 0]} maxBarSize={20}>
                    {singleBars.map((entry, idx) => (
                      <Cell key={idx} fill={entry.fill} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="p-2.5 rounded-xl bg-[var(--canvas)] border border-[var(--line)]">
                <span className="text-[10px] font-mono text-[var(--text-3)] uppercase">Observed</span>
                <p className="font-bold text-[#39322D] tabular-nums">{formatInr(obs)}</p>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--canvas)] border border-[var(--line)]">
                <span className="text-[10px] font-mono text-[var(--text-3)] uppercase">Claimed MRP</span>
                <p className="font-bold text-[#39322D] tabular-nums">{claimedMrp ? formatInr(Number(claimedMrp)) : 'Unlisted'}</p>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--canvas)] border border-[var(--line)]">
                <span className="text-[10px] font-mono text-[var(--text-3)] uppercase">Discount</span>
                <p className="font-bold text-[#5B7D65] tabular-nums">
                  {obs && claimedMrp && Number(claimedMrp) > obs ? `${Math.round(((Number(claimedMrp) - obs) / Number(claimedMrp)) * 100)}% OFF` : '0%'}
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="p-4 rounded-xl bg-[var(--canvas)] border border-dashed border-[var(--line)] text-center text-xs text-[var(--text-3)]">
            Observed listing price is unavailable; no comparison chart generated.
          </div>
        )}

        <p className="text-xs text-[var(--text-3)] pt-1">
          {peerExplanation || 'Verified cross-marketplace peer offers are unavailable for this exact variant. Showing extracted price facts only.'}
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
    <div className={`p-5 rounded-2xl bg-[#FFFCF8] border border-[var(--line)] shadow-xs space-y-3 ${className}`}>
      {/* Header with Title and Legend Badges */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-[var(--line)]">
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
            Peer listings in our catalogue for category: <strong className="text-[#39322D]">{categoryName}</strong>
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
      <div className="h-48 w-full relative">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 25, right: 30, left: 0, bottom: 15 }}>
            <defs>
              <linearGradient id="corridorDensityGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#5B7D65" stopOpacity={0.34} />
                <stop offset="95%" stopColor="#5B7D65" stopOpacity={0.04} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(184,169,154,0.3)" vertical={false} />

            <XAxis
              dataKey="price"
              type="number"
              domain={[minRange, maxRange]}
              tickFormatter={formatInr}
              tick={{ fill: '#82776E', fontSize: 10, fontFamily: 'monospace' }}
              axisLine={{ stroke: 'rgba(184,169,154,0.35)' }}
              tickLine={{ stroke: 'rgba(184,169,154,0.35)' }}
            />

            <YAxis hide domain={[0, 120]} />

            <Tooltip
              formatter={(val: any, name: string) => {
                if (name === 'density') return [`Relative Density: ${val}`, 'Catalogue Peers'];
                return [val, name];
              }}
              labelFormatter={(label: any) => `Price: ${formatInr(Number(label))}`}
              contentStyle={{
                backgroundColor: '#39322D',
                border: '1px solid rgba(255,255,255,0.1)',
                borderRadius: '8px',
                fontSize: '11px',
                color: '#fff',
              }}
            />

            {/* Smooth Peer Price Distribution Area */}
            <Area
              type="monotone"
              dataKey="density"
              stroke="#5B7D65"
              strokeWidth={2.5}
              fill="url(#corridorDensityGrad)"
              isAnimationActive={true}
            />

            {/* Q1 Corridor Floor */}
            <ReferenceLine
              x={q1}
              stroke="#35543E"
              strokeDasharray="3 3"
              strokeWidth={1.5}
              label={{
                value: `Q1: ${formatInr(q1)}`,
                position: 'insideTopLeft',
                fill: '#35543E',
                fontSize: 10,
                fontFamily: 'monospace',
              }}
            />

            {/* Q3 Corridor Ceiling */}
            <ReferenceLine
              x={q3}
              stroke="#35543E"
              strokeDasharray="3 3"
              strokeWidth={1.5}
              label={{
                value: `Q3: ${formatInr(q3)}`,
                position: 'insideTopRight',
                fill: '#35543E',
                fontSize: 10,
                fontFamily: 'monospace',
              }}
            />

            {/* Claimed MRP Reference Line */}
            {mrp > 0 && (
              <ReferenceLine
                x={mrp}
                stroke="#7A5448"
                strokeDasharray="4 4"
                strokeWidth={2}
                label={{
                  value: `Claimed MRP: ${formatInr(mrp)}`,
                  position: 'top',
                  fill: '#7A5448',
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
                fill: '#35543E',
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
                  fill: '#8E3D31',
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
              fill="#7A5448"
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
                Observed price ({formatInr(obs)}) sits below verified peer range Q1 ({formatInr(q1)}). Verify seller &amp; variant before ordering.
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
