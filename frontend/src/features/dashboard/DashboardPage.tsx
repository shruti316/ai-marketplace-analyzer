import React, { useState, useMemo, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useQuery } from '@tanstack/react-query';
import {
  ScanSearch,
  ShieldCheck,
  ShieldAlert,
  ArrowRight,
  TrendingUp,
  Calendar as CalendarIcon,
  Sparkles,
  Layers,
  Cpu,
  ExternalLink,
  RotateCcw,
  Award,
} from 'lucide-react';
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { useAuth } from '../../hooks/useAuth';
import { investigateService } from '../../services/investigateService';
import { healthService } from '../../services/healthService';
import { cn } from '../../lib/utils';
import { VerdictBadge } from '../../components/ui/VerdictBadge';
import { Tip } from '../../components/ui/Tip';

interface DashboardInvestigation {
  id: string;
  title: string;
  brand: string;
  marketplace: string;
  category: string;
  date: string;
  dayOfMonth: number;
  price: number;
  mrp: number;
  trustScore: number;
  isInsufficientEvidence: boolean;
  verdict: 'Authentic' | 'Caution' | 'Flagged';
  verdictLabel: string;
  imageUrl?: string | null;
}

const CHART_COLORS = ['#5B7D65', '#7A5448', '#B88641', '#8C7B6E', '#8C7B6E'];

