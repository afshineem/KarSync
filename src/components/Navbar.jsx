import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { useAuth, usePermissions } from '../context/AuthContext';
import { ProjectSwitcher } from './ProjectSwitcher';
import { SettingsDropdown } from './SettingsDropdown';
import { NotificationDropdown } from './NotificationDropdown';
import { useNotifications } from '../context/NotificationContext';
import { useProject } from '../context/ProjectContext';
import { Bell, Crown, Sparkles } from 'lucide-react';
import {
  DashboardNavIcon,
  CalendarNavIcon,
  OperationsNavIcon,
  ExpensesNavIcon,
  AccountingNavIcon
} from './ui/NavIcons';

const NAVBAR_COPY = {
  fa: {
    dashboard: 'داشبورد',
    workers: 'گزارش کارکرد',
    operations: 'امور اجرایی',
    expenses: 'هزینه‌ها',
    accounting: 'حسابداری و مالی',
    appSubtitle: 'سامانه جامع مدیریت کارگاه و پرسنل',
    aiAssistant: 'دستیار هوشمند کارسینک',
    notifications: 'مرکز اعلان‌ها و هشدارها',
    settings: 'تنظیمات',
    userFallback: 'کاربر'
  },
  ku: {
    dashboard: 'دەشبۆرد',
    workers: 'ڕاپۆرتی کارکردن',
    operations: 'کاروباری جێبەجێکردن',
    expenses: 'خەرجییەکان',
    accounting: 'حیسابداری و دارایی',
    appSubtitle: 'سیستەمی گشتگیری بەڕێوەبردنی کارگە و کارمەندان',
    aiAssistant: 'یاریدەدەری زیرەکی کارسینک',
    notifications: 'ناوەندی ئاگادارکردنەوەکان',
    settings: 'ڕێکخستنەکان',
    userFallback: 'بەکارهێنەر'
  },
  en: {
    dashboard: 'Dashboard',
    workers: 'Reports & Attendance',
    operations: 'Operations',
    expenses: 'Expenses',
    accounting: 'Finance & Accounting',
    appSubtitle: 'Comprehensive Workshop & Workforce Management',
    aiAssistant: 'KarSync AI Assistant',
    notifications: 'Notification Center',
    settings: 'Settings',
    userFallback: 'User'
  }
};

function useSlidingLens(activeId, depsKey) {
  const containerRef = useRef(null);
  const itemRefs = useRef(new Map());
  const hasMeasuredRef = useRef(false);
  const [lens, setLens] = useState({ x: 0, y: 0, width: 0, height: 0, visible: false, animated: false });

  const setItemRef = useCallback((id) => (node) => {
    if (node) {
      itemRefs.current.set(id, node);
    } else {
      itemRefs.current.delete(id);
    }
  }, []);

  const measure = useCallback(() => {
    const container = containerRef.current;
    const activeEl = itemRefs.current.get(activeId);
    if (!container || !activeEl) return;

    const cRect = container.getBoundingClientRect();
    const iRect = activeEl.getBoundingClientRect();
    if (cRect.width === 0 || iRect.width === 0) return;

    const nextX = Math.round((iRect.left - cRect.left - container.clientLeft) * 100) / 100;
    const nextY = Math.round((iRect.top - cRect.top - container.clientTop) * 100) / 100;
    const nextW = Math.round(iRect.width * 100) / 100;
    const nextH = Math.round(iRect.height * 100) / 100;

    const wasMeasured = hasMeasuredRef.current;
    hasMeasuredRef.current = true;

    setLens((prev) => {
      if (
        prev.visible &&
        prev.x === nextX &&
        prev.y === nextY &&
        prev.width === nextW &&
        prev.height === nextH
      ) {
        return prev;
      }
      return {
        x: nextX,
        y: nextY,
        width: nextW,
        height: nextH,
        visible: true,
        animated: wasMeasured
      };
    });

    if (!wasMeasured) {
      requestAnimationFrame(() => {
        setLens((prev) => (prev.visible && !prev.animated ? { ...prev, animated: true } : prev));
      });
    }
  }, [activeId]);

  useLayoutEffect(() => {
    measure();
  }, [measure, depsKey]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let ro;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => measure());
      ro.observe(container);
      const activeEl = itemRefs.current.get(activeId);
      if (activeEl) ro.observe(activeEl);
    }

    const onResize = () => measure();
    window.addEventListener('resize', onResize);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(measure).catch(() => {});
    }

    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, [measure, activeId, depsKey]);

  return { containerRef, setItemRef, lens };
}

