import { runEmergencyCleanup } from "./db/migration_fix.js";
import React, { useState, useEffect, useCallback, useTransition, lazy, Suspense } from 'react';
import { LanguageProvider, useLanguage } from './i18n/LanguageContext';
import { AuthProvider, useAuth, RBACProvider, usePermissions } from './context/AuthContext';
import { ProjectProvider, useProject } from './context/ProjectContext';
import { db, seedInitialDataIfEmpty, reconcileSettlementEpochs, migrateClosedTransactionsToCashBox } from './db/db';
import { useLiveQuery } from 'dexie-react-hooks';
import { Navbar } from './components/Navbar';
import { FloatingActionButton } from './components/FloatingActionButton';
import { checkAndRunAutoBackup } from './db/backup';
import { performSyncUnified, getSyncConfig } from './services/syncService';
import { initRealtimeSync, pushLogsLive, pushPaymentsLive, pushAllExpensesToCloud } from './services/realtimeSync';
import { ErrorBoundary } from './components/ErrorBoundary';
import { autoBackfillAllVouchers } from './services/voucherNumberService';
import { NotificationProvider } from './context/NotificationContext';
import { ToastContainer } from './components/ToastContainer';
import { LockScreenModal } from './components/LockScreenModal';
import { isSuperAdminRoute } from './services/superAdminService';
import { ShieldAlert, ExternalLink } from 'lucide-react';

const lazyNamed = (importer, exportName) =>
  lazy(() => importer().then((m) => ({ default: m[exportName] })));

// Reusable dynamic import loaders for primary views (shared between React.lazy and background prefetcher)
const loadDashboardView = () => import('./components/DashboardView');
const loadCounterpartiesView = () => import('./components/CounterpartiesView');
const loadCalendarReportsView = () => import('./components/CalendarReportsView');
const loadExpensesView = () => import('./components/ExpensesView');
const loadFinanceAndAccountingView = () => import('./components/FinanceAndAccountingView');
const loadOperationsView = () => import('./components/OperationsView');
const loadPremiumUpgradeLockScreen = () => import('./components/common/PremiumUpgradeLockScreen');

const prefetchedLoaders = new WeakSet();
const prefetchLoader = (loader) => {
  if (!loader || prefetchedLoaders.has(loader)) return Promise.resolve();
  prefetchedLoaders.add(loader);
  return Promise.resolve()
    .then(loader)
    .catch(() => {
      // Allow clean retry on subsequent hover/click if offline or transient network error
      prefetchedLoaders.delete(loader);
    });
};

const preloadTabChunk = (tabId, isPremium) => {
  if (tabId === 'dashboard') return prefetchLoader(loadDashboardView);
  if (tabId === 'workers' || tabId === 'reports' || tabId === 'calendar') return prefetchLoader(loadCalendarReportsView);
  if (tabId === 'operations') return prefetchLoader(loadOperationsView);
  if (tabId === 'counterparties') return prefetchLoader(loadCounterpartiesView);
  if (tabId === 'expenses') return prefetchLoader(isPremium ? loadExpensesView : loadPremiumUpgradeLockScreen);
  if (tabId === 'accounting' || tabId === 'financials' || tabId === 'settlements') {
    return prefetchLoader(isPremium ? loadFinanceAndAccountingView : loadPremiumUpgradeLockScreen);
  }
  return Promise.resolve();
};

// Lazy-loaded primary views & portals
const DashboardView = lazyNamed(loadDashboardView, 'DashboardView');
const CounterpartiesView = lazyNamed(loadCounterpartiesView, 'CounterpartiesView');
const CalendarReportsView = lazyNamed(loadCalendarReportsView, 'CalendarReportsView');
const ExpensesView = lazyNamed(loadExpensesView, 'ExpensesView');
const FinanceAndAccountingView = lazyNamed(loadFinanceAndAccountingView, 'FinanceAndAccountingView');
const OperationsView = lazy(loadOperationsView);
const LoginView = lazyNamed(() => import('./components/LoginView'), 'LoginView');
const WorkerViewPortal = lazyNamed(() => import('./components/WorkerViewPortal'), 'WorkerViewPortal');
const WorkerLinkLoginScreen = lazyNamed(() => import('./components/WorkerLinkLoginScreen'), 'WorkerLinkLoginScreen');
const SuperAdminPortal = lazyNamed(() => import('./components/admin/SuperAdminPortal'), 'SuperAdminPortal');
const PremiumUpgradeLockScreen = lazyNamed(loadPremiumUpgradeLockScreen, 'PremiumUpgradeLockScreen');

