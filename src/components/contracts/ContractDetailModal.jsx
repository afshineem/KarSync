import React, { useRef, useEffect, useState, useMemo } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { useProject } from '../../context/ProjectContext';
import { formatAmount, numberToWords, formatCurrency, getTodayDateString, formatDateDisplay } from '../../utils/formatters';
import {
  deleteContract,
  isContractLockedFromDeletion,
  archiveContract,
  unarchiveContract,
  getContractCrewAttendanceSummary,
  getContractTimelineProgress,
  getContractSettlementProgress,
  getContractSettlementPaymentSummary
} from '../../services/contractService';
import { db } from '../../db/db';
import { useLiveQuery } from 'dexie-react-hooks';
import AddContractAmendmentModal from './AddContractAmendmentModal';
import ContractSettlementPaymentModal from './ContractSettlementPaymentModal';
import { LiquidGlassModal } from '../ui/LiquidGlassModal';
import {
  PrintPreviewModal,
  PrintDocument,
  PrintHeader,
  PrintMetaGrid,
  PrintSummaryStrip,
  PrintTable,
  PrintSignatures,
  PrintFooter
} from '../print';
import {
  X,
  FileSignature,
  Calendar,
  Clock,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Receipt,
  Utensils,
  Home,
  Truck,
  Printer,
  Trash2,
  Edit2,
  HardHat,
  Layers,
  Sparkles,
  ExternalLink,
  Users,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  FilePlus2,
  FileText,
  TrendingUp,
  Plus,
  ArrowUpRight,
  Info,
  CreditCard,
  Wallet,
  Scale,
  ShieldCheck,
  Milestone,
  CalendarClock,
  Archive,
  RotateCcw,
  Lock,
  ShieldAlert
} from 'lucide-react';