export function Navbar({ 
  activeTab, 
  setActiveTab, 
  theme, 
  toggleTheme, 
  onOpenBackupModal, 
  onOpenChangePasswordModal, 
  onOpenAboutModal,
  onOpenInstallModal,
  onOpenUsersModal
}) {
  const { language, formatNumber } = useLanguage();
  const langKey = language === 'fa' ? 'fa' : language === 'ku' ? 'ku' : 'en';
  const c = NAVBAR_COPY[langKey] || NAVBAR_COPY.fa;

  const { user } = useAuth();
  const { openProjectSettings, openGlobalSettings } = useProject();
  const { unreadCount } = useNotifications();
  const [isSettingsDropdownOpen, setIsSettingsDropdownOpen] = useState(false);
  const [isNotificationDropdownOpen, setIsNotificationDropdownOpen] = useState(false);

  // Global keyboard shortcut: Shift + , to open settings
  useEffect(() => {
    const handleGlobalKey = (e) => {
      if (e.shiftKey && (e.key === ',' || e.key === '<' || e.code === 'Comma')) {
        e.preventDefault();
        if (openGlobalSettings) openGlobalSettings('general');
      }
    };
    window.addEventListener('keydown', handleGlobalKey);
    return () => window.removeEventListener('keydown', handleGlobalKey);
  }, [openGlobalSettings]);

  const { hasPermission, currentUser } = usePermissions();
  const planTier = (currentUser?.plan_tier === 'premium' || user?.plan_tier === 'premium') 
    ? 'premium' 
    : (currentUser?.plan_tier || user?.plan_tier || 'basic');
  const isPremium = planTier === 'premium';

  const canViewDashboard = hasPermission('dashboard.view');
  const canViewAttendance = hasPermission('attendance.read') || hasPermission('attendance.write') || hasPermission('workers.manage');
  const canViewExpenses = hasPermission('expenses.manage');
  const canViewAccounting = hasPermission('settlement.manage') || hasPermission('accounting.manage') || hasPermission('reports.view');

  const canViewOperations = canViewExpenses || canViewAccounting;
  const rawNavItems = [
    { id: 'dashboard', label: c.dashboard, icon: DashboardNavIcon, hidden: !canViewDashboard },
    { id: 'workers', label: c.workers, icon: CalendarNavIcon, hidden: !canViewAttendance },
    { id: 'operations', label: c.operations, icon: OperationsNavIcon, hidden: !canViewOperations },
    { id: 'expenses', label: c.expenses, icon: ExpensesNavIcon, hidden: !canViewExpenses },
    { id: 'accounting', label: c.accounting, icon: AccountingNavIcon, hidden: !canViewAccounting },
  ].filter(item => !item.hidden);

  const navItems = rawNavItems.length > 0
    ? rawNavItems
    : [{ id: 'dashboard', label: c.dashboard, icon: DashboardNavIcon }];

  const resolvedActiveId =
    activeTab === 'financials' || activeTab === 'settlements'
      ? 'accounting'
      : activeTab === 'reports' || activeTab === 'calendar'
        ? 'workers'
        : activeTab;

  const lensDepsKey = `${langKey}|${navItems.map((i) => i.id).join(',')}|${isPremium}`;
  const desktopLens = useSlidingLens(resolvedActiveId, lensDepsKey);
  const mobileLens = useSlidingLens(resolvedActiveId, lensDepsKey);

  return (
    <>
      {/* Top Navbar */}
      <header className="sticky top-0 z-50 no-print transition-all duration-300">
        {/* Apple Liquid Glass Background Layer */}
        <div className="absolute inset-0 bg-white/55 dark:bg-slate-950/55 backdrop-blur-3xl backdrop-saturate-200 border-b border-slate-200/50 dark:border-white/10 shadow-[0_8px_30px_rgba(0,0,0,0.12)] dark:shadow-[0_4px_24px_0_rgba(0,0,0,0.4)] -z-10 pointer-events-none" />
        
        <div className="relative max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16 gap-2">
            
            {/* Logo & Brand */}
            <div className="flex items-center gap-2 sm:gap-2.5 flex-shrink-0">
              <div className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center flex-shrink-0">
                <img 
                  src="/karsync-icon-192.png" 
                  alt="KarSync" 
                  className="w-full h-full object-contain drop-shadow-sm transition-transform duration-200 hover:scale-105" 
                />
              </div>
              
              <div className="md:hidden lg:block">
                <h1 className="font-black text-sm sm:text-base md:text-lg leading-tight tracking-tight text-slate-900 dark:text-white flex items-center gap-1.5">
                  KarSync
                </h1>
                <p className="hidden xl:block text-[11px] text-slate-500 dark:text-slate-400 leading-none mt-0.5">
                  {c.appSubtitle}
                </p>
              </div>
            </div>

            {/* Desktop Navigation Tabs (Apple iOS 26 Liquid Glass Sliding Lens Dock) */}
            <div className="hidden md:flex flex-1 xl:flex-none items-center justify-center xl:absolute xl:left-1/2 xl:-translate-x-1/2 pointer-events-auto min-w-0">
              <nav
                ref={desktopLens.containerRef}
                className="relative flex items-center gap-1 lg:gap-1.5 ks-glass-dock-desktop p-1 lg:p-1.5 rounded-2xl"
              >
                {/* Sliding Translucent Glass Lens */}
                {desktopLens.lens.visible && (
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute top-0 left-0 z-0 rounded-xl ks-glass-lens ${
                      desktopLens.lens.animated ? 'ks-glass-lens-animated' : ''
                    }`}
                    style={{
                      transform: `translate3d(${desktopLens.lens.x}px, ${desktopLens.lens.y}px, 0)`,
                      width: `${desktopLens.lens.width}px`,
                      height: `${desktopLens.lens.height}px`
                    }}
                  />
                )}

                {navItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = resolvedActiveId === item.id;
                  return (
                    <div key={item.id} className="relative z-10 group">
                      <button
                        ref={desktopLens.setItemRef(item.id)}
                        type="button"
                        onClick={() => setActiveTab(item.id)}
                        data-tour={`nav-${item.id}`}
                        aria-label={item.label}
                        aria-current={isActive ? 'page' : undefined}
                        className={`relative p-2 lg:p-2.5 rounded-xl transition-colors duration-200 flex items-center gap-1.5 lg:gap-2 cursor-pointer active:scale-95 ${
                          isActive
                            ? 'text-sky-600 dark:text-sky-400 font-bold'
                            : 'text-slate-600/85 hover:text-slate-900 hover:bg-white/40 dark:text-slate-300/80 dark:hover:text-white dark:hover:bg-white/[0.06]'
                        }`}
                      >
                        <Icon
                          active={isActive}
                          className={`w-5 h-5 flex-shrink-0 transition-transform duration-300 ${
                            isActive
                              ? 'scale-[1.06] ks-nav-icon-glow'
                              : 'group-hover:scale-105'
                          }`}
                        />
                        
                        {/* Subtle text label on active tab */}
                        {isActive && (
                          <span className="text-xs font-bold px-0.5 lg:px-1 text-sky-700 dark:text-sky-300 animate-in fade-in zoom-in-95 duration-200 whitespace-nowrap">
                            {item.label}
                          </span>
                        )}

                        {/* Pro badge for restricted tabs on basic plan */}
                        {!isPremium && (item.id === 'expenses' || item.id === 'accounting') && (
                          <span className="px-1 lg:px-1.5 py-0.5 rounded-md text-[9px] font-black bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 uppercase tracking-wider shadow-xs flex items-center gap-0.5">
                            <Crown className="w-2.5 h-2.5" />
                            <span className="hidden lg:inline">PRO</span>
                          </span>
                        )}
                      </button>

                      {/* Micro-Tooltip (Hover when not active) */}
                      {!isActive && (
                        <div className="absolute top-full left-1/2 -translate-x-1/2 mt-2 px-2.5 py-1 bg-slate-900/90 backdrop-blur-md text-white text-[11px] font-semibold rounded-lg shadow-xl opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity whitespace-nowrap z-50">
                          {item.label}
                          <div className="absolute -top-1 left-1/2 -translate-x-1/2 border-solid border-b-slate-900/90 border-b-4 border-x-transparent border-x-4 border-t-0" />
                        </div>
                      )}
                    </div>
                  );
                })}
              </nav>
            </div>

            {/* Right Controls: Compact ProjectSwitcher + AI Assistant + Notification Bell + Settings Dropdown Trigger */}
            <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0 relative">
              <div data-tour="project-switcher" className="inline-flex">
                <ProjectSwitcher />
              </div>

              {/* Global KarSync AI Assistant Button */}
              <button
                type="button"
                onClick={() => {
                  setIsNotificationDropdownOpen(false);
                  setIsSettingsDropdownOpen(false);
                  window.dispatchEvent(new CustomEvent('karsync-open-ai-assistant'));
                }}
                title={c.aiAssistant}
                aria-label={c.aiAssistant}
                className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-2xl border border-indigo-400/40 dark:border-indigo-400/25 bg-gradient-to-tr from-indigo-500/15 via-purple-500/15 to-sky-500/15 hover:from-indigo-600 hover:via-purple-600 hover:to-sky-500 text-indigo-600 dark:text-indigo-300 hover:text-white backdrop-blur-md shadow-xs hover:shadow-md hover:shadow-indigo-500/25 transition-all duration-200 flex items-center justify-center group hover:scale-105 active:scale-95 cursor-pointer"
              >
                <Sparkles className="w-4.5 h-4.5 sm:w-5 sm:h-5 transition-transform group-hover:rotate-12" />
              </button>

              {/* Notification Center Bell Button */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setIsNotificationDropdownOpen((prev) => !prev);
                    setIsSettingsDropdownOpen(false);
                  }}
                  title={c.notifications}
                  aria-label={c.notifications}
                  className={`relative w-9 h-9 sm:w-10 sm:h-10 rounded-2xl border transition-all shadow-xs flex items-center justify-center group hover:scale-105 active:scale-95 ${
                    isNotificationDropdownOpen
                      ? 'ring-2 ring-sky-500 shadow-md border-transparent bg-sky-500/10 text-sky-600 dark:text-sky-400'
                      : 'bg-white/50 hover:bg-white/80 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] border-white/60 dark:border-white/10 backdrop-blur-md text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <Bell className={`w-4.5 h-4.5 sm:w-5 sm:h-5 transition-transform ${unreadCount > 0 ? 'group-hover:rotate-12' : ''}`} />

                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -end-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 border-2 border-white dark:border-slate-900 text-[10px] font-black text-white flex items-center justify-center leading-none shadow-xs">
                      {formatNumber(unreadCount > 9 ? '9+' : unreadCount)}
                    </span>
                  )}
                </button>

                <NotificationDropdown
                  isOpen={isNotificationDropdownOpen}
                  onClose={() => setIsNotificationDropdownOpen(false)}
                  onOpenNotificationSettings={() => {
                    setIsNotificationDropdownOpen(false);
                    if (openGlobalSettings) openGlobalSettings('notifications');
                  }}
                />
              </div>

              {/* User Avatar & Settings Trigger Button */}
              <div className="relative">
                <button
                  type="button"
                  data-tour="settings-sync"
                  onClick={() => {
                    setIsSettingsDropdownOpen((prev) => !prev);
                    setIsNotificationDropdownOpen(false);
                  }}
                  title={user?.name || c.settings}
                  aria-label={user?.name || c.settings}
                  className={`relative p-0.5 sm:p-1 rounded-2xl border transition-all shadow-xs flex items-center justify-center group hover:scale-105 active:scale-95 ${
                    isSettingsDropdownOpen
                      ? 'ring-2 ring-sky-500 shadow-md border-transparent'
                      : 'bg-white/50 hover:bg-white/80 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] border-white/60 dark:border-white/10 backdrop-blur-md'
                  }`}
                >
                  {user?.avatar || user?.photo || user?.supabaseUser?.user_metadata?.avatar_url ? (
                    <img 
                      src={user.avatar || user.photo || user.supabaseUser?.user_metadata?.avatar_url} 
                      alt={user?.name || c.userFallback} 
                      className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl object-cover shadow-xs border border-white/40 dark:border-white/10" 
                    />
                  ) : (
                    <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-tr from-sky-500 to-indigo-600 text-white font-black text-xs sm:text-sm flex items-center justify-center shadow-xs">
                      {user?.name ? user.name.slice(0, 2).toUpperCase() : 'AZ'}
                    </div>
                  )}
                  {/* Active Online / Synced indicator badge */}
                  <span className="absolute bottom-0 end-0 w-2.5 h-2.5 bg-emerald-500 border-2 border-white dark:border-slate-900 rounded-full shadow-2xs" />
                </button>

                {/* Sleek Liquid Glass Settings Dropdown */}
                <SettingsDropdown
                  isOpen={isSettingsDropdownOpen}
                  onClose={() => setIsSettingsDropdownOpen(false)}
                  theme={theme}
                  toggleTheme={toggleTheme}
                  onOpenGlobalSettings={openGlobalSettings}
                  onOpenAboutModal={onOpenAboutModal}
                  onOpenInstallModal={onOpenInstallModal}
                />
              </div>
            </div>

          </div>
        </div>
      </header>

      {/* Floating Bottom Navigation Bar for Mobile (Apple iOS 26 Liquid Glass Dock) */}
      <nav className="md:hidden fixed bottom-3 inset-x-3 max-w-md mx-auto z-40 no-print">
        <div
          ref={mobileLens.containerRef}
          className="relative ks-glass-dock rounded-[26px] p-1.5 flex items-center justify-between gap-1"
        >
          {/* Sliding Translucent Glass Lens */}
          {mobileLens.lens.visible && (
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute top-0 left-0 z-0 rounded-[20px] ks-glass-lens ${
                mobileLens.lens.animated ? 'ks-glass-lens-animated' : ''
              }`}
              style={{
                transform: `translate3d(${mobileLens.lens.x}px, ${mobileLens.lens.y}px, 0)`,
                width: `${mobileLens.lens.width}px`,
                height: `${mobileLens.lens.height}px`
              }}
            />
          )}

          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = resolvedActiveId === item.id;
            return (
              <button
                key={item.id}
                ref={mobileLens.setItemRef(item.id)}
                type="button"
                onClick={() => setActiveTab(item.id)}
                data-tour={`mobile-nav-${item.id}`}
                aria-label={item.label}
                aria-current={isActive ? 'page' : undefined}
                title={item.label}
                className={`relative z-10 flex-1 flex items-center justify-center py-2.5 rounded-[20px] transition-colors duration-200 cursor-pointer active:scale-95 ${
                  isActive
                    ? 'text-sky-600 dark:text-sky-400'
                    : 'text-slate-600/80 hover:text-slate-900 dark:text-slate-300/75 dark:hover:text-white'
                }`}
              >
                <Icon
                  active={isActive}
                  className={`w-[22px] h-[22px] sm:w-6 sm:h-6 flex-shrink-0 transition-transform duration-300 ${
                    isActive ? 'scale-[1.06] ks-nav-icon-glow' : ''
                  }`}
                />
                {!isPremium && (item.id === 'expenses' || item.id === 'accounting') && (
                  <span className="absolute -top-0.5 -end-0.5 px-1 py-0.5 rounded text-[8px] font-black bg-amber-400 text-slate-950 uppercase shadow-xs">
                    PRO
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
