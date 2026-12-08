import React from 'react';
import { NavLink, Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  LayoutDashboard,
  ScanSearch,
  ScanEye,
  GitCompare,
  Sparkles,
  Settings,
  ChevronLeft,
  ChevronRight,
  LogOut,
  LogIn,
  ShieldCheck,
  History,
  PackageSearch,
  BrainCircuit,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { cn } from '../../lib/utils';

export interface NavItem {
  name: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
}

export const NAV_ITEMS: NavItem[] = [
  { name: 'Dashboard', to: '/dashboard', icon: LayoutDashboard },
  { name: 'Scanner', to: '/scanner', icon: ScanSearch },
  { name: 'Vision Lab', to: '/vision-lab', icon: ScanEye },
  { name: 'Comparisons', to: '/comparisons', icon: GitCompare },
  { name: 'AI Assistant', to: '/assistant', icon: Sparkles },
  { name: 'Settings', to: '/settings', icon: Settings },
];

export const RESEARCH_NAV_ITEMS: NavItem[] = [
  { name: 'History', to: '/investigations', icon: History },
  { name: 'Benchmarks', to: '/products', icon: PackageSearch },
  { name: 'Model Insights', to: '/model-insights', icon: BrainCircuit },
];

export interface SidebarProps {
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  className?: string;
}

export const Sidebar: React.FC<SidebarProps> = ({
  isCollapsed,
  onToggleCollapse,
  className,
}) => {
  const { user, logout, isAuthenticated } = useAuth();

  return (
    <aside
      className={cn(
        'hidden lg:flex flex-col m-3.5 mr-0 mb-3.5 rounded-[20px] bg-[#FFFCF8] text-[#51463E] border border-[#E8DED3] shadow-[0_6px_22px_rgba(57,50,45,0.045)] transition-all duration-200 select-none shrink-0 relative z-30 overflow-hidden h-[calc(100vh-28px)]',
        isCollapsed ? 'w-[74px]' : 'w-[232px]',
        className
      )}
    >
      {/* Brand Header - Unclipped logo & centered controls */}
      <div
        className={cn(
          'flex border-b border-[#E8DCD0] transition-all duration-200',
          isCollapsed
            ? 'flex-col items-center justify-center py-4 gap-2.5 px-2'
            : 'items-center justify-between h-16 px-4'
        )}
      >
        <div className={cn('flex items-center gap-3 overflow-visible', isCollapsed && 'justify-center')}>
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] bg-[#39322D] text-[#F8F4EE] shadow-xs">
            <ShieldCheck className="h-5 w-5" />
          </div>
          {!isCollapsed && (
            <div className="flex flex-col truncate">
              <span className="font-editorial font-semibold text-[#39322D] text-lg tracking-tight leading-none">
                TrustSphere
              </span>
              <span className="text-[10px] text-[#82776E] tracking-wider uppercase font-semibold mt-0.5">
                Editorial Intelligence
              </span>
            </div>
          )}
        </div>

        {/* Collapse Toggle */}
        <button
          onClick={onToggleCollapse}
          className={cn(
            'p-1.5 rounded-lg text-[#82776E] hover:text-[#39322D] hover:bg-[#F7F0E9] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#B8A99A] cursor-pointer',
            isCollapsed && 'mt-0.5'
          )}
          title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {isCollapsed ? <ChevronRight className="w-4 h-4 text-[#82776E]" /> : <ChevronLeft className="w-4 h-4 text-[#82776E]" />}
        </button>
      </div>

      {/* Main Navigation */}
      <nav aria-label="Main Navigation" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/' || item.to === '/dashboard'}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 px-3.5 py-2.5 rounded-[12px] text-xs font-medium transition-colors duration-150 group relative z-10',
                  isActive
                    ? 'text-[#39322D] font-semibold'
                    : 'text-[#51463E] hover:bg-[#F7F0E9]/80 hover:text-[#39322D]',
                  isCollapsed && 'justify-center px-2'
                )
              }
              title={isCollapsed ? item.name : undefined}
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <motion.span
                      layoutId="sidebar-active-pill"
                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                      className="absolute inset-0 rounded-[12px] bg-[#EADDE0] border border-[#DDD0D3] shadow-2xs -z-10"
                    />
                  )}
                  <Icon className="w-4 h-4 shrink-0 transition-transform duration-150 group-hover:scale-105" />
                  {!isCollapsed && <span className="truncate">{item.name}</span>}
                  {isCollapsed && <span className="sr-only">{item.name}</span>}
                </>
              )}
            </NavLink>
          );
        })}

        <div className="pt-3 mt-3 border-t border-[#E8DCD0]">
          {!isCollapsed && (
            <span className="px-3.5 pb-1.5 block text-[10px] font-mono uppercase tracking-wider text-[#82776E] font-semibold">
              Explore
            </span>
          )}
          <div className="space-y-1">
            {RESEARCH_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-3 px-3.5 py-2 rounded-[12px] text-xs font-medium transition-colors duration-150 group relative z-10',
                      isActive
                        ? 'text-[#39322D] font-semibold'
                        : 'text-[#51463E] hover:bg-[#F7F0E9]/80 hover:text-[#39322D]',
                      isCollapsed && 'justify-center px-2'
                    )
                  }
                  title={isCollapsed ? item.name : undefined}
                >
                  {({ isActive }) => (
                    <>
                      {isActive && (
                        <motion.span
                          layoutId="sidebar-active-pill"
                          transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                          className="absolute inset-0 rounded-[12px] bg-[#EADDE0] border border-[#DDD0D3] shadow-2xs -z-10"
                        />
                      )}
                      <Icon className="w-4 h-4 shrink-0 transition-transform duration-150 group-hover:scale-105" />
                      {!isCollapsed && <span className="truncate">{item.name}</span>}
                      {isCollapsed && <span className="sr-only">{item.name}</span>}
                    </>
                  )}
                </NavLink>
              );
            })}
          </div>
        </div>
      </nav>

      {/* User Profile & Account Area */}
      <div className="p-3 border-t border-[#E8DCD0] bg-[#F7F0E9]/60">
        {isAuthenticated && user ? (
          <div
            className={cn(
              'flex items-center gap-2.5 p-2 rounded-[14px] bg-[#FFFCF8] border border-[#E8DED3] transition-colors',
              isCollapsed ? 'justify-center' : 'justify-between'
            )}
          >
            <Link to="/settings" className="flex items-center gap-2.5 overflow-hidden group">
              <div className="h-8 w-8 rounded-full bg-[#DCE3D8] text-[#35543E] border border-[#C1D0BC] flex items-center justify-center text-xs font-bold shrink-0 group-hover:scale-105 transition-transform">
                {user.fullName?.charAt(0) || user.email?.charAt(0) || 'U'}
              </div>
              {!isCollapsed && (
                <div className="flex flex-col truncate">
                  <span className="text-xs font-semibold text-[#39322D] truncate group-hover:text-[#7A5448] transition-colors">
                    {user.fullName || user.email}
                  </span>
                  <span className="text-[10px] text-[#82776E] uppercase tracking-wider font-medium truncate font-mono">
                    {user.role}
                  </span>
                </div>
              )}
            </Link>

            <button
              onClick={() => logout()}
              className={cn(
                'text-[#82776E] hover:text-[#8E3D31] hover:bg-[#F4DFDB] p-1.5 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#B65D4F] cursor-pointer',
                isCollapsed && 'mt-2'
              )}
              title="Log out"
              aria-label="Log out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <Link
            to="/login"
            className={cn(
              'flex items-center gap-2.5 p-2 rounded-[14px] bg-[#F7F0E9] hover:bg-[#EADDE0] border border-[#E8DED3] text-xs font-semibold text-[#39322D] transition-all',
              isCollapsed ? 'justify-center' : 'justify-between'
            )}
            title="Sign In to access all features"
          >
            <div className="flex items-center gap-2">
              <div className="h-7 w-7 rounded-full bg-[#39322D] text-[#F8F4EE] flex items-center justify-center text-xs font-bold shrink-0">
                <LogIn className="w-3.5 h-3.5" />
              </div>
              {!isCollapsed && <span>Sign In</span>}
            </div>
            {!isCollapsed && <span className="text-[10px] text-[#82776E] font-mono">Guest</span>}
          </Link>
        )}
      </div>
    </aside>
  );
};