export const DashboardPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  // Real investigations from MySQL backend
  const { data: investigationsData, isLoading: isLoadingScans } = useQuery({
    queryKey: ['dashboard-investigations', user?.id],
    queryFn: () => investigateService.getInvestigations({ page: 1, limit: 100 }),
  });

  // Real health & AI service readiness from /api/v1/health
  const { data: healthData } = useQuery({
    queryKey: ['system-health'],
    queryFn: () => healthService.getHealth(),
    refetchInterval: 30000,
    retry: 1,
  });

  const investigations: DashboardInvestigation[] = useMemo(() => {
    if (!investigationsData?.items) return [];

    return investigationsData.items.map((item) => {
      const snap = (item.assessment_snapshot || {}) as Record<string, any>;
      const summary = (snap.summary || {}) as Record<string, any>;
      const overview = (snap.section_1_overview || {}) as Record<string, any>;

      const price = Number(overview.observed_price_inr ?? summary.observed_price_inr ?? 0);
      const mrp = Number(overview.claimed_mrp_inr ?? summary.mrp_inr ?? 0);
      const trustScore =
        typeof summary.overall_trust_score === 'number'
          ? summary.overall_trust_score
          : Math.round((1 - (item.overall_risk_score || 0)) * 100);

      const d = new Date(item.created_at);
      const dayOfMonth = d.getDate();
      const today = new Date();
      const yesterday = new Date(today);
      yesterday.setDate(yesterday.getDate() - 1);
      const dateStr =
        d.toDateString() === today.toDateString()
          ? 'Today'
          : d.toDateString() === yesterday.toDateString()
          ? 'Yesterday'
          : d.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });

      const tier = (item.overall_risk_tier || summary.overall_risk_tier || 'LOW').toUpperCase();
      let verdict: 'Authentic' | 'Caution' | 'Flagged' = 'Authentic';
      let verdictLabel = 'Looks safe to buy';
      if (tier.includes('LOW')) {
        verdict = 'Authentic';
        verdictLabel = 'Looks safe to buy';
      } else if (tier.includes('MODERATE')) {
        verdict = 'Caution';
        verdictLabel = 'Double-check before buying';
      } else {
        verdict = 'Flagged';
        verdictLabel = 'High risk / verify closely';
      }

      return {
        id: item.id,
        title: item.title || summary.title || overview.title || 'Product Investigation',
        brand: summary.brand || overview.brand || 'Unverified Brand',
        marketplace: item.marketplace || summary.marketplace || overview.marketplace || 'Marketplace',
        category: summary.category || overview.category || 'General',
        date: dateStr,
        dayOfMonth,
        price,
        mrp,
        trustScore,
        isInsufficientEvidence: Boolean(
          tier.includes('SPARSE') ||
          tier.includes('INSUFFICIENT') ||
          snap.five_dimension_trust?.recommendation === 'INSUFFICIENT_EVIDENCE' ||
          overview.price_verification_status === 'BLOCKED'
        ),
        verdict,
        verdictLabel,
        imageUrl: overview.image_url || summary.image_url || null,
      };
    });
  }, [investigationsData]);

  // Core KPIs strictly derived from live DB records
  const totalCount = investigations.length;
  const uniqueProductsCount = useMemo(() => {
    const uniq = new Set(investigations.map((i) => `${i.brand}:${i.title}`.toLowerCase()));
    return uniq.size;
  }, [investigations]);
  const safeCount = investigations.filter((i) => i.verdict === 'Authentic').length;
  const cautionCount = investigations.filter((i) => i.verdict === 'Caution').length;
  const flaggedCount = investigations.filter((i) => i.verdict === 'Flagged').length;
  const insufficientEvidenceCount = investigations.filter((i) => i.isInsufficientEvidence).length;
  const avgTrustScore = useMemo(() => {
    if (totalCount === 0) return null;
    const sum = investigations.reduce((acc, i) => acc + i.trustScore, 0);
    return Math.round(sum / totalCount);
  }, [investigations, totalCount]);

  // Greeting
  const greetingTime = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  }, []);
  const firstName = user?.fullName?.split(' ')[0] || user?.email?.split('@')[0] || 'Researcher';

  // Interactive Filters
  const [filterVerdict, setFilterVerdict] = useState<'All' | 'Verified' | 'Double-Check' | 'Flagged'>('All');
  const [sortBy, setSortBy] = useState<'newest' | 'highest' | 'lowest'>('newest');
  const [selectedDayFilter, setSelectedDayFilter] = useState<number | null>(null);
  const [isExpandedAll, setIsExpandedAll] = useState<boolean>(false);
  const [hoveredPieIndex, setHoveredPieIndex] = useState<number | null>(null);

  // Calendar math
  const now = useMemo(() => new Date(), []);
  const currentYear = now.getFullYear();
  const currentMonthIdx = now.getMonth();
  const currentMonthName = now.toLocaleString('default', { month: 'long' });
  const todayDate = now.getDate();
  const daysInCurrentMonth = new Date(currentYear, currentMonthIdx + 1, 0).getDate();
  const paddingEmptyDays = (new Date(currentYear, currentMonthIdx, 1).getDay() + 6) % 7;

  const { scanVolumeMap, anomalyDays } = useMemo(() => {
    const volumeMap: Record<number, number> = {};
    const anomDays: number[] = [];
    (investigationsData?.items || []).forEach((item) => {
      const d = new Date(item.created_at);
      if (d.getMonth() === currentMonthIdx && d.getFullYear() === currentYear) {
        const day = d.getDate();
        volumeMap[day] = (volumeMap[day] || 0) + 1;
        const tier = (item.overall_risk_tier || '').toUpperCase();
        if ((tier.includes('HIGH') || tier.includes('CRITICAL')) && !anomDays.includes(day)) {
          anomDays.push(day);
        }
      }
    });
    return { scanVolumeMap: volumeMap, anomalyDays: anomDays };
  }, [investigationsData, currentMonthIdx, currentYear]);

  // 1. Investigation Activity over trailing 7 real days
  const activitySeries = useMemo(() => {
    const buckets: Array<{ label: string; iso: string; verified: number; caution: number; flagged: number }> = [];
    for (let i = 6; i >= 0; i--) {
      const dt = new Date();
      dt.setDate(dt.getDate() - i);
      buckets.push({
        label: dt.toLocaleDateString('en-IN', { weekday: 'short' }),
        iso: dt.toISOString().slice(0, 10),
        verified: 0,
        caution: 0,
        flagged: 0,
      });
    }
    const mapByIso = new Map(buckets.map((b) => [b.iso, b]));
    (investigationsData?.items || []).forEach((item) => {
      const iso = new Date(item.created_at).toISOString().slice(0, 10);
      const bucket = mapByIso.get(iso);
      if (bucket) {
        const tier = (item.overall_risk_tier || '').toUpperCase();
        if (tier.includes('LOW')) bucket.verified += 1;
        else if (tier.includes('MODERATE')) bucket.caution += 1;
        else bucket.flagged += 1;
      }
    });
    return buckets;
  }, [investigationsData]);

  // 2. Trust Score Distribution across 4 honest bands
  const scoreBands = useMemo(() => {
    const bands = [
      { band: '80–100', label: 'Trusted', count: 0, fill: '#5B7D65' },
      { band: '65–79', label: 'Moderate', count: 0, fill: '#7A5448' },
      { band: '50–64', label: 'Sparse/Unclear', count: 0, fill: '#8C7B6E' },
      { band: '0–49', label: 'High Risk', count: 0, fill: '#B65D4F' },
    ];
    investigations.forEach((inv) => {
      if (inv.trustScore >= 80) bands[0].count += 1;
      else if (inv.trustScore >= 65) bands[1].count += 1;
      else if (inv.trustScore >= 50) bands[2].count += 1;
      else bands[3].count += 1;
    });
    return bands;
  }, [investigations]);

  // 3. Marketplace Distribution from real DB investigations
  const marketplaceBreakdown = useMemo(() => {
    const counts: Record<string, number> = {};
    investigations.forEach((i) => {
      const name = i.marketplace.replace(/\s*\(.*?\)\s*/g, '').trim() || 'Other';
      counts[name] = (counts[name] || 0) + 1;
    });
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, count], idx) => ({
        name,
        count,
        pct: totalCount > 0 ? Math.round((count / totalCount) * 100) : 0,
        color: CHART_COLORS[idx % CHART_COLORS.length],
      }));
  }, [investigations, totalCount]);

  // 4. Category Distribution from real DB investigations
  const categoryBreakdown = useMemo(() => {
    const counts: Record<string, number> = {};
    investigations.forEach((i) => {
      const cat = i.category.split('/')[0].trim() || 'General';
      counts[cat] = (counts[cat] || 0) + 1;
    });
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, count]) => ({
        name,
        count,
        pct: totalCount > 0 ? Math.round((count / totalCount) * 100) : 0,
      }));
  }, [investigations, totalCount]);

  // Verdict pie
  const verdictPieData = useMemo(() => {
    if (totalCount === 0) return [];
    return [
      { name: 'Verified Safe', value: safeCount, percentage: Math.round((safeCount / totalCount) * 100), color: '#5B7D65' },
      { name: 'Needs Caution', value: cautionCount, percentage: Math.round((cautionCount / totalCount) * 100), color: '#B88641' },
      { name: 'High Risk / Sparse', value: flaggedCount, percentage: Math.round((flaggedCount / totalCount) * 100), color: '#B65D4F' },
    ];
  }, [totalCount, safeCount, cautionCount, flaggedCount]);

  // Filter & Sort scans
  const filteredInvestigations = useMemo(() => {
    let list = [...investigations];
    if (filterVerdict === 'Verified') list = list.filter((i) => i.verdict === 'Authentic');
    else if (filterVerdict === 'Double-Check') list = list.filter((i) => i.verdict === 'Caution');
    else if (filterVerdict === 'Flagged') list = list.filter((i) => i.verdict === 'Flagged');

    if (selectedDayFilter !== null) list = list.filter((i) => i.dayOfMonth === selectedDayFilter);
    if (sortBy === 'highest') list.sort((a, b) => b.trustScore - a.trustScore);
    else if (sortBy === 'lowest') list.sort((a, b) => a.trustScore - b.trustScore);
    return list;
  }, [investigations, filterVerdict, sortBy, selectedDayFilter]);

  const displayedInvestigations = isExpandedAll ? filteredInvestigations : filteredInvestigations.slice(0, 5);

  const aiServices = healthData?.ai_services;

  const handleSpotlightMove = useCallback((e: React.MouseEvent<HTMLElement>) => {
    const target = e.currentTarget;
    const rect = target.getBoundingClientRect();
    target.style.setProperty('--mx', `${e.clientX - rect.left}px`);
    target.style.setProperty('--my', `${e.clientY - rect.top}px`);
  }, []);

  return (
    <div className="space-y-5 sm:space-y-6 pb-14 max-w-[1380px] mx-auto">
      {/* 1. COMPACT EDITORIAL HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-1">
        <div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#82776E] font-semibold">
            <Sparkles className="w-3.5 h-3.5 text-[#7A5448]" />
            Workspace Overview
          </span>
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-[#39322D] font-editorial mt-0.5">
            {greetingTime}, {firstName}
          </h1>
          <p className="text-xs sm:text-sm text-[#51463E] mt-1">
            Real-time trust intelligence across analysed marketplace listings and evidence streams.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <Link
            to="/investigate/demo_listing"
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-[12px] bg-[#F7F0E9] hover:bg-[#EADDE0] border border-[#E8DED3] text-xs font-semibold text-[#39322D] transition-colors shadow-2xs"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#7A5448]" />
            Sample Audit
          </Link>
          <Link
            to="/comparisons"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-[12px] bg-[#FFFCF8] hover:bg-[#F7F0E9] border border-[#E8DED3] text-xs font-semibold text-[#51463E] transition-colors shadow-2xs"
          >
            Compare Listings
          </Link>
          <button
            type="button"
            onClick={() => navigate('/scanner')}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-[12px] bg-[#39322D] hover:bg-[#51463E] text-[#FFFFFF] text-xs sm:text-sm font-semibold shadow-xs transition-all cursor-pointer"
          >
            <ScanSearch className="w-4 h-4 text-[#EADDE0]" />
            <span>+ New Investigation</span>
          </button>
        </div>
      </div>

      {/* 2. 4 COMPACT EDITORIAL KPI CARDS (cursor spotlight + stagger motion) */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
      >
        <button
          type="button"
          onMouseMove={handleSpotlightMove}
          onClick={() => setFilterVerdict('All')}
          className={cn(
            'text-left bg-[#FFFCF8] rounded-[18px] border p-4 sm:p-5 transition-all card-hover-lift cursor-spotlight-card cursor-pointer shadow-[0_4px_16px_rgba(57,50,45,0.04)]',
            filterVerdict === 'All' ? 'border-[#7A5448] ring-2 ring-[#EADDE0]' : 'border-[#E8DED3]'
          )}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#82776E] font-semibold">
              Total Investigations
            </span>
            <div className="w-7 h-7 rounded-lg bg-[#F1E8DD] text-[#39322D] flex items-center justify-center">
              <ScanSearch className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="flex items-baseline gap-2 mt-2">
            <span className="text-3xl font-semibold text-[#39322D] font-editorial tabular-nums">{totalCount}</span>
            <span className="text-[11px] text-[#82776E] font-medium">saved scans</span>
          </div>
          <p className="text-[11px] text-[#51463E] mt-1.5">
            {totalCount === 0 ? 'Run a URL scan to begin tracking' : 'Recorded in relational investigation log'}
          </p>
        </button>

        <button
          type="button"
          onMouseMove={handleSpotlightMove}
          onClick={() => setFilterVerdict(filterVerdict === 'Verified' ? 'All' : 'Verified')}
          className={cn(
            'text-left bg-[#FFFCF8] rounded-[18px] border p-4 sm:p-5 transition-all card-hover-lift cursor-spotlight-card cursor-pointer shadow-[0_4px_16px_rgba(57,50,45,0.04)]',
            filterVerdict === 'Verified' ? 'border-[#5B7D65] ring-2 ring-[#DCE3D8]' : 'border-[#E8DED3]'
          )}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#82776E] font-semibold">
              Products Analysed
            </span>
            <div className="w-7 h-7 rounded-lg bg-[#DCE3D8] text-[#35543E] flex items-center justify-center">
              <ShieldCheck className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="flex items-baseline gap-2 mt-2">
            <span className="text-3xl font-semibold text-[#39322D] font-editorial tabular-nums">{uniqueProductsCount}</span>
            <span className="text-[11px] px-1.5 py-0.5 rounded bg-[#DCE3D8] text-[#35543E] font-mono font-semibold">
              {safeCount} safe
            </span>
          </div>
          <p className="text-[11px] text-[#51463E] mt-1.5">
            Distinct SKUs &amp; products inspected across portals
          </p>
        </button>

        <button
          type="button"
          onMouseMove={handleSpotlightMove}
          onClick={() => setFilterVerdict(filterVerdict === 'Double-Check' ? 'All' : 'Double-Check')}
          className={cn(
            'text-left bg-[#FFFCF8] rounded-[18px] border p-4 sm:p-5 transition-all card-hover-lift cursor-spotlight-card cursor-pointer shadow-[0_4px_16px_rgba(57,50,45,0.04)]',
            filterVerdict === 'Double-Check' ? 'border-[#B88641] ring-2 ring-[#F5E9D3]' : 'border-[#E8DED3]'
          )}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#82776E] font-semibold">
              Average Trust Score
            </span>
            <div className="w-7 h-7 rounded-lg bg-[#EADDE0] text-[#7A5448] flex items-center justify-center">
              <Award className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="flex items-baseline gap-2 mt-2">
            <span className="text-3xl font-semibold text-[#39322D] font-editorial tabular-nums">
              {avgTrustScore !== null ? `${avgTrustScore}` : '—'}
            </span>
            {avgTrustScore !== null && <span className="text-xs font-mono text-[#82776E]">/ 100</span>}
          </div>
          <p className="text-[11px] text-[#51463E] mt-1.5">
            {cautionCount > 0 ? `${cautionCount} moderate-caution listings` : 'Mean decoupled score across saved scans'}
          </p>
        </button>

        <button
          type="button"
          onMouseMove={handleSpotlightMove}
          onClick={() => setFilterVerdict(filterVerdict === 'Flagged' ? 'All' : 'Flagged')}
          className={cn(
            'text-left bg-[#FFFCF8] rounded-[18px] border p-4 sm:p-5 transition-all card-hover-lift cursor-spotlight-card cursor-pointer shadow-[0_4px_16px_rgba(57,50,45,0.04)]',
            filterVerdict === 'Flagged' ? 'border-[#B65D4F] ring-2 ring-[#F4DFDB]' : 'border-[#E8DED3]'
          )}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#82776E] font-semibold">
              High-Risk &amp; Sparse
            </span>
            <div className="w-7 h-7 rounded-lg bg-[#F4DFDB] text-[#8E3D31] flex items-center justify-center">
              <ShieldAlert className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="flex items-baseline gap-2 mt-2">
            <span className="text-3xl font-semibold text-[#8E3D31] font-editorial tabular-nums">{flaggedCount}</span>
            <span className="text-[11px] text-[#82776E] font-medium">
              flagged{insufficientEvidenceCount > 0 ? ` · ${insufficientEvidenceCount} sparse/blocked` : ' / sparse'}
            </span>
          </div>
          <p className="text-[11px] text-[#51463E] mt-1.5">
            High-risk triggers and insufficient-evidence scans
          </p>
        </button>
      </motion.div>

      {/* 3. MAIN COMPACT BENTO WORKSPACE */}
      <div className="space-y-5">
        {/* ROW 1: Activity Charts (8 cols) + Verdict Breakdown (4 cols) */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
          {/* Two Compact Recharts Cards side by side */}
          <div className="xl:col-span-8 grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Investigation Activity Graph (7-day real counts) */}
            <div className="bg-[#FFFCF8] rounded-[20px] border border-[#E8DED3] shadow-[0_4px_18px_rgba(57,50,45,0.04)] p-5 space-y-3 flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-semibold text-[#39322D] font-editorial flex items-center gap-1.5">
                    <TrendingUp className="w-4 h-4 text-[#5B7D65]" />
                    <span>Investigation Activity</span>
                  </h3>
                  <p className="text-[11px] text-[#82776E]">Trailing 7-day scan volume by verdict</p>
                </div>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#F1E8DD] text-[#51463E] border border-[#E8DCD0] font-medium">
                  7 Days
                </span>
              </div>

              <div className="h-[190px] w-full">
                {isLoadingScans ? (
                  <div className="h-full rounded-xl animate-shimmer border border-[#E8DCD0]" />
                ) : totalCount === 0 ? (
                  <div className="h-full rounded-xl bg-[#F7F0E9]/70 border border-dashed border-[#E8DCD0] flex flex-col items-center justify-center p-4 text-center">
                    <TrendingUp className="w-5 h-5 text-[#B8A99A] mb-1.5" />
                    <p className="text-xs font-semibold text-[#39322D]">No activity recorded yet</p>
                    <p className="text-[11px] text-[#82776E] mt-0.5 max-w-[220px]">
                      Live daily bars &amp; curves appear here after your first product scan.
                    </p>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={activitySeries} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                      <defs>
                        <linearGradient id="sageFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#5B7D65" stopOpacity={0.28} />
                          <stop offset="95%" stopColor="#5B7D65" stopOpacity={0.02} />
                        </linearGradient>
                        <linearGradient id="ochreFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#B88641" stopOpacity={0.25} />
                          <stop offset="95%" stopColor="#B88641" stopOpacity={0.02} />
                        </linearGradient>
                        <linearGradient id="terraFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#B65D4F" stopOpacity={0.25} />
                          <stop offset="95%" stopColor="#B65D4F" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E8DCD0" vertical={false} />
                      <XAxis dataKey="label" tick={{ fill: '#82776E', fontSize: 10 }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fill: '#82776E', fontSize: 10 }} allowDecimals={false} axisLine={false} tickLine={false} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#FFFCF8',
                          borderColor: '#E8DED3',
                          borderRadius: '12px',
                          fontSize: '11px',
                          color: '#39322D',
                        }}
                      />
                      <Area type="monotone" dataKey="verified" name="Verified Safe" stackId="1" stroke="#5B7D65" strokeWidth={2} fill="url(#sageFill)" />
                      <Area type="monotone" dataKey="caution" name="Caution" stackId="1" stroke="#B88641" strokeWidth={2} fill="url(#ochreFill)" />
                      <Area type="monotone" dataKey="flagged" name="High Risk" stackId="1" stroke="#B65D4F" strokeWidth={2} fill="url(#terraFill)" />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            {/* Trust Score Distribution */}
            <div className="bg-[#FFFCF8] rounded-[20px] border border-[#E8DED3] shadow-[0_4px_18px_rgba(57,50,45,0.04)] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-semibold text-[#39322D] font-editorial flex items-center gap-1.5">
                    <Layers className="w-4 h-4 text-[#7A5448]" />
                    <span>Trust Score Distribution</span>
                  </h3>
                  <p className="text-[11px] text-[#82776E]">Listings grouped across calibrated score tiers</p>
                </div>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#EADDE0]/75 text-[#51463E] border border-[#E8DCD0] font-medium">
                  0–100 Scale
                </span>
              </div>

              <div className="h-[190px] w-full">
                {isLoadingScans ? (
                  <div className="h-full rounded-xl animate-shimmer border border-[#E8DCD0]" />
                ) : totalCount === 0 ? (
                  <div className="h-full rounded-xl bg-[#F7F0E9]/70 border border-dashed border-[#E8DCD0] flex flex-col items-center justify-center p-4 text-center">
                    <Layers className="w-5 h-5 text-[#B8A99A] mb-1.5" />
                    <p className="text-xs font-semibold text-[#39322D]">Awaiting scored investigations</p>
                    <p className="text-[11px] text-[#82776E] mt-0.5 max-w-[220px]">
                      Real score brackets populate automatically as reports are saved.
                    </p>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={scoreBands} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E8DCD0" vertical={false} />
                      <XAxis dataKey="band" tick={{ fill: '#82776E', fontSize: 10 }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fill: '#82776E', fontSize: 10 }} allowDecimals={false} axisLine={false} tickLine={false} />
                      <Tooltip
                        formatter={(value: any) => [`${value} listing(s)`, 'Count']}
                        contentStyle={{
                          backgroundColor: '#FFFCF8',
                          borderColor: '#E8DED3',
                          borderRadius: '12px',
                          fontSize: '11px',
                          color: '#39322D',
                        }}
                      />
                      <Bar dataKey="count" radius={[8, 8, 2, 2]} maxBarSize={42}>
                        {scoreBands.map((entry, idx) => (
                          <Cell key={idx} fill={entry.fill} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>
          </div>

          {/* RIGHT 4 COLUMNS (ROW 1): Verdict Breakdown aligned flush with Activity & Distribution */}
          <div className="xl:col-span-4 bg-[#FFFCF8] rounded-[20px] border border-[#E8DED3] shadow-[0_4px_18px_rgba(57,50,45,0.04)] p-5 space-y-3 flex flex-col justify-between">
            <div>
              <h3 className="text-base font-semibold text-[#39322D] font-editorial flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#5B7D65]" />
                <span>Verdict Breakdown</span>
              </h3>
              <p className="text-[11px] text-[#82776E]">Risk classification across saved investigations</p>
            </div>

            {isLoadingScans ? (
              <div className="h-32 rounded-xl animate-shimmer border border-[#E8DCD0]" />
            ) : totalCount === 0 ? (
              <div className="h-32 rounded-xl bg-[#F7F0E9]/70 border border-dashed border-[#E8DCD0] flex flex-col items-center justify-center p-4 text-center">
                <ShieldCheck className="w-5 h-5 text-[#B8A99A] mb-1" />
                <p className="text-xs font-semibold text-[#39322D]">No verdict data yet</p>
                <p className="text-[11px] text-[#82776E]">Scans will automatically populate this chart.</p>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3 my-auto">
                <div className="h-32 w-32 relative shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Tooltip
                        formatter={(value: any, name: any) => [`${value} scans`, String(name)]}
                        contentStyle={{
                          backgroundColor: '#FFFCF8',
                          borderColor: '#E8DED3',
                          borderRadius: '10px',
                          fontSize: '11px',
                          color: '#39322D',
                        }}
                      />
                      <Pie
                        data={verdictPieData}
                        cx="50%"
                        cy="50%"
                        innerRadius={38}
                        outerRadius={hoveredPieIndex !== null ? 58 : 54}
                        paddingAngle={3}
                        cornerRadius={5}
                        dataKey="value"
                        onMouseEnter={(_, idx) => setHoveredPieIndex(idx)}
                        onMouseLeave={() => setHoveredPieIndex(null)}
                      >
                        {verdictPieData.map((entry, idx) => (
                          <Cell
                            key={idx}
                            fill={entry.color}
                            stroke={hoveredPieIndex === idx ? '#39322D' : 'transparent'}
                            strokeWidth={hoveredPieIndex === idx ? 1.5 : 0}
                            className="cursor-pointer"
                          />
                        ))}
                      </Pie>
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="text-sm font-bold font-mono text-[#39322D] tabular-nums">
                      {hoveredPieIndex !== null ? verdictPieData[hoveredPieIndex]?.value : totalCount}
                    </span>
                    <span className="text-[9px] font-mono uppercase text-[#82776E]">
                      {hoveredPieIndex !== null ? `${verdictPieData[hoveredPieIndex]?.percentage}%` : 'Total'}
                    </span>
                  </div>
                </div>

                <div className="flex-1 space-y-1.5">
                  {verdictPieData.map((item, idx) => (
                    <div
                      key={item.name}
                      onMouseEnter={() => setHoveredPieIndex(idx)}
                      onMouseLeave={() => setHoveredPieIndex(null)}
                      className={cn(
                        'flex items-center justify-between px-2 py-1 rounded-lg text-[11px] transition-colors cursor-pointer',
                        hoveredPieIndex === idx ? 'bg-[#F7F0E9]' : ''
                      )}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                        <span className="text-[#51463E] truncate">{item.name}</span>
                      </div>
                      <span className="font-mono font-semibold text-[#39322D] shrink-0">
                        {item.value} ({item.percentage}%)
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ROW 2: Recent Product Scans (8 cols) + Marketplace & Category Breakdown (4 cols) */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
          <div className="xl:col-span-8 flex flex-col">
          {/* Recent Product Scans */}
          <div className="bg-[#FFFCF8] rounded-[20px] border border-[#E8DED3] shadow-[0_4px_18px_rgba(57,50,45,0.04)] overflow-hidden h-full">
            <div className="p-4 sm:p-5 border-b border-[#E8DCD0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-[#39322D] font-editorial">Recent Product Scans</h3>
                <p className="text-[11px] text-[#82776E]">
                  {selectedDayFilter !== null
                    ? `Filtered to ${currentMonthName} ${selectedDayFilter}`
                    : 'Click any investigation to open its User & Technical Intelligence Report'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {selectedDayFilter !== null && (
                  <button
                    type="button"
                    onClick={() => setSelectedDayFilter(null)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#EADDE0] text-[#39322D] text-[11px] font-semibold cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset day
                  </button>
                )}
                <select
                  aria-label="Sort investigations"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as 'newest' | 'highest' | 'lowest')}
                  className="px-2.5 py-1.5 rounded-xl bg-[#F7F0E9] border border-[#E8DED3] text-xs font-medium text-[#51463E] focus:outline-none"
                >
                  <option value="newest">Newest First</option>
                  <option value="highest">Highest Trust</option>
                  <option value="lowest">Lowest Trust</option>
                </select>
                {filteredInvestigations.length > 5 && (
                  <button
                    type="button"
                    onClick={() => setIsExpandedAll((v) => !v)}
                    className="px-2.5 py-1.5 rounded-xl bg-[#F1E8DD] hover:bg-[#EADDE0] text-xs font-semibold text-[#39322D] transition-colors cursor-pointer"
                  >
                    {isExpandedAll ? 'Show Top 5' : `View All (${filteredInvestigations.length})`}
                  </button>
                )}
              </div>
            </div>

            {isLoadingScans ? (
              <div className="p-8 text-center text-xs text-[#82776E]">Loading saved investigations...</div>
            ) : displayedInvestigations.length === 0 ? (
              <div className="p-8 sm:p-10 text-center space-y-3 bg-[#F7F0E9]/40">
                <div className="w-11 h-11 rounded-2xl bg-[#F1E8DD] border border-[#E8DED3] text-[#7A5448] flex items-center justify-center mx-auto">
                  <ScanSearch className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h4 className="text-base font-semibold text-[#39322D] font-editorial">
                    {totalCount === 0 ? 'Your Investigation Archive is Empty' : 'No Scans Match Current Filter'}
                  </h4>
                  <p className="text-xs text-[#82776E] max-w-sm mx-auto">
                    {totalCount === 0
                      ? 'Submit a marketplace URL or product details in the Scanner to generate a verified report.'
                      : 'Clear your active verdict or date filter to inspect all recorded listings.'}
                  </p>
                </div>
                <div className="pt-1">
                  {isLoadingScans ? (
              <div className="h-32 rounded-xl animate-shimmer border border-[#E8DCD0]" />
            ) : totalCount === 0 ? (
                    <div className="flex flex-wrap items-center justify-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => navigate('/scanner')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#39322D] hover:bg-[#51463E] text-[#FFFFFF] text-xs font-semibold cursor-pointer"
                      >
                        <span>Open Product Scanner</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate('/investigate/demo_listing')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FFFCF8] hover:bg-[#EADDE0]/60 border border-[#E8DED3] text-[#39322D] text-xs font-semibold cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-[#7A5448]" />
                        <span>Explore Sample Audit</span>
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setFilterVerdict('All');
                        setSelectedDayFilter(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#F1E8DD] text-[#39322D] text-xs font-semibold cursor-pointer"
                    >
                      Reset Filters
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="divide-y divide-[#E8DCD0]">
                {displayedInvestigations.map((inv) => (
                  <Link
                    key={inv.id}
                    to={`/investigate/${encodeURIComponent(inv.id)}`}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 sm:px-5 py-3.5 hover:bg-[#F7F0E9]/65 transition-colors group"
                  >
                    <div className="flex items-start sm:items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-[#F1E8DD] border border-[#E8DED3] flex items-center justify-center shrink-0 overflow-hidden text-xs font-bold text-[#7A5448]">
                        {inv.imageUrl ? (
                          <img src={inv.imageUrl} alt={inv.title} className="w-full h-full object-cover" />
                        ) : (
                          inv.brand.slice(0, 2).toUpperCase()
                        )}
                      </div>
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-xs sm:text-sm font-semibold text-[#39322D] truncate group-hover:text-[#7A5448] transition-colors">
                          {inv.title}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#82776E]">
                          <span className="font-medium text-[#51463E]">{inv.brand}</span>
                          <span>•</span>
                          <span className="font-mono text-[10px] px-1.5 py-0.2 rounded bg-[#F1E8DD] text-[#51463E]">
                            {inv.marketplace}
                          </span>
                          <span>•</span>
                          <span>{inv.category}</span>
                          <span>•</span>
                          <span>{inv.date}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pl-13 sm:pl-0">
                      <div className="text-right">
                        <p className="text-xs font-mono font-semibold text-[#39322D]">
                          {inv.price > 0 ? `₹${inv.price.toLocaleString('en-IN')}` : 'Price Unlisted'}
                        </p>
                        {inv.mrp > inv.price && inv.price > 0 && (
                          <p className="text-[10px] font-mono text-[#82776E] line-through">
                            ₹{inv.mrp.toLocaleString('en-IN')}
                          </p>
                        )}
                      </div>

                      <VerdictBadge verdict={inv.verdict} size="sm" />

                      <div className="flex items-center gap-1 px-2.5 py-1 rounded-xl bg-[#F7F0E9] border border-[#E8DED3] font-mono text-xs font-bold text-[#39322D] tabular-nums">
                        <span>{inv.trustScore}</span>
                        <span className="text-[10px] font-normal text-[#82776E]">/100</span>
                      </div>

                      <ExternalLink className="w-3.5 h-3.5 text-[#B8A99A] group-hover:text-[#7A5448] transition-colors hidden sm:block" />
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
          </div>

          {/* Marketplace & Category Breakdown (Horizontal Bar Charts) */}
          <div className="xl:col-span-4 bg-[#FFFCF8] rounded-[20px] border border-[#E8DED3] shadow-[0_4px_18px_rgba(57,50,45,0.05)] p-5 space-y-4">
            <div>
              <h3 className="text-base font-semibold text-[#39322D] font-editorial">Marketplace &amp; Category Distribution</h3>
              <p className="text-[11px] text-[#82776E]">Real investigation volume by retail portal &amp; category</p>
            </div>

            {isLoadingScans ? (
              <div className="h-44 rounded-xl animate-shimmer border border-[#E8DCD0]" />
            ) : totalCount === 0 ? (
              <div className="py-5 rounded-xl bg-[#F7F0E9]/70 border border-dashed border-[#E8DCD0] text-center text-[11px] text-[#82776E]">
                No marketplace or category distribution recorded yet.
              </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <span className="text-[10px] font-mono uppercase tracking-wider text-[#82776E] font-semibold block mb-1.5">
                    By Marketplace ({marketplaceBreakdown.length})
                  </span>
                  <div className="h-[135px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={marketplaceBreakdown}
                        layout="vertical"
                        margin={{ top: 2, right: 16, left: 4, bottom: 2 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#E8DED3" horizontal={false} />
                        <XAxis type="number" allowDecimals={false} tick={{ fill: '#82776E', fontSize: 10 }} axisLine={false} tickLine={false} />
                        <YAxis type="category" dataKey="name" width={88} tick={{ fill: '#39322D', fontSize: 10 }} axisLine={false} tickLine={false} />
                        <Tooltip
                          formatter={(value: any, _name: any, entry: any) => [`${value} scans (${entry?.payload?.pct ?? 0}%)`, 'Volume']}
                          contentStyle={{
                            backgroundColor: '#FFFCF8',
                            borderColor: '#E8DED3',
                            borderRadius: '10px',
                            fontSize: '11px',
                            color: '#39322D',
                          }}
                        />
                        <Bar dataKey="count" radius={[0, 6, 6, 0]} maxBarSize={14}>
                          {marketplaceBreakdown.map((m, idx) => (
                            <Cell key={idx} fill={m.color} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="pt-3 border-t border-[#E8DCD0]">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-[#82776E] font-semibold block mb-1.5">
                    By Product Category ({categoryBreakdown.length})
                  </span>
                  <div className="h-[135px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={categoryBreakdown}
                        layout="vertical"
                        margin={{ top: 2, right: 16, left: 4, bottom: 2 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#E8DED3" horizontal={false} />
                        <XAxis type="number" allowDecimals={false} tick={{ fill: '#82776E', fontSize: 10 }} axisLine={false} tickLine={false} />
                        <YAxis type="category" dataKey="name" width={88} tick={{ fill: '#39322D', fontSize: 10 }} axisLine={false} tickLine={false} />
                        <Tooltip
                          formatter={(value: any, _name: any, entry: any) => [`${value} scans (${entry?.payload?.pct ?? 0}%)`, 'Volume']}
                          contentStyle={{
                            backgroundColor: '#FFFCF8',
                            borderColor: '#E8DED3',
                            borderRadius: '10px',
                            fontSize: '11px',
                            color: '#39322D',
                          }}
                        />
                        <Bar dataKey="count" fill="#7A5448" radius={[0, 6, 6, 0]} maxBarSize={14} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ROW 3: Balanced AI Service Availability + Scan Activity Calendar side-by-side */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Live AI Service Availability */}
          <div className="lg:col-span-7 bg-[#FFFCF8] rounded-[20px] border border-[#E8DED3] shadow-[0_4px_18px_rgba(57,50,45,0.04)] p-5 space-y-3 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#39322D] font-editorial flex items-center gap-1.5">
                <Cpu className="w-4 h-4 text-[#7A5448]" />
                <span>AI Service Availability</span>
              </h3>
              <span
                className={cn(
                  'text-[10px] font-mono px-2 py-0.5 rounded-full font-semibold border',
                  healthData?.database?.status === 'connected'
                    ? 'bg-[#DCE3D8] text-[#35543E] border-[#C1D0BC]'
                    : 'bg-[#F5E9D3] text-[#7F531D] border-[#E5CFA8]'
                )}
              >
                {healthData?.database?.status === 'connected' ? 'DB Connected' : 'Probing'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-[#F7F0E9]/70 border border-[#E8DED3]">
                <span className="text-[#51463E] font-medium">Review NLP (Lexicon ABSA)</span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#DCE3D8] text-[#35543E] font-semibold">
                  {aiServices?.nlp_absa === 'active_lexicon' ? 'Active' : healthData ? 'Active' : 'Checking'}
                </span>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-[#F7F0E9]/70 border border-[#E8DED3]">
                <span className="text-[#51463E] font-medium">Vision (CLIP ViT-B/32 INT8)</span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#DCE3D8] text-[#35543E] font-semibold">
                  {aiServices?.vision_clip === 'ready_onnx_int8' ? 'Ready (512-d)' : healthData ? 'Checked' : 'Checking'}
                </span>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-[#F7F0E9]/70 border border-[#E8DED3]">
                <span className="text-[#51463E] font-medium">Packaging OCR (RapidOCR)</span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#DCE3D8] text-[#35543E] font-semibold">
                  {aiServices?.packaging_ocr === 'ready_rapidocr' ? 'Ready (EN/HI)' : healthData ? 'Checked' : 'Checking'}
                </span>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-[#EADDE0]/70 border border-[#E8DCD0]">
                <span className="text-[#82776E] font-medium">MuRIL Classifier Heads</span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#F5E9D3] text-[#7F531D] font-semibold">
                  Untrained (Disabled)
                </span>
              </div>
            </div>
          </div>

          {/* Scan Activity Calendar */}
          <div className="lg:col-span-5 bg-[#FFFCF8] rounded-[20px] border border-[#E8DED3] shadow-[0_4px_18px_rgba(57,50,45,0.04)] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#39322D] font-editorial flex items-center gap-1.5">
                <CalendarIcon className="w-4 h-4 text-[#7A5448]" />
                <span>Scan Calendar</span>
              </h3>
              <span className="text-[11px] font-mono font-semibold text-[#82776E]">
                {currentMonthName} {currentYear}
              </span>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-mono text-[#82776E] uppercase font-bold">
              <span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span><span>Su</span>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-xs">
              {[...Array(paddingEmptyDays)].map((_, i) => (
                <div key={`empty-${i}`} className="h-7 w-7" />
              ))}
              {[...Array(daysInCurrentMonth)].map((_, i) => {
                const day = i + 1;
                const volume = scanVolumeMap[day] || 0;
                const hasAnomaly = anomalyDays.includes(day);
                const isSelected = selectedDayFilter === day;
                const isToday = day === todayDate;

                let bgClass = 'text-[#51463E] hover:bg-[#F7F0E9]';
                if (isSelected) bgClass = 'bg-[#39322D] text-[#FFFFFF]';
                else if (volume >= 3) bgClass = 'bg-[#7A5448] text-[#FFFFFF] font-bold';
                else if (volume === 2) bgClass = 'bg-[#EADDE0] text-[#39322D] font-semibold';
                else if (volume === 1) bgClass = 'bg-[#F1E8DD] text-[#39322D]';

                return (
                  <Tip
                    key={day}
                    content={`${currentMonthName} ${day}: ${volume > 0 ? `${volume} scan(s)` : 'No scans'}`}
                    side="top"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedDayFilter(selectedDayFilter === day ? null : day)}
                      className={cn(
                        'h-7 w-7 mx-auto rounded-lg flex items-center justify-center text-[11px] font-medium transition-colors cursor-pointer relative',
                        bgClass,
                        isToday && !isSelected && 'ring-1 ring-[#7A5448]'
                      )}
                    >
                      <span>{day}</span>
                      {hasAnomaly && !isSelected && (
                        <span className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-[#B65D4F]" />
                      )}
                    </button>
                  </Tip>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default DashboardPage;
