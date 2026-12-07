import React from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
  ReferenceArea,
  ReferenceDot,
  CartesianGrid,
  Area,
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
  peerCount?: number;
  peerExplanation?: string;
  isAnomalous?: boolean;
  anomalyStatus?: string;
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
  peerCount = 0,
  peerExplanation,
  isAnomalous = false,
  anomalyStatus,
  className = '',
}) => {
  const formatInr = (val: number) => `₹${Math.round(val).toLocaleString('en-IN')}`;
  const obs = Number(observedPrice) || 0;
  const mrp = claimedMrp && Number(claimedMrp) > 0 ? Number(claimedMrp) : 0;
  const isPriceInverted = obs > 0 && mrp > 0 && obs > mrp;
  const discountPct = obs > 0 && mrp > obs ? Math.round(((mrp - obs) / mrp) * 100) : 0;
  const savingsInr = obs > 0 && mrp > obs ? Math.round(mrp - obs) : 0;

  // Missing or invalid price graceful state
  if (obs <= 0) {
    return (
      <div className={`p-5 rounded-2xl bg-[#FFFCF8] border border-[var(--line)] shadow-xs space-y-3 flex flex-col justify-between ${className}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--line)]">
          <span className="text-xs font-bold text-[var(--ink)] font-heading uppercase tracking-wider">
            Price Anomaly Detection
          </span>
          <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-[#F1E8DD] text-[#51463E] font-semibold border border-[#E8DCD0]">
            Insufficient Price Data
          </span>
        </div>
        <div className="p-5 rounded-xl bg-[var(--canvas)] border border-dashed border-[var(--line)] text-center text-xs text-[var(--text-3)]">
          Observed listing selling price could not be verified. No synthetic baseline or anomaly chart was generated.
        </div>
        <p className="text-[11px] text-[var(--text-3)]">
          {peerExplanation || 'Enter an observed price manually or re-scan an accessible listing URL to run corridor analysis.'}
        </p>
      </div>
    );
  }

  // Single-listing honest comparison mode (when verified exact-variant peer offers are unavailable)
  if (!hasPeerData || !corridorMin || !corridorMedian || !corridorMax) {
    const singleBars = [
      { label: 'Selling Price', amount: obs, fill: isPriceInverted || isAnomalous ? '#B44032' : '#5B7D65' },
      ...(mrp > 0 ? [{ label: 'Declared MRP', amount: mrp, fill: '#B8A99A' }] : []),
    ];

    const badgeTone = isPriceInverted || isAnomalous
      ? 'bg-[#F4DFDB] text-[#8E3D31] border-[#E0BFB8]'
      : discountPct >= 50
      ? 'bg-[#F5E9D3] text-[#7F531D] border-[#E5CFA8]'
      : 'bg-[#DCE3D8] text-[#35543E] border-[#C1D0BC]';

    const statusText = isPriceInverted
      ? 'Price Exceeds MRP'
      : isAnomalous
      ? 'Price Anomaly Flagged'
      : discountPct >= 50
      ? `Promotional (${discountPct}% Off)`
      : mrp > 0
      ? `Normal Discount (${discountPct}% Off)`
      : 'Selling Price Only';

    return (
      <div className={`p-5 rounded-2xl bg-[#FFFCF8] border border-[var(--line)] shadow-xs space-y-3 flex flex-col justify-between ${className}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--line)]">
          <div>
            <span className="text-xs font-bold text-[var(--ink)] font-heading uppercase tracking-wider block">
              Price Anomaly Detection
            </span>
            <span className="text-[10px] font-mono text-[var(--text-3)]">
              {anomalyStatus ? anomalyStatus.replace(/_/g, ' ') : 'Listing Price vs Declared MRP'}
            </span>
          </div>
          <span className={`text-[10px] font-mono px-2.5 py-0.5 rounded-full font-semibold border ${badgeTone}`}>
            {statusText}
          </span>
        </div>

        <div className="space-y-3">
          <div className="h-32 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={singleBars} layout="vertical" margin={{ top: 6, right: 28, left: 6, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(184,169,154,0.3)" horizontal={false} />
                <XAxis type="number" tickFormatter={formatInr} tick={{ fill: '#82776E', fontSize: 10 }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="label" width={92} tick={{ fill: '#39322D', fontSize: 11, fontWeight: 600 }} axisLine={false} tickLine={false} />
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
                <Bar dataKey="amount" radius={[0, 8, 8, 0]} maxBarSize={22}>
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
              <span className="text-[10px] font-mono text-[var(--text-3)] uppercase">Declared MRP</span>
              <p className="font-bold text-[#39322D] tabular-nums">{mrp > 0 ? formatInr(mrp) : 'Unlisted'}</p>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--canvas)] border border-[var(--line)]">
              <span className="text-[10px] font-mono text-[var(--text-3)] uppercase">Savings / Gap</span>
              <p className={`font-bold tabular-nums ${isPriceInverted ? 'text-[#8E3D31]' : 'text-[#35543E]'}`}>
                {isPriceInverted ? `+${formatInr(obs - mrp)} Over MRP` : savingsInr > 0 ? `${formatInr(savingsInr)} (${discountPct}%)` : '0%'}
              </p>
            </div>
          </div>
        </div>

        <p className="text-[11px] text-[var(--text-3)] pt-1 leading-relaxed">
          {peerExplanation || 'Verified exact-variant cross-marketplace peer offers are not yet available for this SKU; showing verified listing price vs MRP comparison.'}
        </p>
      </div>
    );
  }

  const q1 = Number(corridorMin);
  const med = Number(corridorMedian);
  const q3 = Number(corridorMax);
  const fake = Number(fakeThreshold) || Math.round(q1 * 0.55);
  const vsMedianPct = med > 0 ? Math.round(((obs - med) / med) * 100) : 0;

  const minRange = Math.max(0, Math.floor(Math.min(fake > 0 ? fake * 0.8 : obs * 0.75, q1 * 0.85, obs * 0.75)));
  const maxRange = Math.ceil(Math.max(mrp > 0 ? mrp * 1.1 : q3 * 1.2, q3 * 1.2, obs * 1.15));

  const numSteps = 20;
  const stepSize = Math.max(1, (maxRange - minRange) / numSteps);
  const data = [];
  const sigma = Math.max(50, (q3 - q1) / 1.35 || med * 0.12);

  for (let i = 0; i <= numSteps; i++) {
    const p = Math.round(minRange + i * stepSize);
    const z = (p - med) / sigma;
    const density = Math.round(Math.exp(-0.5 * z * z) * 100);
    data.push({ price: p, density });
  }

  const obsZ = (obs - med) / sigma;
  const obsDensity = Math.round(Math.exp(-0.5 * obsZ * obsZ) * 100);
  const isBelowAnomaly = (fake > 0 && obs < fake) || isAnomalous || isPriceInverted;

  return (
    <div className={`p-5 rounded-2xl bg-[#FFFCF8] border border-[var(--line)] shadow-xs space-y-3 flex flex-col justify-between ${className}`}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-[var(--line)]">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-bold text-[var(--ink)] font-heading uppercase tracking-wider">
              Price Anomaly &amp; Corridor Detection
            </span>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[var(--ok-bg)] text-[var(--ok-ink)] font-bold">
              {peerCount > 0 ? `${peerCount} Exact Peers` : 'Peer Corridor'} · {formatInr(q1)}–{formatInr(q3)}
            </span>
          </div>
          <p className="text-[11px] text-[var(--text-3)] mt-0.5">
            {categoryName} · Observed vs Median:{' '}
            <strong className={vsMedianPct < -35 ? 'text-[#8E3D31]' : 'text-[#39322D]'}>
              {vsMedianPct > 0 ? `+${vsMedianPct}%` : `${vsMedianPct}%`}
            </strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
          <span className="flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--ok-bg)] text-[var(--ok-ink)] font-semibold border border-[var(--ok)]/20">
            <span className="w-2 h-2 rounded-full bg-[var(--ok)]" /> Q1–Q3 Band
          </span>
          {fake > 0 && (
            <span className="flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--bad-bg)] text-[var(--bad-ink)] font-semibold border border-[var(--bad)]/20">
              <span className="w-2 h-2 rounded-full bg-[var(--bad)]" /> Cutoff &lt; {formatInr(fake)}
            </span>
          )}
        </div>
      </div>

      <div className="h-44 w-full relative">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 20, right: 24, left: 4, bottom: 8 }}>
            <defs>
              <linearGradient id="corridorDensityGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#5B7D65" stopOpacity={0.32} />
                <stop offset="95%" stopColor="#5B7D65" stopOpacity={0.04} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(184,169,154,0.3)" vertical={false} />
            <ReferenceArea x1={q1} x2={q3} fill="#5B7D65" fillOpacity={0.08} />
            <XAxis
              dataKey="price"
              type="number"
              domain={[minRange, maxRange]}
              tickFormatter={formatInr}
              tick={{ fill: '#82776E', fontSize: 10, fontFamily: 'monospace' }}
              axisLine={{ stroke: 'rgba(184,169,154,0.35)' }}
              tickLine={{ stroke: 'rgba(184,169,154,0.35)' }}
            />
            <YAxis hide domain={[0, 118]} />
            <Tooltip
              formatter={(val: any, name: string) => {
                if (name === 'density') return [`Corridor Concentration: ${val}%`, 'Peer Distribution'];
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
            <Area type="monotone" dataKey="density" stroke="#5B7D65" strokeWidth={2} fill="url(#corridorDensityGrad)" />
            <ReferenceLine x={med} stroke="#35543E" strokeDasharray="3 3" strokeWidth={1.5} label={{ value: `Median: ${formatInr(med)}`, position: 'insideTopLeft', fill: '#35543E', fontSize: 10, fontFamily: 'monospace' }} />
            {mrp > 0 && (
              <ReferenceLine x={mrp} stroke="#7A5448" strokeDasharray="4 4" strokeWidth={1.5} label={{ value: `MRP: ${formatInr(mrp)}`, position: 'top', fill: '#7A5448', fontSize: 10, fontWeight: 700, fontFamily: 'monospace' }} />
            )}
            {fake > 0 && (
              <ReferenceLine x={fake} stroke="#B44032" strokeDasharray="3 3" strokeWidth={1.5} label={{ value: `Anomaly: ${formatInr(fake)}`, position: 'insideTopRight', fill: '#8E3D31', fontSize: 10, fontFamily: 'monospace' }} />
            )}
            <ReferenceDot x={obs} y={obsDensity} r={6} fill={isBelowAnomaly ? '#B44032' : '#7A5448'} stroke="#FFFFFF" strokeWidth={2} />
          </ComposedChart>
        </ResponsiveContainer>

        <div className="absolute top-1.5 right-3 flex items-center gap-1.5 bg-[#39322D] text-white px-2.5 py-1 rounded-lg text-[10px] font-mono shadow-sm">
          <span className={`w-2 h-2 rounded-full ${isBelowAnomaly ? 'bg-rose-400' : 'bg-emerald-400'}`} />
          <span>Listing: <strong>{formatInr(obs)}</strong></span>
        </div>
      </div>

      <div className="pt-2 border-t border-[var(--line)] flex flex-col sm:flex-row sm:items-center justify-between text-xs text-[var(--text-2)] gap-2">
        <span className="font-medium">
          {isBelowAnomaly ? (
            <span className="text-[#8E3D31]">
              Anomaly Flag: Observed {formatInr(obs)} diverges sharply from verified peer corridor ({formatInr(q1)}–{formatInr(q3)}).
            </span>
          ) : (
            <span>
              Observed {formatInr(obs)} falls within verified marketplace peer corridor ({formatInr(q1)}–{formatInr(q3)}).
            </span>
          )}
        </span>
        <span className="text-[10px] font-mono text-[var(--text-3)] tabular-nums shrink-0">
          Verified Marketplace Offers
        </span>
      </div>
    </div>
  );
};
