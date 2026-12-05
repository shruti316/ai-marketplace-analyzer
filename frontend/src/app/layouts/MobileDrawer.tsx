import React, { useEffect, useRef } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { X, ShieldCheck, LogOut } from 'lucide-react';
import { NAV_ITEMS } from './Sidebar';
import { useAuth } from '../../hooks/useAuth';
import { cn } from '../../lib/utils';

export interface MobileDrawerProps {
  isOpen: boolean;
  onClose: () => void;
}

export const MobileDrawer: React.FC<MobileDrawerProps> = ({ isOpen, onClose }) => {
  const location = useLocation();
  const { user, logout, isAuthenticated } = useAuth();
  const prevPathRef = useRef(location.pathname);

  // Close drawer only when pathname actually changes (not on initial render/callback refresh)
  useEffect(() => {
    if (prevPathRef.current !== location.pathname) {
      prevPathRef.current = location.pathname;
      onClose();
    }
  }, [location.pathname, onClose]);

  // Prevent background scrolling when drawer is open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 lg:hidden flex" role="dialog" aria-modal="true">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-[#39322D]/25 backdrop-blur-xs transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Drawer Content */}
      <div className="relative w-4/5 max-w-xs bg-[#FFFCF8] text-[#51463E] flex flex-col h-full shadow-2xl z-10 animate-slideRight border-r border-[#E8DED3]">
        {/* Header */}
        <div className="flex items-center justify-between h-16 px-4 border-b border-[#E8DCD0]">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#39322D] text-[#F8F4EE] shadow-xs">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className="flex flex-col">
              <span className="font-editorial font-semibold text-[#39322D] text-base">TrustSphere</span>
              <span className="text-[10px] text-[#82776E] tracking-wider uppercase font-semibold">
                Editorial Intelligence
              </span>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-[#82776E] hover:text-[#39322D] rounded-lg focus-visible:outline-none"
            aria-label="Close menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Nav Links */}
        <nav className="flex-1 px-3 py-4 space-y-1.5 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/' || item.to === '/dashboard'}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-3 px-3 py-3 rounded-xl text-sm font-medium transition-colors min-h-[44px]',
                    isActive
                      ? 'bg-[#EADDE0] text-[#39322D] shadow-2xs font-semibold border border-[#DDD0D3]'
                      : 'text-[#51463E] hover:bg-[#F7F0E9] hover:text-[#39322D]'
                  )
                }
              >
                <Icon className="w-5 h-5 shrink-0" />
                <span>{item.name}</span>
              </NavLink>
            );
          })}
        </nav>

        {/* Footer with User info & Logout */}
        <div className="p-4 border-t border-[#E8DCD0] bg-[#F7F0E9]/70">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5 truncate">
              <div className="h-9 w-9 rounded-full bg-[#F0D9E4] border border-[#C1A0AC]/40 flex items-center justify-center text-xs font-bold text-[#16131F] shrink-0">
                {user?.fullName?.charAt(0) || user?.email?.charAt(0) || 'U'}
              </div>
              <div className="flex flex-col truncate">
                <span className="text-xs font-semibold text-[#16131F] truncate">
                  {user?.fullName || (isAuthenticated ? 'Consumer' : 'Guest')}
                </span>
                <span className="text-[10px] text-[var(--text-3)] uppercase tracking-wider font-mono">
                  {user?.role || 'Visitor'}
                </span>
              </div>
            </div>

            {isAuthenticated && (
              <button
                onClick={() => logout()}
                className="text-[var(--text-3)] hover:text-rose-600 p-2 rounded-lg transition-colors"
                title="Log out"
                aria-label="Log out"
              >
                <LogOut className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