// Lazy-loaded modals & overlays (only downloaded when opened)
const AddExpenseModal = lazyNamed(() => import('./components/AddExpenseModal'), 'AddExpenseModal');
const SettlementModal = lazyNamed(() => import('./components/SettlementModal'), 'SettlementModal');
const DailyLoggingModal = lazyNamed(() => import('./components/DailyLoggingModal'), 'DailyLoggingModal');
const BackupModal = lazyNamed(() => import('./components/BackupModal'), 'BackupModal');
const ChangePasswordModal = lazyNamed(() => import('./components/ChangePasswordModal'), 'ChangePasswordModal');
const AboutModal = lazyNamed(() => import('./components/AboutModal'), 'AboutModal');
const WorkersModal = lazyNamed(() => import('./components/WorkersModal'), 'WorkersModal');
const AddWorkerModal = lazyNamed(() => import('./components/AddWorkerModal'), 'AddWorkerModal');
const CounterpartiesModal = lazyNamed(() => import('./components/CounterpartiesModal'), 'CounterpartiesModal');
const OnboardingModal = lazyNamed(() => import('./components/OnboardingModal'), 'OnboardingModal');
const NewProjectModal = lazyNamed(() => import('./components/NewProjectModal'), 'NewProjectModal');
const ProjectSettingsModal = lazyNamed(() => import('./components/ProjectSettingsModal'), 'ProjectSettingsModal');
const WorkerProfileModal = lazyNamed(() => import('./components/WorkerProfileModal'), 'WorkerProfileModal');
const GlobalSettingsModal = lazy(() => import('./components/GlobalSettingsModal'));
const InstallPwaModal = lazyNamed(() => import('./components/InstallPwaModal'), 'InstallPwaModal');
const ProductTour = lazyNamed(() => import('./components/ProductTour'), 'ProductTour');
const FloatingSetupChecklist = lazyNamed(() => import('./components/FloatingSetupChecklist'), 'FloatingSetupChecklist');
const SubsidiarySearchModal = lazyNamed(() => import('./components/accounting/SubsidiarySearchModal'), 'SubsidiarySearchModal');
const AccountSubsidiaryLedgerModal = lazyNamed(() => import('./components/accounting/AccountSubsidiaryLedgerModal'), 'AccountSubsidiaryLedgerModal');
const VoucherDetailModal = lazyNamed(() => import('./components/accounting/VoucherDetailModal'), 'VoucherDetailModal');
const AttendanceAiAssistantModal = lazy(() => import('./components/AttendanceAiAssistantModal'));

function ViewFallback({ fullscreen = false }) {
  return (
    <div
      className={
        fullscreen
          ? 'min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center'
          : 'min-h-[45vh] flex items-center justify-center'
      }
    >
      <div className="w-8 h-8 rounded-full border-2 border-primary/25 border-t-primary animate-spin" />
    </div>
  );
}

