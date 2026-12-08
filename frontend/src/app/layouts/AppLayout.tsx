import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Toaster } from 'sonner';
import { Sidebar } from './Sidebar';
import { TopNavbar } from './TopNavbar';
import { MobileDrawer } from './MobileDrawer';
import { CommandPalette } from '../../components/ui/CommandPalette';

export const AppLayout: React.FC = () => {
  const location = useLocation();
  const shellRef = useRef<HTMLDivElement | null>(null);
  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    return localStorage.getItem('sidebar_collapsed') === 'true';
  });
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState<boolean>(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState<boolean>(() => {
    return typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('cmdk') === 'true';
  });

  const handleCloseDrawer = useCallback(() => {
    setIsMobileDrawerOpen(false);
  }, []);

  useEffect(() => {
    localStorage.setItem('sidebar_collapsed', String(isCollapsed));
  }, [isCollapsed]);

  // Global Command Palette keyboard shortcut: ⌘K or Ctrl+K
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handlePointerMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (!shellRef.current) return;
    shellRef.current.style.setProperty('--cursor-x', `${e.clientX}px`);
    shellRef.current.style.setProperty('--cursor-y', `${e.clientY}px`);
  }, []);

  return (
    <div
      ref={shellRef}
      onMouseMove={handlePointerMove}
      className="relative flex h-screen w-screen overflow-hidden bg-[#F8F4EE] text-[#39322D]"
    >
      {/* Subtle interactive pointer aura across editorial workspace */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 transition-opacity duration-300"
        style={{
          background:
            'radial-gradient(520px circle at var(--cursor-x, 50%) var(--cursor-y, 20%), rgba(122, 84, 72, 0.055), rgba(220, 227, 216, 0.03) 45%, transparent 72%)',
        }}
      />

      {/* Sonner Toast Notifications */}
      <Toaster
        position="top-right"
        richColors
        theme="light"
        closeButton
        toastOptions={{
          style: {
            borderRadius: '16px',
            fontFamily: 'inherit',
            background: '#FFFCF8',
            color: '#39322D',
            boxShadow: '0 10px 28px rgba(57, 50, 45, 0.08)',
            border: '1px solid #E8DED3',
          },
        }}
      />

      {/* Global Command Palette */}
      <CommandPalette
        isOpen={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
      />

      {/* Desktop Left Floating Sidebar */}
      <Sidebar
        isCollapsed={isCollapsed}
        onToggleCollapse={() => setIsCollapsed((prev) => !prev)}
      />

      {/* Mobile & Tablet Drawer */}
      <MobileDrawer
        isOpen={isMobileDrawerOpen}
        onClose={handleCloseDrawer}
      />

      {/* Main Workspace Area */}
      <div className="relative z-10 flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Top Navbar */}
        <TopNavbar
          onOpenMobileMenu={() => setIsMobileDrawerOpen(true)}
          onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
        />

        {/* Scrollable Page Content with crisp route entrance */}
        <main className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 w-full max-w-[1440px] mx-auto">
          <motion.div
            key={location.pathname}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            <Outlet />
          </motion.div>
        </main>
      </div>
    </div>
  );
};
