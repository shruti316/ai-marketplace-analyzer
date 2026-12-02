import React from 'react';

export const MarketplaceNetworkVisual: React.FC = () => {
  return (
    <div className="relative w-full h-[460px] flex items-center justify-center select-none overflow-hidden rounded-[20px] bg-gradient-to-b from-[#FFFCF8] via-[#F7F0E9] to-[#F1E8DD] border border-[#E8DED3] shadow-xs">
      {/* Warm ambient washes */}
      <div className="absolute inset-0 pointer-events-none opacity-60">
        <div className="absolute top-1/4 left-1/3 w-72 h-72 rounded-full bg-[#EADDE0]/60 blur-3xl" />
        <div className="absolute bottom-1/4 right-1/4 w-64 h-64 rounded-full bg-[#DCE3D8]/60 blur-3xl" />
      </div>

      {/* Main SVG Marketplace Relationship & Evidence Graph */}
      <svg
        viewBox="0 0 540 540"
        className="w-full h-full max-w-[480px] max-h-[480px] z-10"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id="lineGradWarmClay" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#7A5448" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#B8A99A" stopOpacity="0.2" />
          </linearGradient>

          <linearGradient id="lineGradSage" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#5B7D65" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#B8A99A" stopOpacity="0.2" />
          </linearGradient>

          <linearGradient id="lineGradOchre" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#B88641" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#7A5448" stopOpacity="0.2" />
          </linearGradient>

          <filter id="glowWarm" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
        </defs>

        {/* 1. Curved Connection Lines Between Entities */}
        <g className="stroke-[#B8A99A]/45" strokeWidth="1.2">
          <path d="M 120 130 Q 180 180 270 250" stroke="url(#lineGradWarmClay)" strokeDasharray="4 4" className="animate-dashSlow" />
          <path d="M 420 140 Q 360 190 270 250" stroke="url(#lineGradSage)" strokeDasharray="4 4" className="animate-dashSlow" />
          <path d="M 130 390 Q 190 320 270 250" stroke="url(#lineGradWarmClay)" strokeDasharray="4 4" className="animate-dashSlow" />
          <path d="M 410 380 Q 350 320 270 250" stroke="url(#lineGradOchre)" strokeDasharray="4 4" className="animate-dashSlow" />

          <path d="M 120 130 C 180 80, 360 80, 420 140" stroke="#B8A99A" strokeOpacity="0.3" strokeWidth="1" />
          <path d="M 130 390 C 220 440, 340 440, 410 380" stroke="#B8A99A" strokeOpacity="0.3" strokeWidth="1" />
          <path d="M 120 130 Q 110 260 130 390" stroke="#B8A99A" strokeOpacity="0.3" strokeWidth="1" />
          <path d="M 420 140 Q 430 260 410 380" stroke="#B8A99A" strokeOpacity="0.3" strokeWidth="1" />

          <path d="M 270 250 L 200 190" stroke="#7A5448" strokeOpacity="0.4" />
          <path d="M 270 250 L 340 190" stroke="#5B7D65" strokeOpacity="0.4" />
          <path d="M 270 250 L 210 310" stroke="#35543E" strokeOpacity="0.4" />
          <path d="M 270 250 L 330 310" stroke="#B88641" strokeOpacity="0.4" />
        </g>

        {/* 2. Concentric Orbit Rings Around Canonical Hub */}
        <circle cx="270" cy="250" r="90" stroke="#B8A99A" strokeOpacity="0.32" strokeWidth="1" strokeDasharray="6 6" />
        <circle cx="270" cy="250" r="160" stroke="#B8A99A" strokeOpacity="0.28" strokeWidth="1" />

        {/* 3. Outer Marketplace Nodes */}
        <g className="animate-floatSlow" style={{ transformOrigin: '120px 130px' }}>
          <circle cx="120" cy="130" r="22" fill="#FFFCF8" stroke="#7A5448" strokeWidth="1.5" />
          <circle cx="120" cy="130" r="8" fill="#7A5448" />
          <text x="120" y="166" fill="#39322D" fontSize="10" fontWeight="700" textAnchor="middle" letterSpacing="0.5">
            AMAZON IN
          </text>
        </g>

        <g className="animate-floatSlow" style={{ animationDelay: '-3s', transformOrigin: '420px 140px' }}>
          <circle cx="420" cy="140" r="22" fill="#FFFCF8" stroke="#5B7D65" strokeWidth="1.5" />
          <circle cx="420" cy="140" r="8" fill="#5B7D65" />
          <text x="420" y="176" fill="#39322D" fontSize="10" fontWeight="700" textAnchor="middle" letterSpacing="0.5">
            FLIPKART
          </text>
        </g>

        <g className="animate-floatSlow" style={{ animationDelay: '-6s', transformOrigin: '130px 390px' }}>
          <circle cx="130" cy="390" r="20" fill="#FFFCF8" stroke="#9B6E75" strokeWidth="1.5" />
          <circle cx="130" cy="390" r="7" fill="#9B6E75" />
          <text x="130" y="424" fill="#39322D" fontSize="10" fontWeight="700" textAnchor="middle" letterSpacing="0.5">
            MYNTRA
          </text>
        </g>

        <g className="animate-floatSlow" style={{ animationDelay: '-9s', transformOrigin: '410px 380px' }}>
          <circle cx="410" cy="380" r="20" fill="#FFFCF8" stroke="#B88641" strokeWidth="1.5" />
          <circle cx="410" cy="380" r="7" fill="#B88641" />
          <text x="410" y="414" fill="#39322D" fontSize="10" fontWeight="700" textAnchor="middle" letterSpacing="0.5">
            SELLER GRAPH
          </text>
        </g>

        {/* 4. Evidence Feature Sub-Nodes */}
        <circle cx="200" cy="190" r="4.5" fill="#7A5448" />
        <circle cx="340" cy="190" r="4.5" fill="#5B7D65" />
        <circle cx="210" cy="310" r="4.5" fill="#35543E" />
        <circle cx="330" cy="310" r="4.5" fill="#B88641" />

        {/* 5. Center Hub */}
        <g>
          <circle cx="270" cy="250" r="38" fill="#EADDE0" fillOpacity="0.65" filter="url(#glowWarm)" />
          <circle cx="270" cy="250" r="24" fill="#39322D" stroke="#7A5448" strokeWidth="2" />
          <circle cx="270" cy="250" r="10" fill="#F8F4EE" className="animate-pulse" />

          <text x="270" y="296" fill="#39322D" fontSize="11" fontWeight="700" textAnchor="middle" letterSpacing="0.6">
            CANONICAL ENTITY
          </text>
          <text x="270" y="310" fill="#82776E" fontSize="8.5" fontWeight="600" textAnchor="middle">
            Multimodal Fusion Hub
          </text>
        </g>
      </svg>

      {/* Floating Callouts */}
      <div className="absolute top-6 right-6 bg-[#FFFCF8]/95 backdrop-blur-md px-3.5 py-2.5 rounded-xl border border-[#E8DED3] shadow-xs flex flex-col gap-0.5 z-20 pointer-events-none">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-[#B88641]" />
          <span className="text-[11px] font-bold text-[#39322D]">Price Dispersion</span>
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#F5E9D3] text-[#7F531D] font-semibold border border-[#E5CFA8]">
            Corridor Check
          </span>
        </div>
        <span className="text-[9.5px] text-[#82776E] font-medium pl-4">Cross-seller &amp; discount audit</span>
      </div>

      <div className="absolute bottom-5 left-6 bg-[#FFFCF8]/95 backdrop-blur-md px-3 py-1.5 rounded-lg border border-[#E8DED3] shadow-xs flex items-center gap-2 z-20 pointer-events-none">
        <span className="text-[10px] font-mono font-semibold text-[#39322D]">5 Evidence Dimensions</span>
        <span className="text-[9px] font-mono text-[#35543E] bg-[#DCE3D8] px-1.5 py-0.5 rounded font-bold border border-[#C1D0BC]">
          Non-Masking Guard
        </span>
      </div>
    </div>
  );
};