function AppContent() {
  const { user, isAdmin, isWorker, isScreenLocked, onboardingCompleted, linkLogin, retryLinkLogin, dismissLinkLogin, logout } = useAuth();
  const { hasPermission, currentUser } = usePermissions();
  const { language, numberFormat } = useLanguage();
  const planTier = (currentUser?.plan_tier === 'premium' || user?.plan_tier === 'premium') 
    ? 'premium' 
    : (currentUser?.plan_tier || user?.plan_tier || 'basic');
  const isPremium = planTier === 'premium';
  const { 
    currentProject,
    profileWorkerId, 
    closeWorkerProfile,
    isNewProjectModalOpen,
    isProjectSettingsModalOpen,
    isGlobalSettingsOpen,
    globalSettingsTab,
    openGlobalSettings,
    closeGlobalSettings
  } = useProject();

  const canViewDashboard = hasPermission('dashboard.view');
  const canViewAttendance = hasPermission('attendance.read') || hasPermission('attendance.write') || hasPermission('workers.manage');
  const canViewExpenses = hasPermission('expenses.manage');
  const canViewAccounting = hasPermission('settlement.manage') || hasPermission('accounting.manage') || hasPermission('reports.view');

  const isTabPermitted = (tabId) => {
    if (tabId === 'dashboard') return canViewDashboard;
    if (tabId === 'workers' || tabId === 'reports' || tabId === 'calendar') return canViewAttendance;
    if (tabId === 'expenses') return canViewExpenses;
    if (tabId === 'accounting' || tabId === 'financials' || tabId === 'settlements') return canViewAccounting;
    if (tabId === 'counterparties') return hasPermission('accounting.manage') || hasPermission('settlement.manage');
    if (tabId === 'operations') return canViewExpenses || canViewAccounting;
    return true;
  };

  const getFirstPermittedTab = () => {
    if (canViewDashboard) return 'dashboard';
    if (canViewAttendance) return 'workers';
    if (canViewExpenses) return 'expenses';
    if (canViewAccounting) return 'accounting';
    return 'dashboard';
  };

  const [activeTab, setActiveTabImmediate] = useState('dashboard');
  const [renderedTab, setRenderedTab] = useState('dashboard');
  const [isTabPending, startTabTransition] = useTransition();

  const handlePrefetchTab = useCallback(
    (tabId) => {
      preloadTabChunk(tabId, isPremium);
    },
    [isPremium]
  );

  const setActiveTab = useCallback(
    (nextTab) => {
      setActiveTabImmediate(nextTab);
      preloadTabChunk(nextTab, isPremium);
      startTabTransition(() => {
        setRenderedTab(nextTab);
      });
    },
    [isPremium]
  );

  // Warm all permitted primary tab chunks in the background right after first paint
  // so first-time tab switching is instantaneous with zero loading spinner.
  useEffect(() => {
    if (!user || isWorker || isScreenLocked) return;
    if (typeof navigator !== 'undefined' && navigator.connection?.saveData) return;

    const queue = [];
    if (canViewDashboard) queue.push('dashboard');
    if (canViewAttendance) queue.push('workers');
    if (canViewExpenses || canViewAccounting) queue.push('operations');
    if (canViewExpenses) queue.push('expenses');
    if (canViewAccounting) queue.push('accounting');

    let cancelled = false;
    const handles = [];
    const scheduleIdle =
      typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function'
        ? (cb) => {
            const id = window.requestIdleCallback(cb, { timeout: 1200 });
            handles.push(() => window.cancelIdleCallback(id));
          }
        : (cb) => {
            const id = window.setTimeout(cb, 120);
            handles.push(() => window.clearTimeout(id));
          };

    const runNext = (idx) => {
      if (cancelled || idx >= queue.length) return;
      scheduleIdle(() => {
        if (cancelled) return;
        preloadTabChunk(queue[idx], isPremium).finally(() => {
          if (cancelled) return;
          const nextTimer = window.setTimeout(() => runNext(idx + 1), 160);
          handles.push(() => window.clearTimeout(nextTimer));
        });
      });
    };

    const bootTimer = window.setTimeout(() => runNext(0), 400);
    handles.push(() => window.clearTimeout(bootTimer));

    return () => {
      cancelled = true;
      handles.forEach((cancel) => cancel());
    };
  }, [user?.id, isWorker, isScreenLocked, isPremium, canViewDashboard, canViewAttendance, canViewExpenses, canViewAccounting]);

  // Auto-redirect activeTab if current user does not have permission for it
  useEffect(() => {
    if (!user || isWorker) return;
    if (!isTabPermitted(activeTab)) {
      setActiveTab(getFirstPermittedTab());
    }
  }, [user?.id, user?.role, canViewDashboard, canViewAttendance, canViewExpenses, canViewAccounting, activeTab, isWorker, setActiveTab]);

  useEffect(() => {
    const handleNavigate = (e) => {
      const targetTab = e.detail?.tab;
      if (targetTab && isTabPermitted(targetTab)) {
        setActiveTab(targetTab);
      }
    };
    window.addEventListener('navigateApp', handleNavigate);
    return () => window.removeEventListener('navigateApp', handleNavigate);
  }, [canViewDashboard, canViewAttendance, canViewExpenses, canViewAccounting]);

  // Open a specific attendance day (e.g. from the audit log "eye" button):
  // Personnel hub > "گزارش کارکرد" > calendar, with that day's modal open.
  // Passed down as a prop (not a second event) so it can't be lost before the views mount.
  const [personnelNav, setPersonnelNav] = useState(null);
  useEffect(() => {
    const handleOpenAttendanceDay = (e) => {
      const date = e.detail?.date;
      if (!date || !canViewAttendance) return;
      setActiveTab('workers');
      setPersonnelNav({ subTab: 'calendar', date, nonce: Date.now() });
    };
    window.addEventListener('karsync-open-attendance-day', handleOpenAttendanceDay);
    return () => window.removeEventListener('karsync-open-attendance-day', handleOpenAttendanceDay);
  }, [canViewAttendance]);
  const [isLoggingModalOpen, setIsLoggingModalOpen] = useState(false);
  const [isSettlementModalOpen, setIsSettlementModalOpen] = useState(false);
  const [settlementWorker, setSettlementWorker] = useState(null);
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [expenseToEdit, setExpenseToEdit] = useState(null);
  const [isBackupModalOpen, setIsBackupModalOpen] = useState(false);
  const [isChangePasswordModalOpen, setIsChangePasswordModalOpen] = useState(false);
  const [isAboutModalOpen, setIsAboutModalOpen] = useState(false);
  const [isInstallModalOpen, setIsInstallModalOpen] = useState(false);
  const [isWorkersModalOpen, setIsWorkersModalOpen] = useState(false);
  const [isAddWorkerModalOpen, setIsAddWorkerModalOpen] = useState(false);
  const [isCounterpartiesModalOpen, setIsCounterpartiesModalOpen] = useState(false);
  const [loggingModalDate, setLoggingModalDate] = useState(null);
  const [isSubsidiarySearchOpen, setIsSubsidiarySearchOpen] = useState(false);
  const [selectedLedgerEntity, setSelectedLedgerEntity] = useState(null);
  const [isVoucherModalOpen, setIsVoucherModalOpen] = useState(false);
  const [selectedVoucherForModal, setSelectedVoucherForModal] = useState(null);
  const [selectedVoucherNumberForModal, setSelectedVoucherNumberForModal] = useState(null);
  const [isAiAssistantOpen, setIsAiAssistantOpen] = useState(false);

  // Global listeners for Workers, Counterparties, Daily Logging & AI Assistant modals
  useEffect(() => {
    const handleOpenWorkers = () => {
      if (hasPermission('workers.manage')) setIsWorkersModalOpen(true);
    };
    const handleOpenAddWorker = () => {
      if (hasPermission('workers.manage')) setIsAddWorkerModalOpen(true);
    };
    const handleOpenCounterparties = () => {
      if (hasPermission('accounting.manage') || hasPermission('settlement.manage')) setIsCounterpartiesModalOpen(true);
    };
    const handleOpenDailyLoggingEvent = (e) => {
      if (!hasPermission('attendance.write')) return;
      setLoggingModalDate(e.detail?.date || null);
      setIsLoggingModalOpen(true);
    };
    const handleOpenAiAssistant = () => {
      setIsAiAssistantOpen(true);
    };
    window.addEventListener('karsync-open-workers-modal', handleOpenWorkers);
    window.addEventListener('karsync-open-new-worker', handleOpenAddWorker);
    window.addEventListener('karsync-open-counterparties-modal', handleOpenCounterparties);
    window.addEventListener('karsync-open-daily-logging', handleOpenDailyLoggingEvent);
    window.addEventListener('karsync-open-ai-assistant', handleOpenAiAssistant);
    return () => {
      window.removeEventListener('karsync-open-workers-modal', handleOpenWorkers);
      window.removeEventListener('karsync-open-new-worker', handleOpenAddWorker);
      window.removeEventListener('karsync-open-counterparties-modal', handleOpenCounterparties);
      window.removeEventListener('karsync-open-daily-logging', handleOpenDailyLoggingEvent);
      window.removeEventListener('karsync-open-ai-assistant', handleOpenAiAssistant);
    };
  }, [hasPermission]);

  // Global listeners for Subsidiary Search and Ledger
  useEffect(() => {
    const handleOpenSearch = () => {
      if (canViewAccounting) setIsSubsidiarySearchOpen(true);
    };
    const handleOpenLedger = (e) => {
      if (e.detail && canViewAccounting) {
        setSelectedLedgerEntity(e.detail);
      }
    };
    const handleOpenVoucher = (e) => {
      setSelectedVoucherForModal(e.detail?.item || e.detail?.voucher || null);
      setSelectedVoucherNumberForModal(e.detail?.voucherNumber || null);
      setIsVoucherModalOpen(true);
    };
    const handleOpenExpenseModal = (e) => {
      setExpenseToEdit(e.detail?.expense || null);
      setIsExpenseModalOpen(true);
    };
    window.addEventListener('karsync-open-subsidiary-search', handleOpenSearch);
    window.addEventListener('karsync-open-subsidiary-ledger', handleOpenLedger);
    window.addEventListener('karsync-open-voucher', handleOpenVoucher);
    window.addEventListener('karsync-open-expense-modal', handleOpenExpenseModal);
    return () => {
      window.removeEventListener('karsync-open-subsidiary-search', handleOpenSearch);
      window.removeEventListener('karsync-open-subsidiary-ledger', handleOpenLedger);
      window.removeEventListener('karsync-open-voucher', handleOpenVoucher);
      window.removeEventListener('karsync-open-expense-modal', handleOpenExpenseModal);
    };
  }, [canViewAccounting]);

  // Catch PWA beforeinstallprompt event globally
  useEffect(() => {
    const handleBeforeInstall = (e) => {
      e.preventDefault();
      window.karsyncDeferredInstallPrompt = e;
      window.dispatchEvent(new CustomEvent('karsync-install-ready'));
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
  }, []);

  // Product Tour State & Global Listeners (Only triggered for brand-new users after OnboardingModal or manually via settings)
  const [isProductTourOpen, setIsProductTourOpen] = useState(false);
  useEffect(() => {
    const handleStartTour = () => setIsProductTourOpen(true);
    window.addEventListener('karsync-start-tour', handleStartTour);
    return () => window.removeEventListener('karsync-start-tour', handleStartTour);
  }, []);

  // Live queries only subscribed when quick SettlementModal is open (prevents root re-renders on every DB write)
  const allWorkers = useLiveQuery(() => (isSettlementModalOpen ? db.workers.toArray() : []), [isSettlementModalOpen]) || [];
  const allGroups = useLiveQuery(() => (isSettlementModalOpen ? db.groups.toArray() : []), [isSettlementModalOpen]) || [];
  const allLogs = useLiveQuery(() => (isSettlementModalOpen ? db.attendanceLogs.toArray() : []), [isSettlementModalOpen]) || [];
  const allPayments = useLiveQuery(() => (isSettlementModalOpen ? db.payments.toArray() : []), [isSettlementModalOpen]) || [];

  const handleOpenLoggingModal = (dateStr) => {
    if (!hasPermission('attendance.write')) return;
    const safeDate = typeof dateStr === 'string' && dateStr.trim() ? dateStr : null;
    setLoggingModalDate(safeDate);
    setIsLoggingModalOpen(true);
  };

  // Theme Management: 'light' or 'dark'
  const [theme, setTheme] = useState(() => {
    const saved = localStorage.getItem('workshop_theme') || localStorage.getItem('karsync_theme') || localStorage.getItem('theme');
    if (saved) return saved;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });

  useEffect(() => {
    localStorage.setItem('workshop_theme', theme);
    localStorage.setItem('karsync_theme', theme);
    localStorage.setItem('theme', theme);
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    if (db?.settings) {
      db.settings.put({ key: 'theme', value: theme }).catch(() => {});
    }
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  // Auto-sync listener when device reconnects to internet
  useEffect(() => {
    const handleOnline = () => {
      const cfg = getSyncConfig();
      if (cfg.serverUrl && cfg.autoSync) {
        performSyncUnified().catch(() => {});
      }
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, []);

  // Cloud sync / seeding is for signed-in admins only. A worker opened through a personal
  // link must NEVER run it: that device is read-only and must not push anything to the cloud.
  const syncEnabled = !!user && !isWorker;
  useEffect(() => {
    if (!syncEnabled) return;
    // Seed initial demo data if database is newly initialized
    seedInitialDataIfEmpty().then(async () => {
      // Migrate all closed past transactions (settlements, advances, paid expenses) to the cash box
      const migRes = await migrateClosedTransactionsToCashBox();
      if (migRes?.updatedPaymentsCount > 0 && navigator.onLine) {
        pushPaymentsLive().catch(() => {});
      }
      if (migRes?.updatedExpensesCount > 0 && navigator.onLine) {
        pushAllExpensesToCloud().catch(() => {});
      }

      const res = await reconcileSettlementEpochs();
      if (res?.totalLogsUpdated?.length && navigator.onLine) {
        pushLogsLive(res.totalLogsUpdated).catch(() => {});
      }
      if (res?.totalAdvancesUpdated?.length && navigator.onLine) {
        pushPaymentsLive().catch(() => {});
      }

      // Auto-backfill any legacy financial transactions with standard vouchers
      await autoBackfillAllVouchers();
    });
    // Start automatic Real-Time Supabase Sync
    runEmergencyCleanup();
    initRealtimeSync();

    // Check and trigger scheduled auto-backup in background
    const backupTimer = setTimeout(() => {
      checkAndRunAutoBackup().catch((e) => console.warn('Auto-backup check error:', e));
    }, 6000);

    return () => clearTimeout(backupTimer);
  }, [syncEnabled]);

  // Desktop Global Keyboard Shortcuts
  useEffect(() => {
    if (!user || isWorker || isScreenLocked) return;

    const handleKeyDown = (e) => {
      // 1. Settings shortcut (Shift+,)
      if (e.shiftKey && (e.key === ',' || e.key === '<' || e.code === 'Comma')) {
        e.preventDefault();
        openGlobalSettings('general');
        return;
      }

      // Check if user is typing in an input/textarea
      const target = e.target;
      const isInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);

      // 2. Shortcuts help (? or Shift+/)
      if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        if (!isInput) {
          e.preventDefault();
          openGlobalSettings('shortcuts');
          return;
        }
      }

      if (isInput) return;

      // Ignore if other control modifiers are active (like Alt or Ctrl/Meta)
      if (e.ctrlKey || e.altKey || e.metaKey) return;

      // Tab navigation numbers: 1 to 4 (without Shift)
      if (!e.shiftKey) {
        if (e.key === '1') {
          e.preventDefault();
          if (canViewDashboard) setActiveTab('dashboard');
          return;
        }
        if (e.key === '2') {
          e.preventDefault();
          if (canViewAttendance) setActiveTab('workers');
          return;
        }
        if (e.key === '3') {
          e.preventDefault();
          if (canViewExpenses) setActiveTab('expenses');
          return;
        }
        if (e.key === '4') {
          e.preventDefault();
          if (canViewAccounting) setActiveTab('accounting');
          return;
        }
      }

      const keyUpper = e.key.toUpperCase();

      // Quick Actions
      if (keyUpper === 'D' || (e.shiftKey && (keyUpper === 'D' || e.code === 'KeyD'))) {
        if (!hasPermission('attendance.write')) return;
        e.preventDefault();
        handleOpenLoggingModal();
        return;
      }

      if (keyUpper === 'L' || (e.shiftKey && (keyUpper === 'L' || e.code === 'KeyL'))) {
        if (!hasPermission('users.manage')) return;
        e.preventDefault();
        openGlobalSettings('users');
        setTimeout(() => {
          window.dispatchEvent(new CustomEvent('karsync-open-audit-logs'));
        }, 50);
        return;
      }

      if (keyUpper === 'E' || (e.shiftKey && (keyUpper === 'E' || e.code === 'KeyE'))) {
        if (!hasPermission('expenses.manage')) return;
        e.preventDefault();
        setIsExpenseModalOpen(true);
        return;
      }

      if (keyUpper === 'S' || (e.shiftKey && (keyUpper === 'S' || e.code === 'KeyS'))) {
        if (!hasPermission('settlement.manage')) return;
        e.preventDefault();
        setIsSettlementModalOpen(true);
        return;
      }

      if (keyUpper === 'W' || (e.shiftKey && (keyUpper === 'W' || e.code === 'KeyW'))) {
        if (!hasPermission('workers.manage')) return;
        e.preventDefault();
        setIsAddWorkerModalOpen(true);
        return;
      }

      if (e.shiftKey && (keyUpper === 'P' || e.code === 'KeyP')) {
        if (!hasPermission('workers.manage')) return;
        e.preventDefault();
        setIsWorkersModalOpen(true);
        return;
      }

      // Shift + O: Directly open Projects & Sections Settings
      if (e.shiftKey && (keyUpper === 'O' || e.code === 'KeyO')) {
        if (!hasPermission('users.manage')) return;
        e.preventDefault();
        openGlobalSettings('projects');
        return;
      }

      if (keyUpper === 'P') {
        if (!hasPermission('users.manage')) return;
        e.preventDefault();
        openGlobalSettings('projects');
        return;
      }

      if (e.shiftKey && (keyUpper === 'T' || e.code === 'KeyT')) {
        if (!hasPermission('tasks.manage') || !canViewDashboard) return;
        e.preventDefault();
        setActiveTab('dashboard');
        setTimeout(() => {
          window.dispatchEvent(new CustomEvent('karsync-open-tasks'));
        }, 50);
        return;
      }

      if (e.shiftKey && (keyUpper === 'M' || e.code === 'KeyM')) {
        if (!canViewAccounting) return;
        e.preventDefault();
        setIsSubsidiarySearchOpen((prev) => !prev);
        return;
      }

      if (e.shiftKey && (keyUpper === 'C' || e.code === 'KeyC')) {
        if (!hasPermission('accounting.manage') && !hasPermission('settlement.manage')) return;
        e.preventDefault();
        setIsCounterpartiesModalOpen(true);
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [user, isWorker, isScreenLocked, openGlobalSettings, canViewDashboard, canViewAttendance, canViewExpenses, canViewAccounting, hasPermission]);

  // 0. Personal link / QR code in progress (or failed): never flash the login page
  if (linkLogin && linkLogin.status !== 'idle') {
    return (
      <Suspense fallback={<ViewFallback fullscreen />}>
        <WorkerLinkLoginScreen
          status={linkLogin.status}
          error={linkLogin.error}
          detail={linkLogin.detail}
          onRetry={retryLinkLogin}
          onDismiss={dismissLinkLogin}
        />
      </Suspense>
    );
  }

  // 1. If not authenticated, render Login Screen
  if (!user) {
    return (
      <Suspense fallback={<ViewFallback fullscreen />}>
        <LoginView theme={theme} toggleTheme={toggleTheme} />
      </Suspense>
    );
  }

  // 1.5. Hard Screen Lock Gate: block ALL dashboard/portal DOM & data until password is verified
  if (isScreenLocked) {
    return <LockScreenModal />;
  }

  // 2. If logged in as Worker, render Dedicated Read-Only Worker Portal
  if (isWorker) {
    return (
      <Suspense fallback={<ViewFallback fullscreen />}>
        <WorkerViewPortal theme={theme} toggleTheme={toggleTheme} />
      </Suspense>
    );
  }

  // 3. If Admin/Staff, render Full Workshop Management Application
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col transition-colors duration-200 pb-16 md:pb-0 overflow-x-clip">
      
      {/* SaaS First-time Onboarding Wizard */}
      {isAdmin && !onboardingCompleted && (
        <Suspense fallback={null}>
          <OnboardingModal />
        </Suspense>
      )}

      {/* Top Navigation */}
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onPrefetchTab={handlePrefetchTab}
        theme={theme}
        toggleTheme={toggleTheme}
        onOpenBackupModal={() => setIsBackupModalOpen(true)}
        onOpenChangePasswordModal={() => setIsChangePasswordModalOpen(true)}
        onOpenAboutModal={() => setIsAboutModalOpen(true)}
        onOpenInstallModal={() => setIsInstallModalOpen(true)}
      />

      {/* Non-blocking micro progress bar only if a tab chunk is still streaming on a slow connection */}
      {isTabPending && (
        <div
          aria-hidden="true"
          className="fixed top-16 inset-x-0 z-50 h-[2.5px] bg-gradient-to-r from-sky-400 via-sky-500 to-indigo-500 animate-pulse pointer-events-none"
        />
      )}

      {/* Main Content View */}
      <main
        key={numberFormat}
        className={`flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-6 transition-opacity duration-150 ${
          isTabPending ? 'opacity-85' : 'opacity-100'
        }`}
      >
        <Suspense fallback={<ViewFallback />}>
          {renderedTab === 'dashboard' && canViewDashboard && (
            <DashboardView
              onOpenLoggingModal={handleOpenLoggingModal}
              setActiveTab={setActiveTab}
            />
          )}

          {(renderedTab === 'workers' || renderedTab === 'reports' || renderedTab === 'calendar') && canViewAttendance && (
            <CalendarReportsView
              onOpenLoggingModal={handleOpenLoggingModal}
              navTarget={personnelNav}
              onNavConsumed={() => setPersonnelNav(null)}
            />
          )}

          {renderedTab === 'operations' && (canViewExpenses || canViewAccounting) && (
            <OperationsView />
          )}

          {renderedTab === 'counterparties' && canViewAccounting && (
            <CounterpartiesView />
          )}

          {renderedTab === 'expenses' && canViewExpenses && (
            isPremium ? (
              <ExpensesView />
            ) : (
              <PremiumUpgradeLockScreen tab="expenses" onBack={() => setActiveTab('dashboard')} />
            )
          )}

          {(renderedTab === 'accounting' || renderedTab === 'financials' || renderedTab === 'settlements') && canViewAccounting && (
            isPremium ? (
              <FinanceAndAccountingView initialSubTab="payroll" />
            ) : (
              <PremiumUpgradeLockScreen tab="accounting" onBack={() => setActiveTab('dashboard')} />
            )
          )}
        </Suspense>
      </main>

      {/* Persistent Multi-Action Floating Action Button (FAB) */}
      <FloatingActionButton
        onOpenDailyLogging={() => {
          if (hasPermission('attendance.write')) setIsLoggingModalOpen(true);
        }}
        onOpenSettlement={() => {
          if (hasPermission('settlement.manage')) setIsSettlementModalOpen(true);
        }}
        onOpenExpense={() => {
          if (hasPermission('expenses.manage')) setIsExpenseModalOpen(true);
        }}
        onClick={() => {
          if (hasPermission('attendance.write')) setIsLoggingModalOpen(true);
        }}
      />

      {/* Lazy-Loaded Modals (chunks fetched & mounted strictly on demand) */}
      <Suspense fallback={null}>
        {/* Quick Settlement Modal */}
        {isSettlementModalOpen && hasPermission('settlement.manage') && (
          <SettlementModal
            isOpen={isSettlementModalOpen}
            onClose={() => {
              setIsSettlementModalOpen(false);
              setSettlementWorker(null);
            }}
            worker={settlementWorker}
            allWorkers={allWorkers}
            allGroups={allGroups}
            allLogs={allLogs}
            allPayments={allPayments}
            onSelectWorker={(w) => setSettlementWorker(w)}
          />
        )}

        {/* Quick Add / Edit Expense Modal */}
        {isExpenseModalOpen && hasPermission('expenses.manage') && (
          <AddExpenseModal
            expenseToEdit={expenseToEdit}
            onClose={() => {
              setIsExpenseModalOpen(false);
              setExpenseToEdit(null);
            }}
          />
        )}

        {/* Daily Attendance Logging Modal */}
        {isLoggingModalOpen && hasPermission('attendance.write') && (
          <DailyLoggingModal
            isOpen={isLoggingModalOpen}
            initialDate={loggingModalDate}
            onClose={() => {
              setIsLoggingModalOpen(false);
              setLoggingModalDate(null);
            }}
          />
        )}

        {/* New Project Modal */}
        {isNewProjectModalOpen && <NewProjectModal />}

        {/* Legacy Project Settings Modal (Fallback) */}
        {isProjectSettingsModalOpen && <ProjectSettingsModal />}

        {/* Master Global Settings Hub Modal */}
        {isGlobalSettingsOpen && (
          <GlobalSettingsModal
            isOpen={isGlobalSettingsOpen}
            initialTab={globalSettingsTab}
            onClose={closeGlobalSettings}
          />
        )}

        {/* Database Backup & Restore Modal */}
        {isBackupModalOpen && (
          <BackupModal
            isOpen={isBackupModalOpen}
            onClose={() => setIsBackupModalOpen(false)}
          />
        )}

        {/* Admin Change Password Modal */}
        {isChangePasswordModalOpen && (
          <ChangePasswordModal
            isOpen={isChangePasswordModalOpen}
            onClose={() => setIsChangePasswordModalOpen(false)}
          />
        )}

        {/* Dedicated About Modal */}
        {isAboutModalOpen && (
          <AboutModal
            isOpen={isAboutModalOpen}
            onClose={() => setIsAboutModalOpen(false)}
          />
        )}

        {/* Global Comprehensive Worker Profile Modal */}
        {profileWorkerId && (
          <WorkerProfileModal
            workerId={profileWorkerId}
            isOpen={Boolean(profileWorkerId)}
            onClose={closeWorkerProfile}
          />
        )}

        {/* PWA Direct Installation & Guidance Modal */}
        {isInstallModalOpen && (
          <InstallPwaModal
            isOpen={isInstallModalOpen}
            onClose={() => setIsInstallModalOpen(false)}
          />
        )}

        {/* Interactive 5-Step Product Tour */}
        {isProductTourOpen && (
          <ProductTour
            isOpen={isProductTourOpen}
            onClose={() => setIsProductTourOpen(false)}
          />
        )}

        {/* Global Subsidiary Search Modal (Shift+M) */}
        {isSubsidiarySearchOpen && (
          <SubsidiarySearchModal
            isOpen={isSubsidiarySearchOpen}
            onClose={() => setIsSubsidiarySearchOpen(false)}
            onSelectAccount={(account) => {
              setSelectedLedgerEntity({ type: 'account', data: account });
            }}
            onSelectWorker={(worker) => {
              setSelectedLedgerEntity({ type: 'worker', data: worker });
            }}
            language={language}
          />
        )}

        {/* Global Dedicated Account / Worker Subsidiary Ledger Fullscreen Modal */}
        {selectedLedgerEntity && (
          <AccountSubsidiaryLedgerModal
            isOpen={Boolean(selectedLedgerEntity)}
            entity={selectedLedgerEntity}
            currency={currentProject?.currency || currentProject?.base_currency}
            onSelectEntity={(newEntity) => setSelectedLedgerEntity(newEntity)}
            onClose={() => setSelectedLedgerEntity(null)}
            language={language}
          />
        )}

        {/* Global Fullscreen Workers & Personnel Modal (Shift+P) */}
        {isWorkersModalOpen && (
          <WorkersModal
            isOpen={isWorkersModalOpen}
            onClose={() => setIsWorkersModalOpen(false)}
          />
        )}

        {/* Global Add/Create Worker Modal (Shift+W) */}
        {isAddWorkerModalOpen && (
          <AddWorkerModal
            isOpen={isAddWorkerModalOpen}
            onClose={() => setIsAddWorkerModalOpen(false)}
          />
        )}

        {/* Global Fullscreen Counterparties Modal (Shift+C) */}
        {isCounterpartiesModalOpen && (
          <CounterpartiesModal
            isOpen={isCounterpartiesModalOpen}
            onClose={() => setIsCounterpartiesModalOpen(false)}
          />
        )}

        {/* Official Financial Voucher Detail & Slip Modal */}
        {isVoucherModalOpen && (
          <VoucherDetailModal
            isOpen={isVoucherModalOpen}
            onClose={() => {
              setIsVoucherModalOpen(false);
              setSelectedVoucherForModal(null);
              setSelectedVoucherNumberForModal(null);
            }}
            voucher={selectedVoucherForModal}
            voucherNumber={selectedVoucherNumberForModal}
          />
        )}

        {/* Global KarSync AI Chatbot Assistant */}
        {isAiAssistantOpen && (
          <AttendanceAiAssistantModal
            isOpen={isAiAssistantOpen}
            onClose={() => setIsAiAssistantOpen(false)}
          />
        )}

        {/* Floating Setup Checklist Widget */}
        {isAdmin && (
          <FloatingSetupChecklist />
        )}
      </Suspense>

      {/* Workshop Suspended Lock Screen */}
      {user?.is_suspended && (
        <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-xl flex items-center justify-center p-4 select-none">
          <div className="max-w-md w-full bg-white/95 dark:bg-slate-900/95 border border-rose-300/60 dark:border-rose-900/60 rounded-3xl p-8 text-center shadow-2xl space-y-4">
            <div className="w-16 h-16 mx-auto rounded-2xl bg-rose-500/15 text-rose-500 flex items-center justify-center">
              <ShieldAlert className="w-8 h-8" />
            </div>
            <h2 className="text-lg font-black text-slate-900 dark:text-white">حساب کارگاه غیرفعال شده است</h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              این کارگاه توسط مدیریت کل سیستم کارسینک تعلیق شده است. جهت بررسی وضعیت و فعال‌سازی مجدد، با پشتیبانی یا مدیریت تماس بگیرید.
            </p>
            <div className="pt-2 flex flex-col gap-2">
              <a
                href="https://t.me/afshineem"
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-2.5 px-4 rounded-xl bg-primary text-white text-xs font-bold shadow-md hover:bg-primary/90 flex items-center justify-center gap-2"
              >
                <span>تماس با پشتیبانی کارسینک</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <button
                type="button"
                onClick={logout}
                className="w-full py-2.5 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold hover:bg-slate-200"
              >
                خروج از حساب
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

export default function App() {
  const [isAdminMode, setIsAdminMode] = useState(() => isSuperAdminRoute());

  useEffect(() => {
    // If running inside OAuth popup window, signal parent and close
    if (typeof window !== 'undefined' && window.opener && window.name === 'karsync_oauth_popup') {
      try {
        window.opener.postMessage({ type: 'karsync_oauth_complete' }, '*');
      } catch (_) {}
      setTimeout(() => {
        window.close();
      }, 500);
    }
  }, []);

  useEffect(() => {
    const handleNav = (e) => {
      setIsAdminMode(e.detail?.isAdmin ?? isSuperAdminRoute());
    };
    window.addEventListener('adminPortalNavigation', handleNav);
    const handlePop = () => setIsAdminMode(isSuperAdminRoute());
    window.addEventListener('popstate', handlePop);
    return () => {
      window.removeEventListener('adminPortalNavigation', handleNav);
      window.removeEventListener('popstate', handlePop);
    };
  }, []);

  if (isAdminMode) {
    return (
      <ErrorBoundary>
        <LanguageProvider>
          <Suspense fallback={<ViewFallback fullscreen />}>
            <SuperAdminPortal />
          </Suspense>
        </LanguageProvider>
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <LanguageProvider>
        <AuthProvider>
          <RBACProvider>
            <ProjectProvider>
              <NotificationProvider>
                <AppContent />
                <ToastContainer />
              </NotificationProvider>
            </ProjectProvider>
          </RBACProvider>
        </AuthProvider>
      </LanguageProvider>
    </ErrorBoundary>
  );
}
