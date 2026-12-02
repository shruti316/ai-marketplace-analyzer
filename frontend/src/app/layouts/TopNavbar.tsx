import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Menu, ShieldCheck, ScanSearch, LogOut, Search } from 'lucide-react';
import { Breadcrumbs } from './Breadcrumbs';
import { StatusIndicator } from '../../components/common/StatusIndicator';
import { useQuery } from '@tanstack/react-query';
import { healthService } from '../../services/healthService';
import { useAuth } from '../../hooks/useAuth';
import { cn } from '../../lib/utils';

export interface TopNavbarProps {
  onOpenMobileMenu: () => void;
  onOpenCommandPalette?: () => void;
}

export const TopNavbar: React.FC<TopNavbarProps> = ({ onOpenMobileMenu, onOpenCommandPalette }) => {
  const { user, isAuthenticated, logout } = useAuth();
  const navigate = useNavigate();

  // Query live health endpoint with safe retries for Render cold-starts
  const { data: healthData, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['system-health'],
    queryFn: () => healthService.getHealth(),
    refetchInterval: 30000,
    retry: 2,
    retryDelay: (attempt) => Math.min(attempt * 2000, 5000),
  });

  const isWaking = (isLoading || isFetching) && !healthData;
  const isHealthy = healthData?.status === 'healthy' && healthData?.database?.status === 'connected';
  const isDegraded = healthData?.status === 'healthy' && healthData?.database?.status !== 'connected';

  const dbStatus: 'healthy' | 'degraded' | 'disconnected' = isHealthy
    ? 'healthy'
    : isWaking || isDegraded
    ? 'degraded'
    : 'disconnected';

  const statusLabel = isHealthy
    ? 'Engine Live'
    : isWaking
    ? 'Waking Engine...'
    : isDegraded
    ? 'Degraded'
    : 'Offline';

  return (
    <header className="h-14 mt-3.5 mx-4 sm:mx-6 rounded-[18px] bg-[#FFFCF8]/90 backdrop-blur-xl border border-[#E8DED3] shadow-[0_4px_18px_rgba(57,50,45,0.04)] px-4 sm:px-5 flex items-center justify-between sticky top-3.5 z-20 shrink-0 transition-all">
      {/* Left: Mobile hamburger menu & Breadcrumbs */}
      <div className="flex items-center gap-3">
        <button
          onClick={onOpenMobileMenu}
          className="lg:hidden p-2 -ml-1 text-[#82776E] hover:text-[#39322D] hover:bg-[#F7F0E9] rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B8A99A] transition-colors"
          aria-label="Open navigation menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="hidden sm:block">
          <Breadcrumbs />
        </div>

        {/* Mobile brand text */}
        <div className="sm:hidden flex items-center gap-2">
          <div className="h-7 w-7 rounded-xl bg-[#39322D] text-[#F8F4EE] flex items-center justify-center shadow-xs">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <span className="font-editorial font-semibold text-base text-[#39322D]">TrustSphere</span>
        </div>
      </div>

      {/* Center / Right: System Status, Search, User Auth */}
      <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
        {/* Command Palette Trigger Pill */}
        <button
          type="button"
          onClick={onOpenCommandPalette}
          className="hidden xl:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#F7F0E9]/80 hover:bg-[#F1E8DD] border border-[#E8DED3] text-xs text-[#82776E] hover:text-[#39322D] transition-all cursor-pointer group"
          title="Search or jump to command (⌘K / Ctrl+K)"
        >
          <Search className="w-3.5 h-3.5 text-[#82776E] group-hover:text-[#7A5448] transition-colors" />
          <span className="font-medium">Search / Commands</span>
          <kbd className="inline-flex items-center px-1.5 py-0.2 rounded bg-[#FFFCF8] border border-[#E8DCD0] text-[10px] font-mono text-[#82776E] font-semibold">
            ⌘K
          </kbd>
        </button>

        {/* System Health Status Indicator */}
        <button
          type="button"
          onClick={() => refetch()}
          className={cn(
            'hidden md:flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-medium cursor-pointer transition-all hover:opacity-90',
            dbStatus === 'healthy'
              ? 'bg-[#DCE3D8] text-[#35543E] border-[#C1D0BC]'
              : dbStatus === 'degraded'
              ? 'bg-[#F5E9D3] text-[#7F531D] border-[#E5CFA8]'
              : 'bg-[#F4DFDB] text-[#8E3D31] border-[#E0BFB8]'
          )}
          title={`Backend: ${healthData?.status || (isWaking ? 'waking up from cold sleep' : 'unreachable')}, Database: ${healthData?.database?.status || 'probing'}. Click to test connection.`}
        >
          <StatusIndicator status={dbStatus} />
          <span className="text-[11px] font-semibold">
            {statusLabel}
          </span>
        </button>

        {/* Quick Check Action */}
        <Link
          to="/scanner"
          className="hidden sm:flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#39322D] hover:bg-[#51463E] text-[#FFFCF8] text-xs font-semibold shadow-xs transition-all hover:translate-y-[-1px] active:scale-[0.98]"
        >
          <ScanSearch className="w-3.5 h-3.5 text-[#EADDE0]" />
          <span>Check a Product</span>
        </Link>

        {/* User state / Auth action */}
        {isAuthenticated && user ? (
          <div className="flex items-center gap-2 pl-2 border-l border-[#E8DCD0]">
            <div className="h-8 w-8 rounded-full bg-[#EADDE0] text-[#39322D] flex items-center justify-center text-xs font-bold border border-[#D8C7CB] shrink-0">
              {user.fullName?.charAt(0) || user.email?.charAt(0) || 'U'}
            </div>
            <div className="hidden xl:flex flex-col text-left leading-tight">
              <span className="text-xs font-semibold text-[#39322D] truncate max-w-[100px]">
                {user.fullName || user.email || 'User'}
              </span>
              <span className="text-[10px] text-[#82776E] capitalize font-mono">
                {user.role?.toLowerCase() || 'Viewer'}
              </span>
            </div>
            <button
              onClick={async () => {
                await logout();
                navigate('/login', { replace: true });
              }}
              className="p-1.5 text-[#82776E] hover:text-[#8E3D31] hover:bg-[#F4DFDB] rounded-xl transition-colors cursor-pointer"
              title="Sign Out"
              aria-label="Sign Out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2 pl-2 border-l border-[#E8DCD0]">
            <Link
              to="/login"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-[#51463E] hover:text-[#39322D] hover:bg-[#F7F0E9] border border-[#E8DED3] transition-colors"
            >
              <span>Sign In</span>
            </Link>
          </div>
        )}
      </div>
    </header>
  );
};