export default function ContractDetailModal({
  isOpen,
  onClose,
  contract: initialContract,
  onEdit,
  onOpenSettlement
}) {
  const { language, direction, calendarType, numberFormat } = useLanguage();
  const { currentProject } = useProject();
  const currency = currentProject?.currency || 'IQD';
  const printRef = useRef(null);

  const [isAmendmentModalOpen, setIsAmendmentModalOpen] = useState(false);
  const [payingSettlement, setPayingSettlement] = useState(null);
  const [expandedHistorySettlementId, setExpandedHistorySettlementId] = useState(null);
  const [isPrintOpen, setIsPrintOpen] = useState(false);

  // Live contract query so amendments and settlements update seamlessly
  const liveContract = useLiveQuery(
    async () => {
      if (!initialContract?.id || !db.contracts) return initialContract;
      const c = await db.contracts.get(initialContract.id);
      return c || initialContract;
    },
    [initialContract?.id]
  ) || initialContract;

  const contract = liveContract || initialContract;

  // Settlement progress summary across all prior interim settlements
  const progress = useMemo(() => {
    return getContractSettlementProgress(contract);
  }, [contract]);

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !isAmendmentModalOpen) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, isAmendmentModalOpen]);

  // Live query for crew day-labor attendance
  const crewAttendance = useLiveQuery(
    async () => {
      if (!contract?.id) return null;
      return await getContractCrewAttendanceSummary({
        contract,
        startDate: contract.startDate
      });
    },
    [contract?.id, contract?.counterpartyId, contract?.linkedGroupId, contract?.startDate]
  );

  if (!isOpen || !contract) return null;

  const isCompleted = contract.status === 'completed';
  const isActive = contract.status === 'active';
  const isFinancialLocked = isContractLockedFromDeletion(contract);
  const isArchived = Boolean(contract.isArchived);

  const handlePrint = () => {
    setIsPrintOpen(true);
  };

  const handleToggleArchive = async () => {
    try {
      if (isArchived) {
        await unarchiveContract(contract.id);
        alert(
          language === 'ku'
            ? 'گرێبەست لە ئەرشیف دەرهێندرا و گەڕایەوە بۆ لیستی چالاک.'
            : language === 'en'
            ? 'Contract removed from archive and returned to active list.'
            : 'قرارداد از بایگانی خارج و به لیست فعال بازگشت.'
        );
      } else {
        await archiveContract(contract.id);
        alert(
          language === 'ku'
            ? 'گرێبەست بە سەرکەوتوویی ئەرشیف کرا.'
            : language === 'en'
            ? 'Contract archived successfully.'
            : 'قرارداد با موفقیت بایگانی گردید.'
        );
      }
      onClose();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleDelete = async () => {
    if (isFinancialLocked) {
      const lockedMsg = language === 'ku'
        ? `ئەم گرێبەستە خاوەنی سەنەدی دارایی، صورت‌وەزعییەت یان پارەدانی قطعییە و بە پێی یاسای ژمێریاری ناسڕدرێتەوە.\nتکایە لە بری سڕینەوە، گرێبەستەکە «ئەرشیف» بکەن.`
        : language === 'en'
        ? `This contract contains posted accounting vouchers, interim settlements, or payments and cannot be deleted to preserve financial audit trail.\nPlease archive this contract instead.`
        : `این قرارداد دارای صورت‌وضعیت مالی، اسناد حسابداری یا پرداخت‌های قطعی است و جهت حفظ سلامت دفاتر مالی امکان حذف آن وجود ندارد.\nلطفاً در صورت نیاز، قرارداد را «آرشیو» فرمایید.`;
      alert(lockedMsg);
      return;
    }

    const confirmMsg = language === 'ku'
      ? `ئایا دڵنیایت لە سڕینەوە و گواستنەوەی گرێبەستی "${contract.title}" بۆ سەبەتەی سڕینەوە؟\n(دەتوانیت لە سەبەتەی سڕینەوە بیگەڕێنیتەوە)`
      : language === 'en'
      ? `Are you sure you want to move contract "${contract.title}" to Recycle Bin?\n(You can restore it later from the Recycle Bin)`
      : `آیا از انتقال قرارداد "${contract.title}" به سطل بازیافت اطمینان دارید؟\n(این قرارداد از بخش سطل بازیافت قابل بازیابی خواهد بود)`;

    if (window.confirm(confirmMsg)) {
      try {
        await deleteContract(contract.id);
        onClose();
      } catch (err) {
        alert(err.message);
      }
    }
  };

  const formatItemUnit = (unit) => {
    if (unit === 'man_day') {
      return language === 'ku' ? 'ڕۆژ-کرێکار' : language === 'en' ? 'Man-Day' : 'نفر-روز';
    }
    if (unit === 'm2') return language === 'ku' ? 'م²' : language === 'en' ? 'm²' : 'متر مربع';
    if (unit === 'm1') return language === 'ku' ? 'م.درێژی' : language === 'en' ? 'Linear m' : 'متر طول';
    if (unit === 'm3') return language === 'ku' ? 'م³' : language === 'en' ? 'm³' : 'متر مکعب';
    if (unit === 'item') return language === 'ku' ? 'دانە' : language === 'en' ? 'Item' : 'عدد';
    if (unit === 'lump_sum') return language === 'ku' ? 'سەرجەم' : language === 'en' ? 'Lump sum' : 'مقطوع';
    return unit;
  };

  const settlementsList = Array.isArray(contract.settlements) ? contract.settlements : [];
  const amendmentsList = Array.isArray(contract.amendments) ? contract.amendments : [];
  const milestonesList = Array.isArray(contract.milestones) ? contract.milestones : [];

  const contractFooter = (
    <div className="flex items-center justify-between gap-2.5 flex-wrap">
      <div className="flex items-center gap-2 flex-wrap">
        {isFinancialLocked ? (
          <div
            className="px-3 py-2 rounded-2xl text-xs font-bold text-amber-800 dark:text-amber-300 bg-amber-500/15 border border-amber-400/30 flex items-center gap-1.5 select-none"
            title={language === 'ku' ? 'خاوەنی بەڵگەنامەی داراییە و ناسڕدرێتەوە' : language === 'en' ? 'Protected from deletion due to registered financial records' : 'قفل مالی: غیرقابل حذف به دلیل ثبت اسناد قطعی'}
          >
            <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            <span>{language === 'ku' ? 'قفڵی دارایی (ناسڕدرێتەوە)' : language === 'en' ? 'Financial Lock' : 'قفل مالی (غیرقابل حذف)'}</span>
          </div>
        ) : (
          <button
            type="button"
            onClick={handleDelete}
            className="px-3.5 py-2 rounded-2xl text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-500/15 transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            <span>{language === 'ku' ? 'سڕینەوە' : language === 'en' ? 'Delete' : 'حذف قرارداد'}</span>
          </button>
        )}

        <button
          type="button"
          onClick={handleToggleArchive}
          className="px-3.5 py-2 rounded-2xl text-xs font-bold text-slate-700 dark:text-slate-200 ks-glass-subpanel hover:bg-white/85 dark:hover:bg-slate-800/80 transition-all flex items-center gap-1.5 cursor-pointer"
          title={isArchived ? (language === 'ku' ? 'دەرهێنان لە ئەرشیف' : language === 'en' ? 'Unarchive' : 'خروج از بایگانی') : (language === 'ku' ? 'ئەرشیفکردنی گرێبەست' : language === 'en' ? 'Archive Contract' : 'آرشیو قرارداد')}
        >
          {isArchived ? <RotateCcw className="w-4 h-4 text-primary" /> : <Archive className="w-4 h-4 text-amber-500" />}
          <span>
            {isArchived
              ? (language === 'ku' ? 'خروج لە ئەرشیف' : language === 'en' ? 'Unarchive' : 'خروج از بایگانی')
              : (language === 'ku' ? 'ئەرشیفکردن' : language === 'en' ? 'Archive' : 'آرشیو قرارداد')}
          </span>
        </button>

        {isActive && !isArchived && (
          <button
            type="button"
            onClick={() => {
              onClose();
              onEdit(contract);
            }}
            className="px-3.5 py-2 rounded-2xl text-xs font-bold text-slate-700 dark:text-slate-200 ks-glass-subpanel hover:bg-white/85 dark:hover:bg-slate-800/80 transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <Edit2 className="w-4 h-4" />
            <span>{language === 'ku' ? 'دەستکاری' : language === 'en' ? 'Edit' : 'ویرایش'}</span>
          </button>
        )}
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        {isActive && (
          <>
            <button
              type="button"
              onClick={() => setIsAmendmentModalOpen(true)}
              className="px-3.5 py-2 rounded-2xl text-xs font-bold bg-purple-500/15 hover:bg-purple-500/25 text-purple-700 dark:text-purple-300 border border-purple-400/30 transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
            >
              <FilePlus2 className="w-4 h-4 text-purple-600 dark:text-purple-400" />
              <span>{language === 'ku' ? 'تۆمارکردنی پاشکۆ / زیادکردنی کار' : language === 'en' ? 'Add Addendum / Scope' : 'ثبت الحاقیه / افزایش حجم'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSettlement(contract);
              }}
              className="px-3.5 py-2 rounded-2xl text-xs font-bold bg-primary hover:bg-primary-hover text-white shadow-md shadow-primary/25 transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
            >
              <FileText className="w-4 h-4" />
              <span>{language === 'ku' ? 'صورت‌وەزعییەتی قۆناغی (موقت)' : language === 'en' ? 'Interim Settlement' : 'ثبت صورت‌وضعیت مرحله‌ای'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSettlement(contract);
              }}
              className="px-3.5 py-2 rounded-2xl text-xs font-bold bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white shadow-md shadow-teal-600/25 transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{language === 'ku' ? 'پایانی کار و تسویەی کۆتایی' : language === 'en' ? 'Final Settlement' : 'پایان کار و صورت‌وضعیت قطعی'}</span>
            </button>
          </>
        )}
      </div>
    </div>
  );

  const headerBadges = (
    <div className="flex items-center gap-1.5 flex-wrap">
      <span className="px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold ks-glass-subpanel text-slate-700 dark:text-slate-200">
        {contract.contractNumber}
      </span>
      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1 ${
        isCompleted
          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-400/30'
          : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-400/30'
      }`}>
        {isCompleted ? <CheckCircle2 className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
        <span>
          {isCompleted
            ? (language === 'ku' ? 'تەواوبوو (تسویەکراو)' : language === 'en' ? 'Completed & Settled' : 'پایان یافته و تسویه‌شده')
            : (language === 'ku' ? 'لە جێبەجێکردن' : language === 'en' ? 'Active' : 'در حال اجرا')}
        </span>
      </span>
      {settlementsList.length > 0 && (
        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-400/30 font-mono">
          {settlementsList.length} {language === 'ku' ? 'قۆناغ' : language === 'en' ? 'stages' : 'صورت‌وضعیت'}
        </span>
      )}
      {amendmentsList.length > 0 && (
        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-purple-500/15 text-purple-700 dark:text-purple-300 border border-purple-400/30 font-mono">
          {amendmentsList.length} {language === 'ku' ? 'پاشکۆ' : language === 'en' ? 'addenda' : 'الحاقیه'}
        </span>
      )}
    </div>
  );

  const headerSubtitle = `${contract.counterpartyName || (language === 'ku' ? 'پەیمانکار' : language === 'en' ? 'Contractor' : 'پیمانکار')}${
    contract.type
      ? ` • ${contract.type === 'master_craftsman' ? (language === 'ku' ? 'وەستاکار' : language === 'en' ? 'Master Craftsman' : 'استادکار') : (language === 'ku' ? 'پەیمانکاری دەست دوو' : language === 'en' ? 'Subcontractor' : 'پیمانکار جز')}`
      : ''
  }`;

  const printHeaderBtn = (
    <button
      type="button"
      onClick={handlePrint}
      className="ks-glass-close-btn"
      title={language === 'ku' ? 'چاپکردن' : language === 'en' ? 'Print' : 'چاپ قرارداد'}
    >
      <Printer className="w-4.5 h-4.5" />
    </button>
  );

  return (
    <>
      <LiquidGlassModal
        isOpen={isOpen}
        onClose={onClose}
        dir={direction}
        size="xl"
        accent={isCompleted ? 'emerald' : 'amber'}
        zIndexClass="z-[100]"
        icon={FileSignature}
        title={contract.title}
        badge={headerBadges}
        subtitle={headerSubtitle}
        headerExtra={printHeaderBtn}
        footer={contractFooter}
        closeOnEscape={!isAmendmentModalOpen && !payingSettlement}
        closeOnBackdrop={!isAmendmentModalOpen && !payingSettlement}
        shellClassName="h-[92dvh] sm:h-[90dvh]"
        bodyClassName="px-4 sm:px-6 py-5 select-none"
        bodyRef={printRef}
      >
        <div className="max-w-6xl mx-auto space-y-6">

          {/* Quick Metrics Bar: 4 Hero Metric Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            {/* 1. Total Estimated / Contract Value */}
            <div className="p-4 sm:p-5 ks-glass-card space-y-1">
              <span className="text-[11px] font-bold text-slate-400 block">
                {language === 'ku' ? 'بەهای گشتی گرێبەست:' : language === 'en' ? 'Total Contract Value:' : 'مبلغ کل برآورد پیمان:'}
              </span>
              <div className="text-base sm:text-xl font-black font-mono text-slate-900 dark:text-white" dir="ltr">
                {formatAmount(contract.totalEstimatedAmount, currency)} {currency}
              </div>
              <div className="text-[10px] text-slate-400">
                {contract.items?.length || 0} {language === 'ku' ? 'بڕگەی کاری' : language === 'en' ? 'work items' : 'ردیف کاری'}
              </div>
            </div>

            {/* 2. Cumulative Settled Amount to date */}
            <div className="p-4 sm:p-5 ks-glass-card space-y-1">
              <span className="text-[11px] font-bold text-slate-400 block">
                {language === 'ku' ? 'کۆی تسویەکراوی تجمعی:' : language === 'en' ? 'Cumulative Settled to Date:' : 'کارکرد تسویه‌شده تجمعی:'}
              </span>
              <div className="text-base sm:text-xl font-black font-mono text-primary" dir="ltr">
                {formatAmount(progress?.totalSettledGross || 0, currency)} {currency}
              </div>
              <div className="text-[10px] text-primary font-bold">
                {progress?.financialPercent || 0}% {language === 'ku' ? 'پێشکەوتنی دارایی' : language === 'en' ? 'financial progress' : 'پیشرفت مالی کل'}
              </div>
            </div>

            {/* 3. Delay Penalty */}
            <div className="p-4 sm:p-5 ks-glass-card space-y-1">
              <span className="text-[11px] font-bold text-slate-400 block">
                {language === 'ku' ? 'سزای دواکەوتن (ڕۆژانە):' : language === 'en' ? 'Daily Delay Penalty:' : 'جریمه تاخیر روزانه:'}
              </span>
              <div className="text-base sm:text-xl font-black font-mono text-rose-500" dir="ltr">
                {formatAmount(contract.delayPenaltyPerDay || 0, currency)} {currency}
              </div>
              <div className="text-[10px] text-slate-400">
                {language === 'ku' ? 'بۆ هەر ڕۆژێکی زیادە' : language === 'en' ? 'per calendar day' : 'به ازای هر روز تاخیر'}
              </div>
            </div>

            {/* 4. Live Day-Labor Crew Logs */}
            <div className="p-4 sm:p-5 ks-glass-card space-y-1">
              <span className="text-[11px] font-bold text-slate-400 block">
                {language === 'ku' ? 'کارکردی ڕۆژانەی تیم (زیندوو):' : language === 'en' ? 'Live Crew Days (Calendar):' : 'کارکرد روزمزد تقویم (زنده):'}
              </span>
              <div className="text-base sm:text-xl font-black font-mono text-amber-600 dark:text-amber-400">
                {crewAttendance?.totalDays || 0} {language === 'ku' ? 'ڕۆژ' : language === 'en' ? 'days' : 'نفر-روز'}
              </div>
              <div className="text-[10px] text-slate-400 font-mono" dir="ltr">
                ≈ {formatAmount(crewAttendance?.totalGrossWage || 0, currency)} {currency}
              </div>
            </div>
          </div>

          {/* Timeline Progress Bar Card */}
          {(() => {
            const todayStr = getTodayDateString();
            const timeline = getContractTimelineProgress(contract, todayStr, language);
            if (!timeline) return null;
            return (
              <div className="p-4 sm:p-5 ks-glass-card space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <Clock className={`w-4 h-4 shrink-0 ${timeline.isOverdue ? 'text-rose-500 animate-pulse' : isCompleted ? 'text-teal-500' : 'text-primary'}`} />
                    <span className="font-black text-slate-800 dark:text-slate-200 truncate">
                      {timeline.label}
                    </span>
                    {timeline.sublabel && (
                      <span className="text-[11px] text-slate-400 font-mono truncate">
                        {timeline.sublabel}
                      </span>
                    )}
                  </div>
                  <span className={`text-xs font-mono font-black px-2.5 py-0.5 rounded-lg shrink-0 ${timeline.badgeClass}`}>
                    {timeline.percent}%
                  </span>
                </div>

                <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden shadow-inner">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${timeline.colorClass}`}
                    style={{ width: `${timeline.percent}%` }}
                  />
                </div>

                <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono">
                  <div>
                    <span className="font-sans">{language === 'ku' ? 'دەستپێک:' : language === 'en' ? 'Start:' : 'شروع قرارداد:'}</span>{' '}
                    <span className="font-bold text-slate-700 dark:text-slate-300">{contract.startDate ? formatDateDisplay(contract.startDate, language, numberFormat, calendarType) : '---'}</span>
                  </div>
                  <div>
                    <span className="font-sans">{language === 'ku' ? 'مۆڵەت:' : language === 'en' ? 'Deadline:' : 'مهلت تحویل:'}</span>{' '}
                    <span className={`font-bold ${timeline.isOverdue ? 'text-rose-600 dark:text-rose-400 font-black' : 'text-slate-700 dark:text-slate-300'}`}>
                      {contract.estimatedEndDate ? formatDateDisplay(contract.estimatedEndDate, language, numberFormat, calendarType) : '---'}
                    </span>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Milestones & Stage Delays Card */}
          {milestonesList.length > 0 && (
            <div className="p-4 sm:p-6 ks-glass-card space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200/80 dark:border-slate-800">
                <div className="flex items-center gap-2 text-xs sm:text-sm font-black text-emerald-600 dark:text-emerald-400">
                  <Milestone className="w-4 h-4" />
                  <span>{language === 'ku' ? 'قۆناغە کاتییەکان، قیستەکان و کۆنتڕۆڵی دواکەوتن' : language === 'en' ? 'Contract Milestones & Stage Delays' : 'مراحل زمانی، اقساط و کنترل دیرکرد قسط‌ها'}</span>
                </div>
                <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                  {milestonesList.length} {language === 'ku' ? 'قۆناغ' : language === 'en' ? 'milestones' : 'مرحله'}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {milestonesList.map((ms, idx) => {
                  const isSettled = ms.status === 'settled';
                  const isCurrent = !isSettled && (idx === 0 || milestonesList[idx - 1]?.status === 'settled');
                  const rawDelay = ms.rawDelayDays || 0;
                  const authDelay = ms.authorizedDelayDays || 0;
                  const penalty = ms.delayPenaltyAmount || 0;
                  const isWaived = Boolean(ms.waivePenalty);

                  return (
                    <div
                      key={ms.id || idx}
                      className={`p-3.5 sm:p-4 rounded-2xl border space-y-2.5 text-xs transition-all ${
                        isSettled
                          ? 'bg-emerald-500/5 border-emerald-500/20'
                          : isCurrent
                          ? 'bg-blue-500/5 border-blue-500/30 ring-1 ring-blue-500/20'
                          : 'bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700/60 opacity-80'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className={`px-2 py-0.5 rounded-md font-mono font-bold text-[10px] ${
                            isSettled
                              ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                              : isCurrent
                              ? 'bg-blue-500/20 text-blue-700 dark:text-blue-300'
                              : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-400'
                          }`}>
                            #{ms.stageNumber || idx + 1}
                          </span>
                          <span className="font-black text-slate-900 dark:text-white">
                            {ms.title}
                          </span>
                        </div>

                        {isSettled ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>{language === 'ku' ? 'تسویەکراو' : language === 'en' ? 'Settled' : 'تسویه‌شده'}</span>
                          </span>
                        ) : isCurrent ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/20 flex items-center gap-1">
                            <Clock className="w-3 h-3 animate-pulse" />
                            <span>{language === 'ku' ? 'لە جێبەجێکردندا' : language === 'en' ? 'In Progress' : 'در حال اجرا'}</span>
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-500 border border-slate-200 dark:border-slate-700">
                            {language === 'ku' ? 'چاوەڕوانکراو' : language === 'en' ? 'Upcoming' : 'مرحله آتی'}
                          </span>
                        )}
                      </div>

                      {/* Timeframe & Progress details */}
                      <div className="grid grid-cols-2 gap-2 text-[11px] pt-1 border-t border-slate-200/50 dark:border-slate-700/50 font-mono">
                        <div>
                          <span className="text-slate-400 font-sans text-[10px]">{language === 'ku' ? 'وادەی پەسەندکراو:' : language === 'en' ? 'Target Deadline:' : 'موعد تحویل مصوب:'}</span>
                          <div className="font-bold text-slate-700 dark:text-slate-300">{ms.targetEndDate ? formatDateDisplay(ms.targetEndDate, language, numberFormat, calendarType) : '---'}</div>
                        </div>
                        <div>
                          <span className="text-slate-400 font-sans text-[10px]">{language === 'ku' ? 'بڕی ئەم قۆناغە:' : language === 'en' ? 'Target Amount / %:' : 'مبلغ و درصد هدف:'}</span>
                          <div className="font-bold text-slate-700 dark:text-slate-300">
                            {ms.estimatedAmount > 0 ? `${formatAmount(ms.estimatedAmount, currency)} ${currency}` : ''}
                            {ms.targetPercentage > 0 ? ` (${ms.targetPercentage}%)` : ''}
                            {!ms.estimatedAmount && !ms.targetPercentage ? '---' : ''}
                          </div>
                        </div>
                      </div>

                      {/* Delivery & Delay Breakdown if settled or has delays */}
                      {isSettled ? (
                        <div className="p-2 rounded-xl bg-white/70 dark:bg-slate-900/60 border border-slate-200/60 dark:border-slate-800 text-[11px] space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500">{language === 'ku' ? 'بەرواری تەواوبوون:' : language === 'en' ? 'Actual Date:' : 'تاریخ تحویل:'} <strong className="font-mono text-slate-800 dark:text-slate-200">{ms.actualCompletionDate ? formatDateDisplay(ms.actualCompletionDate, language, numberFormat, calendarType) : '---'}</strong></span>
                            {rawDelay > 0 && (
                              <span className="text-slate-500">
                                {language === 'ku' ? 'دواکەوتنی گشتی:' : language === 'en' ? 'Gross Delay:' : 'کل تاخیر:'} <strong className="font-mono">{rawDelay}</strong> {language === 'ku' ? 'ڕۆژ' : language === 'en' ? 'days' : 'روز'}
                              </span>
                            )}
                          </div>

                          {isWaived ? (
                            <div className="text-teal-600 dark:text-teal-400 font-bold flex items-center gap-1">
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>{language === 'ku' ? 'بەخشراو بە فەرمانی بەڕێوەبەری گشتی' : language === 'en' ? 'Waived by CEO' : 'مشمول بخشودگی مصوب مدیرعامل'}</span>
                            </div>
                          ) : penalty > 0 ? (
                            <div className="text-rose-600 dark:text-rose-400 font-bold flex items-center justify-between">
                              <span>{language === 'ku' ? `سزای ${ms.netDelayDays || 0} ڕۆژ دواکەوتن:` : language === 'en' ? `Penalty for ${ms.netDelayDays || 0} days:` : `جریمه ${ms.netDelayDays || 0} روز تاخیر:`}</span>
                              <span className="font-mono">- {formatAmount(penalty, currency)} {currency}</span>
                            </div>
                          ) : (
                            <div className="text-emerald-600 dark:text-emerald-400 font-medium">
                              {language === 'ku' ? 'بێ سزای دارایی' : language === 'en' ? 'On time / No penalty' : 'بدون جریمه دیرکرد (به‌موقع یا در سقف مجاز)'}
                            </div>
                          )}
                        </div>
                      ) : (
                        authDelay > 0 && (
                          <div className="text-[10px] text-blue-600 dark:text-blue-400 flex items-center gap-1">
                            <CalendarClock className="w-3 h-3" />
                            <span>{language === 'ku' ? 'دواکەوتنی ڕێپێدراو:' : language === 'en' ? 'Grace Period:' : 'تاخیر مجاز:'} {authDelay} {language === 'ku' ? 'ڕۆژ' : language === 'en' ? 'days' : 'روز'}</span>
                          </div>
                        )
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Scope of Work & Measurement Table Card */}
          <div className="p-4 sm:p-6 ks-glass-card space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200/80 dark:border-slate-800">
              <div className="flex items-center gap-2 text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                <Layers className="w-4 h-4 text-sky-500" />
                <span>{language === 'ku' ? 'خشتەی بڕگەکانی کار و ئەندازەگیری' : language === 'en' ? 'Scope of Work & Unit Rates' : 'جدول اقلام کاری و احجام متره‌کشی شده'}</span>
              </div>
              {isActive && (
                <button
                  type="button"
                  onClick={() => setIsAmendmentModalOpen(true)}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold bg-purple-500/10 hover:bg-purple-500/20 text-purple-600 dark:text-purple-400 flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{language === 'ku' ? 'پاشکۆ و زیادکردنی کار' : language === 'en' ? 'Addendum / Increase Scope' : 'الحاقیه و افزایش حجم'}</span>
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 font-bold">
                    <th className="py-2.5 px-3 text-start">#</th>
                    <th className="py-2.5 px-3 text-start">{language === 'ku' ? 'شرحی کار' : language === 'en' ? 'Item' : 'شرح ردیف'}</th>
                    <th className="py-2.5 px-3 text-center">{language === 'ku' ? 'یەکە' : language === 'en' ? 'Unit' : 'واحد'}</th>
                    <th className="py-2.5 px-3 text-center">{language === 'ku' ? 'کەرەستە' : language === 'en' ? 'Materials' : 'وضعیت مصالح'}</th>
                    <th className="py-2.5 px-3 text-center">{language === 'ku' ? 'قەبارەی پەیمان' : language === 'en' ? 'Contracted Qty' : 'حجم پیمان'}</th>
                    <th className="py-2.5 px-3 text-center">{language === 'ku' ? 'تسویەکراو تا ئێستا' : language === 'en' ? 'Settled to Date' : 'تسویه‌شده تا امروز'}</th>
                    <th className="py-2.5 px-3 text-center">{language === 'ku' ? 'باقیمانده' : language === 'en' ? 'Remaining' : 'باقیمانده'}</th>
                    <th className="py-2.5 px-3 text-center">{language === 'ku' ? 'نرخی یەکە' : language === 'en' ? 'Unit Price' : 'نرخ واحد'}</th>
                    <th className="py-2.5 px-3 text-end">{language === 'ku' ? 'کۆی گشتی' : language === 'en' ? 'Total' : 'مبلغ کل'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(contract.items || []).map((it, idx) => {
                    const isManDay = it.unit === 'man_day';
                    const estimatedQty = Number(it.estimatedQuantity) || 0;
                    const rate = Number(it.unitPrice) || 0;
                    const key = it.id || it.title;
                    const settledQty = progress?.itemSettledMap?.get(key) || 0;
                    const remainingQty = Math.max(0, estimatedQty - settledQty);
                    const percent = estimatedQty > 0 ? Math.min(100, Math.round((settledQty / estimatedQty) * 100)) : 0;

                    const itemRole = it.targetRole || (
                      it.title?.includes('استادکار') || it.title?.includes('وەستا') ? 'master' :
                      it.title?.includes('کارگر') || it.title?.includes('کرێکار') ? 'worker' : 'all'
                    );

                    let liveDays = 0;
                    if (isManDay && crewAttendance) {
                      if (itemRole === 'master') liveDays = crewAttendance.masterDays || 0;
                      else if (itemRole === 'worker') liveDays = crewAttendance.workerDays || 0;
                      else liveDays = crewAttendance.totalDays || 0;
                    }

                    const displayQty = isCompleted
                      ? (Number(it.finalQuantity !== undefined ? it.finalQuantity : estimatedQty) || 0)
                      : (isManDay ? liveDays : estimatedQty);

                    const displayTotal = isManDay && !isCompleted
                      ? (liveDays * rate)
                      : (displayQty * rate);

                    return (
                      <tr key={it.id || idx} className={`transition-colors ${isManDay ? 'bg-amber-500/5 dark:bg-amber-500/10' : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'}`}>
                        <td className="py-3 px-3 text-slate-400 font-mono">{idx + 1}</td>
                        <td className="py-3 px-3 font-bold text-slate-800 dark:text-slate-200">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {isManDay && <Users className="w-3.5 h-3.5 text-amber-500 shrink-0" />}
                            <span>{it.title}</span>
                            {isManDay && (
                              <span className="ms-1 px-2 py-0.5 rounded-lg text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/20">
                                {itemRole === 'master' ? (language === 'ku' ? 'وەستاکار' : language === 'en' ? 'Master' : 'استادکار') :
                                 itemRole === 'worker' ? (language === 'ku' ? 'کرێکار' : language === 'en' ? 'Worker' : 'کارگر') :
                                 (language === 'ku' ? 'گشتی' : language === 'en' ? 'Crew' : 'اکیپ')}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-center">
                          <span className={`px-2.5 py-0.5 rounded-lg text-[11px] font-bold ${isManDay ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/20' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}>
                            {formatItemUnit(it.unit)}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-center text-[11px] text-slate-500 dark:text-slate-400">
                          {it.materialProvision === 'contractor' ? (language === 'ku' ? 'پەیمانکار' : language === 'en' ? 'Contractor' : 'با مصالح پیمانکار') : (language === 'ku' ? 'کارگە' : language === 'en' ? 'Workshop' : 'با مصالح کارگاه')}
                        </td>
                        <td className="py-3 px-3 text-center font-mono font-bold text-slate-900 dark:text-white">
                          {estimatedQty}
                        </td>
                        <td className="py-3 px-3 text-center font-mono">
                          <span className="font-bold text-primary">{settledQty}</span>
                          {estimatedQty > 0 && (
                            <span className="text-[10px] text-slate-400 ms-1">({percent}%)</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-center font-mono font-bold text-slate-600 dark:text-slate-300">
                          {remainingQty}
                        </td>
                        <td className="py-3 px-3 text-center font-mono font-bold text-slate-700 dark:text-slate-300">
                          {formatAmount(rate, currency)}
                        </td>
                        <td className="py-3 px-3 text-end font-mono" dir="ltr">
                          <div className="text-sm font-black text-slate-900 dark:text-white">
                            {formatAmount(displayTotal, currency)}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Contract Addenda Card («الحاقیه‌ها و متمم‌های قرارداد») */}
          {amendmentsList.length > 0 && (
            <div className="p-4 sm:p-6 ks-glass-card space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200/80 dark:border-slate-800">
                <div className="flex items-center gap-2 text-xs sm:text-sm font-black text-purple-600 dark:text-purple-400">
                  <FilePlus2 className="w-4 h-4" />
                  <span>{language === 'ku' ? 'پاشکۆکان و متممەکانی گرێبەست' : language === 'en' ? 'Contract Addenda & Amendments History' : 'الحاقیه‌ها و متمم‌های قرارداد (افزایش حجم کار)'}</span>
                </div>
                <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-lg bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20">
                  {amendmentsList.length} {language === 'ku' ? 'پاشکۆ' : language === 'en' ? 'addenda' : 'الحاقیه'}
                </span>
              </div>

              <div className="space-y-3">
                {amendmentsList.map((amd, i) => (
                  <div
                    key={amd.id || i}
                    className="p-3.5 sm:p-4 rounded-2xl bg-purple-500/5 border border-purple-500/15 space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded-md font-mono font-bold bg-purple-500/20 text-purple-700 dark:text-purple-300 text-[10px]">
                          #{amd.amendmentNumber || i + 1}
                        </span>
                        <span className="font-black text-slate-900 dark:text-white">
                          {amd.title}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono text-slate-400">
                        {amd.date ? formatDateDisplay(amd.date, language, numberFormat, calendarType) : '---'}
                      </span>
                    </div>

                    {amd.notes && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                        {amd.notes}
                      </p>
                    )}

                    <div className="pt-2 border-t border-purple-500/10 flex items-center justify-between gap-3 flex-wrap text-[11px]">
                      <div className="flex items-center gap-2">
                        <span className="text-slate-400">{language === 'ku' ? 'مۆڵەتی نوێ:' : language === 'en' ? 'New deadline:' : 'مهلت جدید:'}</span>
                        <span className="font-bold text-slate-700 dark:text-slate-300 font-mono">
                          {(amd.newEstimatedEndDate || contract.estimatedEndDate) ? formatDateDisplay(amd.newEstimatedEndDate || contract.estimatedEndDate, language, numberFormat, calendarType) : '---'}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-slate-400">{language === 'ku' ? 'جیاوازی بەها:' : language === 'en' ? 'Scope Delta:' : 'اختلاف ارزش:'}</span>
                        <span className="font-mono font-bold text-purple-600 dark:text-purple-400" dir="ltr">
                          {amd.differenceAmount >= 0 ? `+${formatAmount(amd.differenceAmount, currency)}` : formatAmount(amd.differenceAmount, currency)} {currency}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-slate-400">{language === 'ku' ? 'بەهای نوێ:' : language === 'en' ? 'New Total:' : 'مبلغ کل پس از الحاقیه:'}</span>
                        <span className="font-mono font-black text-slate-900 dark:text-white" dir="ltr">
                          {formatAmount(amd.newTotalEstimatedAmount, currency)} {currency}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Settlements History Card («تاریخچه صورت‌وضعیت‌ها و تسویه‌های مرحله‌ای») */}
          {settlementsList.length > 0 && (
            <div className="p-4 sm:p-6 ks-glass-card space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200/80 dark:border-slate-800">
                <div className="flex items-center gap-2 text-xs sm:text-sm font-black text-sky-600 dark:text-sky-400">
                  <Receipt className="w-4 h-4" />
                  <span>{language === 'ku' ? 'مێژووی صورت‌وەزعییەتە قۆناغییەکان و تسویە' : language === 'en' ? 'Interim Settlements & Progress Billings History' : 'تاریخچه صورت‌وضعیت‌های مرحله‌ای و اسناد تسویه'}</span>
                </div>
                <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-lg bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20">
                  {settlementsList.length} {language === 'ku' ? 'صورت‌وەزعییەت' : language === 'en' ? 'vouchers' : 'سند'}
                </span>
              </div>

              <div className="space-y-3">
                {settlementsList.map((stl, i) => {
                  const isFinalStl = stl.settlementType === 'final';
                  const pSummary = getContractSettlementPaymentSummary(stl);
                  const isHistoryExpanded = expandedHistorySettlementId === (stl.id || i);

                  return (
                    <div
                      key={stl.id || i}
                      className={`p-3.5 sm:p-4 rounded-2xl border space-y-3 text-xs transition-all ${
                        isFinalStl
                          ? 'bg-teal-500/5 border-teal-500/25'
                          : 'bg-sky-500/5 border-sky-500/20'
                      }`}
                    >
                      {/* Top Header Row */}
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                          <span className={`px-2 py-0.5 rounded-md font-mono font-bold text-[10px] ${
                            isFinalStl
                              ? 'bg-teal-500/20 text-teal-700 dark:text-teal-300'
                              : 'bg-sky-500/20 text-sky-700 dark:text-sky-300'
                          }`}>
                            #{stl.settlementNumber || i + 1}
                          </span>
                          <span className="font-black text-slate-900 dark:text-white">
                            {stl.title || (isFinalStl 
                              ? (language === 'ku' ? 'صورت‌وەزعییەتی کۆتایی' : language === 'en' ? 'Final Settlement' : 'صورت‌وضعیت قطعی') 
                              : (language === 'ku' ? `قۆناغی #${stl.settlementNumber || i + 1}` : language === 'en' ? `Stage #${stl.settlementNumber || i + 1}` : `صورت‌وضعیت مرحله ${stl.settlementNumber || i + 1}`)
                            )}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            isFinalStl
                              ? 'bg-teal-500/15 text-teal-700 dark:text-teal-300'
                              : 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                          }`}>
                            {isFinalStl ? (language === 'ku' ? 'کۆتایی' : language === 'en' ? 'Final' : 'قطعی') : (language === 'ku' ? 'قۆناغی' : language === 'en' ? 'Interim' : 'موقت')}
                          </span>

                          {stl.milestoneTitle && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20">
                              {stl.milestoneTitle}
                            </span>
                          )}

                          {/* Payment status badge */}
                          {pSummary.status === 'paid' ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>{language === 'ku' ? 'تسویەی تەواو' : language === 'en' ? 'Fully Paid' : 'تسویه کامل'}</span>
                            </span>
                          ) : pSummary.status === 'partial' ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/20 flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              <span>{language === 'ku' ? `پارەدانی بەشەکی (${pSummary.percent}٪)` : language === 'en' ? `Partial (${pSummary.percent}%)` : `پرداخت مرحله‌ای (${pSummary.percent}٪)`}</span>
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/20 flex items-center gap-1">
                              <AlertCircle className="w-3 h-3" />
                              <span>{language === 'ku' ? 'چاوەڕوانی فەرمانی پارەدان' : language === 'en' ? 'Pending Payment Order' : 'در انتظار دستور پرداخت'}</span>
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-mono text-slate-400">
                            {stl.date ? formatDateDisplay(stl.date, language, numberFormat, calendarType) : '---'}
                          </span>
                          {stl.voucherNumber && (
                            <span className="px-2 py-0.5 rounded-md font-mono font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] border border-slate-200 dark:border-slate-700">
                              {stl.voucherNumber}
                            </span>
                          )}
                        </div>
                      </div>

                      {stl.notes && (
                        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                          {stl.notes}
                        </p>
                      )}

                      {/* Financial figures grid */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-200/50 dark:border-slate-700/50 text-[11px]">
                        <div>
                          <span className="text-slate-400 text-[10px]">{language === 'ku' ? 'کارکردی ناخالص:' : language === 'en' ? 'Gross:' : 'کارکرد ناخالص:'}</span>
                          <div className="font-mono font-bold text-slate-800 dark:text-slate-200">{formatAmount(stl.grossWorkAmount, currency)}</div>
                        </div>

                        <div>
                          <span className="text-slate-400 text-[10px]">{language === 'ku' ? 'کسورات:' : language === 'en' ? 'Deductions:' : 'کسورات مرحله:'}</span>
                          <div className="font-mono font-bold text-rose-500">
                            -{formatAmount((stl.totalAdvances || 0) + (stl.totalBackcharges || 0) + (stl.totalExtraDeductions || 0) + (stl.totalDelayPenalty || 0) + (stl.retentionAmount || 0) + (stl.insuranceAmount || 0), currency)}
                          </div>
                        </div>

                        <div>
                          <span className="text-slate-400 text-[10px]">{language === 'ku' ? 'خاڵسی پەسەندکراو:' : language === 'en' ? 'Approved Net:' : 'خالص تاییدشده:'}</span>
                          <div className="font-mono font-bold text-sky-600 dark:text-sky-400">{formatAmount(pSummary.netPayable, currency)} {currency}</div>
                        </div>

                        <div>
                          <span className="text-slate-400 text-[10px]">{language === 'ku' ? 'باڵانسی ماوە:' : language === 'en' ? 'Remaining Balance:' : 'مانده قابل پرداخت:'}</span>
                          <div className={`font-mono font-black ${pSummary.remaining > 0 ? 'text-teal-600 dark:text-teal-400' : 'text-slate-400'}`}>
                            {formatAmount(pSummary.remaining, currency)} {currency}
                          </div>
                        </div>
                      </div>

                      {/* Delay Penalty Banner (درآمد حاصل از خسارت کارگاه - معین ۶۱۰۳) */}
                      {stl.totalDelayPenalty > 0 && (
                        <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[11px] flex items-center justify-between text-amber-800 dark:text-amber-200">
                          <span className="flex items-center gap-1.5 font-bold">
                            <Scale className="w-3.5 h-3.5 text-amber-600" />
                            <span>
                              {language === 'ku'
                                ? `سزای ${stl.delayDays || 0} ڕۆژ دواکەوتن (داهاتی پڕۆژە - معین ۶۱۰۳):`
                                : language === 'en'
                                ? `Delay penalty for ${stl.delayDays || 0} days (Revenue GL 6103):`
                                : `کسر جریمه ${stl.delayDays || 0} روز تاخیر (درآمد ناشی از خسارات کارگاه - معین ۶۱۰۳):`}
                            </span>
                          </span>
                          <span className="font-mono font-black" dir="ltr">
                            -{formatAmount(stl.totalDelayPenalty, currency)} {currency}
                          </span>
                        </div>
                      )}

                      {/* CEO Waiver Notice if waived */}
                      {stl.isWaived && (
                        <div className="p-2.5 rounded-xl bg-teal-500/10 border border-teal-500/20 text-[11px] flex items-center justify-between text-teal-800 dark:text-teal-200">
                          <span className="flex items-center gap-1.5 font-bold">
                            <ShieldCheck className="w-3.5 h-3.5 text-teal-600" />
                            <span>
                              {language === 'ku'
                                ? 'سزای دواکەوتن بە فەرمانی بەڕێوەبەری گشتی بەخشراوە'
                                : language === 'en'
                                ? 'Delay penalty waived by CEO approval'
                                : 'جریمه دیرکرد مشمول بخشودگی مصوب مدیرعامل'}
                            </span>
                            {stl.waiverReason && <span className="font-normal opacity-85">({stl.waiverReason})</span>}
                          </span>
                          <span className="font-mono font-bold text-teal-600 dark:text-teal-400">
                            0 {currency}
                          </span>
                        </div>
                      )}

                      {/* Payment Action Bar & History Toggle */}
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/50 dark:border-slate-700/50 flex-wrap">
                        <div className="flex items-center gap-2">
                          {pSummary.transactions.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setExpandedHistorySettlementId(isHistoryExpanded ? null : (stl.id || i))}
                              className="text-[11px] font-bold text-sky-600 dark:text-sky-400 hover:underline flex items-center gap-1"
                            >
                              <span>{language === 'ku' ? `مێژووی پارەدانەکان (${pSummary.transactions.length})` : language === 'en' ? `Payment History (${pSummary.transactions.length})` : `ریز واریزی‌ها (${pSummary.transactions.length} قسط)`}</span>
                              {isHistoryExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          {pSummary.remaining > 0 ? (
                            <button
                              type="button"
                              onClick={() => setPayingSettlement(stl)}
                              className="px-3 py-1.5 rounded-xl font-bold text-xs bg-teal-600 hover:bg-teal-500 text-white shadow-sm flex items-center gap-1.5 active:scale-95 transition-all"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              <span>{language === 'ku' ? 'تۆمارکردنی پارەدانی دارایی' : language === 'en' ? 'Disburse Payment' : 'ثبت پرداخت مالی'}</span>
                            </button>
                          ) : (
                            <span className="text-[10px] px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-1 border border-emerald-500/20">
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>{language === 'ku' ? 'تەواوی پارە دراوە' : language === 'en' ? '100% Settled' : '۱۰۰٪ تسویه شده'}</span>
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Expandable Payment History Sub-Panel */}
                      {isHistoryExpanded && pSummary.transactions.length > 0 && (
                        <div className="p-2.5 rounded-xl bg-slate-100/70 dark:bg-slate-800/70 space-y-1.5 mt-2 animate-in fade-in duration-150">
                          {pSummary.transactions.map((tx, txIdx) => (
                            <div
                              key={tx.paymentId || txIdx}
                              className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/60 dark:border-slate-800 flex items-center justify-between text-[11px]"
                            >
                              <div className="flex items-center gap-2">
                                <span className="w-5 h-5 rounded-md bg-teal-500/10 text-teal-600 font-mono font-bold text-[10px] flex items-center justify-center">
                                  #{txIdx + 1}
                                </span>
                                <div>
                                  <span className="font-bold text-slate-800 dark:text-slate-200">
                                    {tx.accountName || 'خزانه‌داری'} ({tx.paymentMethod === 'bank' ? 'بانک' : tx.paymentMethod === 'cheque' ? 'چک' : 'صندوق'})
                                  </span>
                                  <span className="text-[10px] text-slate-400 font-mono ltr:ml-2 rtl:mr-2">
                                    {tx.date ? formatDateDisplay(tx.date, language, numberFormat, calendarType) : '---'}
                                  </span>
                                  {tx.trackingCode && (
                                    <span className="text-[10px] text-slate-500 ltr:ml-2 rtl:mr-2">
                                      کد پیگیری: {tx.trackingCode}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                                {formatAmount(tx.amount, currency)} {currency}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Live Crew Day-Labor Attendance Card */}
          <div className="p-4 sm:p-6 ks-glass-card space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200/80 dark:border-slate-800">
              <div className="flex items-center gap-2 text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                <div className="w-7 h-7 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center">
                  <Users className="w-4 h-4" />
                </div>
                <span>{language === 'ku' ? 'پوختەی کارکردی زیندوی تیمی ڕۆژموزد' : language === 'en' ? 'Live Crew Day-Labor Attendance (Calendar)' : 'کارکرد زنده اکیپ روزمزد در تقویم کارگاه'}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/25 font-mono">
                  {crewAttendance?.totalDays || 0} {language === 'ku' ? 'ڕۆژ-کرێکار' : language === 'en' ? 'man-days' : 'نفر-روز'}
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
                  {language === 'ku' ? 'زیندوو' : language === 'en' ? 'Live' : 'زنده و برخط'}
                </span>
              </div>
            </div>

            {crewAttendance && (crewAttendance.totalDays > 0 || crewAttendance.crewWorkers?.length > 0) ? (
              <div className="space-y-4 pt-1">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
                  <div className="p-3 sm:p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-center space-y-0.5">
                    <span className="block text-[10px] sm:text-xs text-slate-500 dark:text-slate-400 font-medium">
                      {language === 'ku' ? 'کۆی ڕۆژ-کرێکار (گشتی)' : language === 'en' ? 'Total Man-Days' : 'مجموع نفر-روز (تسویه‌نشده)'}
                    </span>
                    <span className="text-base sm:text-lg font-black text-amber-600 dark:text-amber-400 font-mono">
                      {crewAttendance.totalDays}
                    </span>
                  </div>
                  <div className="p-3 sm:p-4 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 text-center space-y-0.5">
                    <span className="block text-[10px] sm:text-xs text-indigo-600 dark:text-indigo-400 font-bold">
                      {language === 'ku' ? 'ڕۆژەکانی وەستاکاران' : language === 'en' ? 'Master Days' : 'کارکرد استادکاران'}
                    </span>
                    <span className="text-base sm:text-lg font-black text-indigo-600 dark:text-indigo-400 font-mono">
                      {crewAttendance.masterDays} {language === 'ku' ? 'ڕۆژ' : language === 'en' ? 'days' : 'روز'}
                    </span>
                  </div>
                  <div className="p-3 sm:p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-center space-y-0.5">
                    <span className="block text-[10px] sm:text-xs text-emerald-600 dark:text-emerald-400 font-bold">
                      {language === 'ku' ? 'ڕۆژەکانی کرێکاران' : language === 'en' ? 'Worker Days' : 'کارکرد کارگران'}
                    </span>
                    <span className="text-base sm:text-lg font-black text-emerald-600 dark:text-emerald-400 font-mono">
                      {crewAttendance.workerDays} {language === 'ku' ? 'ڕۆژ' : language === 'en' ? 'days' : 'روز'}
                    </span>
                  </div>
                  <div className="p-3 sm:p-4 rounded-2xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-center space-y-0.5">
                    <span className="block text-[10px] sm:text-xs text-slate-500 dark:text-slate-400 font-medium">
                      {language === 'ku' ? 'ارزشی دەستحەق' : language === 'en' ? 'Gross Wages Value' : 'ارزش دستمزد پرسنل'}
                    </span>
                    <span className="text-xs sm:text-sm font-black text-slate-900 dark:text-white font-mono" dir="ltr">
                      {formatAmount(crewAttendance.totalGrossWage, currency)} {currency}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/60 dark:border-slate-700/60 text-xs text-slate-400 italic">
                {language === 'ku'
                  ? 'هیچ کارکردێکی ڕۆژانە لە ڕۆژژمێردا بۆ کارمەندانی ئەم اکیپە نەدۆزرایەوە.'
                  : language === 'en'
                  ? 'No attendance records logged for this crew in the calendar yet.'
                  : 'هیچ کارکرد روزمزدی در تقویم برای اعضای این اکیپ در این بازه تاریخی یافت نشد.'}
              </div>
            )}
          </div>

          {/* Backcharges Commitments & Terms */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 sm:p-5 ks-glass-card space-y-3">
              <span className="text-xs sm:text-sm font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                <Utensils className="w-4 h-4 text-emerald-500" />
                <span>{language === 'ku' ? 'بەرپرسیاریەتی خەرجییەکانی لاوەکی' : language === 'en' ? 'Site Expenses Responsibility' : 'تعهدات هزینه‌های جانبی کارگاه'}</span>
              </span>
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-300 py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span>{language === 'ku' ? 'خواردنی تیم:' : language === 'en' ? 'Food & Catering:' : 'غذا و پذیرایی اکیپ:'}</span>
                  <span className="font-bold">{contract.backchargeCommitments?.food === 'contractor' ? (language === 'ku' ? 'پای پەیمانکار' : language === 'en' ? 'Contractor' : 'پای پیمانکار') : (language === 'ku' ? 'پای کارگە' : language === 'en' ? 'Workshop' : 'پای کارگاه')}</span>
                </div>
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-300 py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span>{language === 'ku' ? 'شوێنی مانەوە:' : language === 'en' ? 'Lodging & Housing:' : 'اسکان و خوابگاه پرسنل:'}</span>
                  <span className="font-bold">{contract.backchargeCommitments?.lodging === 'contractor' ? (language === 'ku' ? 'پای پەیمانکار' : language === 'en' ? 'Contractor' : 'پای پیمانکار') : (language === 'ku' ? 'پای کارگە' : language === 'en' ? 'Workshop' : 'پای کارگاه')}</span>
                </div>
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-300 py-1.5">
                  <span>{language === 'ku' ? 'هاتوچۆ و ترابەری:' : language === 'en' ? 'Transportation:' : 'ایاب و ذهاب و ترابری:'}</span>
                  <span className="font-bold">{contract.backchargeCommitments?.transport === 'contractor' ? (language === 'ku' ? 'پای پەیمانکار' : language === 'en' ? 'Contractor' : 'پای پیمانکار') : (language === 'ku' ? 'پای کارگە' : language === 'en' ? 'Workshop' : 'پای کارگاه')}</span>
                </div>
              </div>
            </div>

            <div className="p-4 sm:p-5 ks-glass-card space-y-2.5">
              <span className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                {language === 'ku' ? 'مەرج و تێبینییەکان' : language === 'en' ? 'Terms & Notes' : 'شرایط و توضیحات تکمیلی'}
              </span>
              <p className="text-xs text-slate-600 dark:text-slate-400 whitespace-pre-wrap leading-relaxed">
                {contract.terms || (language === 'ku' ? 'هیچ مەرجێکی تایبەت تۆمار نەکراوە.' : language === 'en' ? 'No specific terms recorded.' : 'شرایط اختصاصی خاصی ثبت نشده است.')}
              </p>
            </div>
          </div>

        </div>
      </LiquidGlassModal>

      {/* Add Contract Amendment Modal */}
      {isAmendmentModalOpen && (
        <AddContractAmendmentModal
          isOpen={isAmendmentModalOpen}
          onClose={() => setIsAmendmentModalOpen(false)}
          contract={contract}
          onSuccess={(result) => {
            // Live Dexie query will automatically update contract details
          }}
        />
      )}

      {/* Contract Settlement Payment Modal */}
      {payingSettlement && (
        <ContractSettlementPaymentModal
          isOpen={Boolean(payingSettlement)}
          onClose={() => setPayingSettlement(null)}
          contract={contract}
          settlement={payingSettlement}
          onPaymentSuccess={() => {
            setPayingSettlement(null);
          }}
        />
      )}

      {/* Unified KarSync Print Preview Modal */}
      <PrintPreviewModal
        isOpen={isPrintOpen}
        onClose={() => setIsPrintOpen(false)}
        title={contract.title || (language === 'ku' ? 'گرێبەست' : language === 'en' ? 'Contract Summary' : 'خلاصه قرارداد')}
        defaultPaperSize="A4"
        defaultOrientation="portrait"
        renderDocument={(effectivePrefs) => {
          const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
          const dateStr = nowStr.slice(0, 10).replace(/-/g, '/');
          const statusTxt = isCompleted
            ? (language === 'ku' ? 'تەواوکراو' : language === 'en' ? 'Completed' : 'خاتمه‌یافته')
            : isActive
            ? (language === 'ku' ? 'چالاک' : language === 'en' ? 'Active' : 'فعال')
            : (contract.status || '—');
          const itemsRows = Array.isArray(contract.items)
            ? contract.items.map((it, idx) => ({
                id: it.id || idx,
                title: it.title || it.description || it.name || '—',
                unit: it.unit || '—',
                qty: it.quantity ?? it.estimatedQuantity ?? '—',
                price: it.unitPrice != null ? formatAmount(it.unitPrice, currency) : '—',
                total: it.totalPrice != null ? formatAmount(it.totalPrice, currency) : (it.amount != null ? formatAmount(it.amount, currency) : '—')
              }))
            : [];
          const settlementsRows = Array.isArray(contract.settlements)
            ? contract.settlements.map((s, idx) => ({
                id: s.id || idx,
                date: s.date ? formatDateDisplay(s.date, calendarType, numberFormat) : '—',
                title: s.title || s.notes || (language === 'ku' ? `صورت‌وەزعییەت ${idx + 1}` : language === 'en' ? `Settlement #${idx + 1}` : `صورت‌وضعیت ${idx + 1}`),
                amount: formatAmount(s.netPayable ?? s.grossAmount ?? s.amount ?? 0, currency),
                tone: 'outflow'
              }))
            : [];

          return (
            <PrintDocument
              language={language}
              paperSize={effectivePrefs.paperSize}
              orientation={effectivePrefs.orientation}
              colorMode={effectivePrefs.colorMode}
            >
              <div>
                <PrintHeader
                  language={language}
                  companyName="KarSync"
                  projectName={currentProject?.name || ''}
                  title={contract.title || (language === 'ku' ? 'گرێبەستی کار' : language === 'en' ? 'Contract Summary' : 'برگ مشخصات و وضعیت قرارداد')}
                  subtitle={contract.counterpartyName || ''}
                  docNumber={contract.contractNumber || String(contract.id || '')}
                  dateText={dateStr}
                  qrValue={`KARSYNC-CTR-${contract.contractNumber || contract.id}`}
                  showLogo={effectivePrefs.showLogo}
                  showQr={effectivePrefs.showQr}
                  colorMode={effectivePrefs.colorMode}
                  paperSize={effectivePrefs.paperSize}
                />
                <PrintMetaGrid
                  columns={3}
                  items={[
                    { key: 'cp', label: language === 'ku' ? 'پەیمانکار / لایەنی گرێبەست' : language === 'en' ? 'Contractor / Party' : 'طرف قرارداد', value: contract.counterpartyName || '—' },
                    { key: 'st', label: language === 'ku' ? 'دۆخ' : language === 'en' ? 'Status' : 'وضعیت', value: statusTxt },
                    { key: 'start', label: language === 'ku' ? 'بەرواری دەستپێک' : language === 'en' ? 'Start Date' : 'تاریخ شروع', value: contract.startDate ? formatDateDisplay(contract.startDate, calendarType, numberFormat) : '—', mono: true },
                    { key: 'end', label: language === 'ku' ? 'بەرواری کۆتایی' : language === 'en' ? 'Estimated End' : 'پایان برآوردی', value: contract.estimatedEndDate ? formatDateDisplay(contract.estimatedEndDate, calendarType, numberFormat) : '—', mono: true },
                    { key: 'pen', label: language === 'ku' ? 'سزای دواکەوتنی ڕۆژانە' : language === 'en' ? 'Delay Penalty / Day' : 'جریمه تأخیر روزانه', value: contract.delayPenaltyPerDay ? formatCurrency(contract.delayPenaltyPerDay, currency, language) : '—', mono: true },
                    { key: 'type', label: language === 'ku' ? 'جۆری گرێبەست' : language === 'en' ? 'Contract Type' : 'نوع قرارداد', value: contract.type || '—' }
                  ]}
                />
                <PrintSummaryStrip
                  colorMode={effectivePrefs.colorMode}
                  items={[
                    { key: 'est', label: language === 'ku' ? 'کۆی برآوردی گرێبەست' : language === 'en' ? 'Estimated Total' : 'مبلغ کل قرارداد', value: formatCurrency(contract.totalEstimatedAmount || 0, currency, language), tone: 'accent' },
                    { key: 'gross', label: language === 'ku' ? 'کۆی صورت‌وەزعییەت' : language === 'en' ? 'Total Settled' : 'جمع صورت‌وضعیت‌ها', value: formatCurrency(progress?.totalSettledGross || 0, currency, language), tone: 'outflow' },
                    { key: 'rem', label: language === 'ku' ? 'ماوەی گرێبەست' : language === 'en' ? 'Remaining' : 'مانده تعهد', value: formatCurrency(Math.max(0, (Number(contract.totalEstimatedAmount) || 0) - (Number(progress?.totalSettledGross) || 0)), currency, language) }
                  ]}
                />
                {itemsRows.length > 0 && (
                  <PrintTable
                    colorMode={effectivePrefs.colorMode}
                    compact={effectivePrefs.paperSize === 'A5'}
                    columns={[
                      { key: 'title', label: language === 'ku' ? 'بڕگەی کار' : language === 'en' ? 'Line Item' : 'شرح آیتم' },
                      { key: 'unit', label: language === 'ku' ? 'یەکە' : language === 'en' ? 'Unit' : 'واحد', width: '65px', align: 'center' },
                      { key: 'qty', label: language === 'ku' ? 'بڕ' : language === 'en' ? 'Qty' : 'مقدار', width: '65px', align: 'end', mono: true },
                      { key: 'price', label: language === 'ku' ? 'نرخ' : language === 'en' ? 'Unit Price' : 'فی واحد', width: '100px', align: 'end', mono: true },
                      { key: 'total', label: language === 'ku' ? 'کۆ' : language === 'en' ? 'Total' : 'جمع کل', width: '115px', align: 'end', mono: true }
                    ]}
                    rows={itemsRows}
                  />
                )}
                {settlementsRows.length > 0 && (
                  <PrintTable
                    colorMode={effectivePrefs.colorMode}
                    compact={effectivePrefs.paperSize === 'A5'}
                    columns={[
                      { key: 'date', label: language === 'ku' ? 'بەروار' : language === 'en' ? 'Date' : 'تاریخ', width: '95px', mono: true },
                      { key: 'title', label: language === 'ku' ? 'صورت‌وەزعییەت' : language === 'en' ? 'Settlement' : 'شرح صورت‌وضعیت' },
                      { key: 'amount', label: language === 'ku' ? 'بڕی پارە' : language === 'en' ? 'Amount' : 'مبلغ', width: '125px', align: 'end', mono: true, toneKey: 'tone' }
                    ]}
                    rows={settlementsRows}
                  />
                )}
                {contract.terms && (
                  <div className="ks-print-keep-together mb-3 p-3 rounded-xl border border-slate-200 bg-slate-50/50 text-[10.5px] leading-relaxed whitespace-pre-wrap">
                    <div className="font-bold text-slate-800 mb-1">
                      {language === 'ku' ? 'مەرج و تێبینییەکان' : language === 'en' ? 'Terms & Notes' : 'شرایط و توضیحات تکمیلی'}
                    </div>
                    <div className="text-slate-700">{contract.terms}</div>
                  </div>
                )}
              </div>
              <div>
                <PrintSignatures
                  language={language}
                  preset="contract"
                  showSignatures={effectivePrefs.showSignatures}
                />
                <PrintFooter
                  language={language}
                  printedAtText={nowStr}
                  showFooter={effectivePrefs.showFooter}
                />
              </div>
            </PrintDocument>
          );
        }}
      />
    </>
  );
}
