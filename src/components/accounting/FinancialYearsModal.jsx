import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Calendar,
  CalendarDays,
  Plus,
  CheckCircle2,
  Lock,
  Unlock,
  Edit3,
  Trash2,
  X,
  AlertTriangle,
  Sparkles,
  Check,
  ShieldAlert,
  ArrowRight,
  ArrowLeft,
  RefreshCw,
  FileCheck2,
  Landmark,
  TrendingUp,
  TrendingDown,
  Eye,
  History,
  Layers,
  Users,
  Receipt
} from 'lucide-react';
import { db } from '../../db/db';
import { useLanguage } from '../../i18n/LanguageContext';
import { useAuth, usePermissions } from '../../context/AuthContext';
import { formatAmount, getCurrencySymbol } from '../../utils/formatters';
import { LiquidGlassModal } from '../ui/LiquidGlassModal';
import {
  getFinancialYears,
  ensureDefaultFinancialYears,
  createFinancialYear,
  updateFinancialYear,
  setActiveFinancialYear,
  getPreCloseAuditSummary,
  approveAllDraftsInFinancialYear,
  closeFinancialYear,
  reopenFinancialYear,
  recalculateOpeningSnapshot,
  deleteFinancialYear,
  getPresetFinancialYear,
  getFinancialYearDisplayTitle,
  gregorianToJalali,
  formatIsoDateForCalendar
} from '../../services/financialYearService';

const COPY = {
  fa: {
    modalTitle: 'مدیریت دوره‌ها و سال‌های مالی',
    modalSubtitle: 'تعریف دوره‌های مالی بدون همپوشانی، بستن قطعی دفاتر با سند اختتامیه/افتتاحیه و کنترل قفل حسابداری',
    workspaceBadge: 'سراسری فضای کاری',
    activeBadge: 'سال مالی جاری',
    openStatus: 'باز و فعال',
    closedStatus: 'بسته‌شده (قفل)',
    jalaliCal: 'هجری شمسی',
    gregorianCal: 'میلادی (Gregorian)',
    btnNewYear: 'تعریف سال مالی جدید',
    btnSetActive: 'تنظیم به‌عنوان سال جاری',
    btnCloseYear: 'ویزارد بستن سال مالی',
    btnReopenYear: 'بازگشایی (Admin)',
    btnViewSnapshot: 'تراز اختتامیه',
    btnEdit: 'ویرایش',
    btnDelete: 'حذف',
    btnClose: 'بستن',
    btnCancel: 'انصراف',
    btnSave: 'ذخیره سال مالی',
    btnUpdate: 'ذخیره تغییرات',
    btnNextStep: 'مرحله بعد: پیش‌نمایش تراز اختتامیه',
    btnPrevStep: 'بازگشت به پیش‌بررسی',
    btnExecuteClose: 'بستن قطعی و انتقال افتتاحیه',
    btnApproveAllDrafts: 'تایید گروهی تمام اسناد موقت',
    btnRecalcOpening: 'به‌روزرسانی مانده افتتاحیه',
    btnConfirmReopen: 'تایید بازگشایی و ثبت در تاریخچه',
    summaryTotalYears: 'کل دوره‌ها',
    summaryOpenYears: 'دوره‌های باز',
    summaryClosedYears: 'دوره‌های بسته‌شده',
    activeCardLabel: 'سال مالی فعال و پیش‌فرض حسابداری',
    openingVoucherLabel: 'سند افتتاحیه',
    closingVoucherLabel: 'سند اختتامیه',
    needsRecalcBanner: 'سال مالی قبلی پس از بستن بازگشایی شده است؛ مانده افتتاحیه این دوره نیاز به همگام‌سازی مجدد دارد.',
    recalcSuccess: 'مانده افتتاحیه سال مالی با موفقیت به‌روزرسانی شد.',
    createFormTitle: 'تعریف دوره / سال مالی جدید',
    editFormTitle: 'ویرایش مشخصات سال مالی',
    calendarTypeLabel: 'تقویم مبنا',
    quickPresetsLabel: 'پیش‌تنظیم سریع ۱۲ ماهه:',
    titleLabel: 'عنوان سال مالی',
    titlePlaceholder: 'مثال: سال مالی ۱۴۰۵ یا Fiscal Year 2026',
    startDateLabel: 'تاریخ شروع (میلادی معادل)',
    endDateLabel: 'تاریخ پایان (میلادی معادل)',
    displayRangeLabel: 'بازه نمایشی دوره:',
    descriptionLabel: 'توضیحات و یادداشت دوره',
    descriptionPlaceholder: 'توضیحات اختیاری درباره این دوره مالی...',
    makeDefaultLabel: 'تنظیم به‌عنوان سال مالی پیش‌فرض و جاری',
    nonOverlapHint: 'بازه تاریخی انتخاب‌شده نباید با سایر سال‌های مالی همپوشانی داشته باشد (امکان تعریف دوره ۶ ماهه یا سفارشی نیز وجود دارد).',
    emptyYears: 'هیچ سال مالی ثبت نشده است. برای شروع روی «تعریف سال مالی جدید» کلیک کنید.',
    accessDeniedTitle: 'محدودیت دسترسی حسابداری',
    accessDeniedDesc: 'تنها کاربران دارای مجوز مدیریت حسابداری مجاز به تعریف یا بستن سال‌های مالی هستند.',
    // Closing Wizard
    wizardTitle: 'ویزارد بستن قطعی سال مالی',
    wizardStep1: '۱. پیش‌بررسی و کنترل اسناد',
    wizardStep2: '۲. تراز اختتامیه و انتقال مانده',
    loadingAudit: 'در حال محاسبه تراز اختتامیه و بررسی اسناد دوره...',
    draftsCheckTitle: 'کنترل اسناد موقت (تاییدنشده)',
    draftsZeroOk: 'عالی! هیچ سند موقت تاییدنشده‌ای در این دوره وجود ندارد و دفاتر آماده بستن هستند.',
    draftsFoundWarn: (cnt) => `${cnt} سند موقت تاییدنشده در این دوره وجود دارد. پیش از بستن قطعی، تمام اسناد باید تایید نهایی شوند.`,
    draftBreakdownIncomes: 'واریزی‌ها',
    draftBreakdownExpenses: 'هزینه‌ها',
    draftBreakdownPayments: 'پرداختی‌ها',
    draftBreakdownTransfers: 'انتقال‌ها',
    draftBreakdownLoans: 'وام‌ها',
    openChequesLabel: 'چک‌های باز / در جریان',
    overdueChequesLabel: 'چک‌های سررسیدگذشته',
    openLoansLabel: 'وام‌های باز پرسنل',
    periodTxCountLabel: 'کل تراکنش‌های دوره',
    closingAccountsTitle: 'جدول مانده پایان دوره حساب‌ها و صندوق‌ها (قابل انتقال به سال جدید)',
    colAccount: 'حساب / صندوق',
    colOpening: 'افتتاحیه',
    colTurnover: 'گردش خالص دوره',
    colClosing: 'مانده پایانی (اختتامیه)',
    pnlSummaryTitle: 'خلاصه سود و زیان و انتقال به سود انباشته',
    totalIncomeLabel: 'جمع درآمدها',
    totalExpenseLabel: 'جمع هزینه‌ها و دستمزد',
    netProfitLossLabel: 'سود / زیان خالص دوره',
    retainedBeforeLabel: 'سود انباشته ابتدای دوره',
    retainedAfterLabel: 'سود انباشته پایان دوره',
    totalCashBankLabel: 'جمع نقدینگی پایانی خزانه',
    autoInitNextYearLabel: 'ایجاد / به‌روزرسانی خودکار سال مالی بعدی همراه با انتقال مانده افتتاحیه',
    closingNotesLabel: 'یادداشت و مصوبات اختتامیه',
    closingNotesPlaceholder: 'توضیحات، مصوبات مدیریت یا نکات حسابرسی اختتامیه دوره...',
    // Reopen Modal
    reopenTitle: 'بازگشایی کنترل‌شده سال مالی بسته‌شده',
    reopenWarning: 'بازگشایی این سال مالی در تاریخچه حسابرسی (Audit Log) ثبت شده و مانده افتتاحیه سال مالی بعدی را جهت همگام‌سازی مجدد علامت‌گذاری می‌کند.',
    reopenReasonLabel: 'دلیل بازگشایی (الزامی)',
    reopenReasonPlaceholder: 'مثال: ثبت فاکتور اصلاحی جاافتاده مربوط به ماه پایانی دوره...',
    reopenAdminOnly: 'فقط مدیر اصلی سیستم (Admin) مجاز به بازگشایی سال مالی بسته‌شده است.',
    // Snapshot Modal
    snapshotTitle: 'گزارش سند اختتامیه سال مالی',
    closedAtLabel: 'تاریخ بستن:',
    closedByLabel: 'توسط:',
    reopenHistoryTitle: 'تاریخچه بازگشایی‌های قبلی',
    // Notifications
    toastCreated: 'سال مالی جدید با موفقیت ایجاد شد.',
    toastUpdated: 'مشخصات سال مالی با موفقیت به‌روزرسانی شد.',
    toastActivated: 'سال مالی جاری با موفقیت تغییر یافت.',
    toastClosedWithNext: (oldT, newT) => `سال مالی «${oldT}» بسته شد و مانده‌ها به «${newT}» منتقل گردید.`,
    toastClosedOnly: (oldT) => `سال مالی «${oldT}» با موفقیت بسته و دفاتر قفل شدند.`,
    toastReopened: 'سال مالی با موفقیت بازگشایی شد و در تاریخچه ثبت گردید.',
    toastDeleted: 'سال مالی با موفقیت حذف شد.',
    toastApprovedDrafts: (cnt) => `${cnt} سند موقت با موفقیت تایید نهایی و شماره‌گذاری دائم شدند.`,
    confirmDeleteTitle: 'آیا از حذف این سال مالی اطمینان دارید؟',
    confirmDeleteDesc: 'فقط تعریف دوره مالی حذف می‌شود و تراکنش‌های ثبت‌شده از بین نمی‌روند.',
    btnConfirmDelete: 'تایید حذف دوره',
    errorGeneric: 'خطا در انجام عملیات سال مالی',
    presetPrefix: 'سال',
    noAccounts: 'هیچ حساب بانکی یا صندوقی ثبت نشده است.',
    unsettledPayrollLabel: 'کارکردهای تسویه‌نشده (انتقال به سال بعد)',
    unsettledPayrollTitle: 'کارکردهای تسویه‌نشده پرسنل (منتقل‌شونده به اول دوره سال جدید)',
    unsettledPayrollSubtitle: 'این کارکردها و مساعده‌های باز تسویه‌نشده، به عنوان مانده اول دوره به سال مالی بعدی منتقل می‌شوند تا هنگام تسویه در سال جدید محفوظ بمانند.',
    unsettledPayrollNone: 'همه کارکردهای پرسنل تا پایان این دوره تسویه شده‌اند و معوقه‌ای برای انتقال به سال بعد وجود ندارد.',
    unpaidExpensesLabel: 'فاکتورها و صورت‌وضعیت‌های پرداخت‌نشده',
    colWorker: 'پرسنل',
    colDaysLogs: 'روز / ثبت',
    colGrossWage: 'ناخالص کارکرد',
    colOpenAdvances: 'مساعده باز',
    colCarryNet: 'مانده قابل انتقال',
    totalCarryPayrollLabel: 'جمع خالص مطالبات معوق پرسنل (اول دوره جدید)',
    workersCountUnit: (n) => `${n} نفر`,
    logsCountUnit: (n) => `${n} ثبت`,
    daysUnit: 'روز',
    draftListTitle: 'لیست اسناد موقت شناسایی‌شده:'
  },
  ku: {
    modalTitle: 'بەڕێوەبردنی ساڵ و خولە داراییەکان',
    modalSubtitle: 'پێناسەکردنی ساڵی دارایی بێ تێکەڵبوون، داخستنی کۆتایی بە بەڵگەی کردنەوە/داخستن و کۆنترۆڵی قفڵی ژمێریاری',
    workspaceBadge: 'سەرتاسەری فەزای کار',
    activeBadge: 'ساڵی دارایی ئێستا',
    openStatus: 'کراوە و چالاک',
    closedStatus: 'داخراو (قفڵکراو)',
    jalaliCal: 'کۆچی هەتاوی',
    gregorianCal: 'زاینی (Gregorian)',
    btnNewYear: 'پێناسەکردنی ساڵی نوێ',
    btnSetActive: 'دیاریکردن وەک ساڵی ئێستا',
    btnCloseYear: 'داخستنی ساڵی دارایی',
    btnReopenYear: 'کردنەوە (Admin)',
    btnViewSnapshot: 'تەرازی داخستن',
    btnEdit: 'دەستکاری',
    btnDelete: 'سڕینەوە',
    btnClose: 'داخستن',
    btnCancel: 'پاشگەزبوونەوە',
    btnSave: 'پاشەکەوتکردنی ساڵی دارایی',
    btnUpdate: 'پاشەکەوتکردنی گۆڕانکارییەکان',
    btnNextStep: 'قۆناغی دواتر: پێشبینینی تەرازی داخستن',
    btnPrevStep: 'گەڕانەوە بۆ پشکنینی سەرەتایی',
    btnExecuteClose: 'داخستنی کۆتایی و گواستنەوەی باڵانس',
    btnApproveAllDrafts: 'پەسەندکردنی گشت بەڵگە کاتییەکان',
    btnRecalcOpening: 'نوێکردنەوەی باڵانسی سەرەتایی',
    btnConfirmReopen: 'پەسەندکردنی کردنەوە و تۆمارکردن',
    summaryTotalYears: 'کۆی خولەکان',
    summaryOpenYears: 'خولە کراوەکان',
    summaryClosedYears: 'خولە داخراوەکان',
    activeCardLabel: 'ساڵی دارایی چالاک و بنەڕەتی ژمێریاری',
    openingVoucherLabel: 'بەڵگەی کردنەوە',
    closingVoucherLabel: 'بەڵگەی داخستن',
    needsRecalcBanner: 'ساڵی دارایی پێشوو دووبارە کراوەتەوە؛ باڵانسی سەرەتایی ئەم خولە پێویستی بە نوێکردنەوەیە.',
    recalcSuccess: 'باڵانسی سەرەتایی بە سەرکەوتوویی نوێکرایەوە.',
    createFormTitle: 'پێناسەکردنی ساڵ / خولی دارایی نوێ',
    editFormTitle: 'دەستکاریکردنی ساڵی دارایی',
    calendarTypeLabel: 'تەقویمی بنەڕەتی',
    quickPresetsLabel: 'ئامادەکراوی خێرای ١٢ مانگە:',
    titleLabel: 'ناونیشانی ساڵی دارایی',
    titlePlaceholder: 'نموونە: ساڵی دارایی ٢٠٢٦ یان ١٤٠٥',
    startDateLabel: 'بەرواری دەستپێک (زاینی)',
    endDateLabel: 'بەرواری کۆتایی (زاینی)',
    displayRangeLabel: 'ماوەی پیشاندراو:',
    descriptionLabel: 'تێبینی و ڕوونکردنەوەی خول',
    descriptionPlaceholder: 'تێبینی دڵخوازانە دەربارەی ئەم خولە داراییە...',
    makeDefaultLabel: 'دیاریکردن وەک ساڵی دارایی بنەڕەتی و چالاک',
    nonOverlapHint: 'بەروارەکان نابێت لەگەڵ ساڵە داراییەکانی تر تێکەڵ ببن (دەتوانیت خولی ٦ مانگە یان تایبەتیش دروست بکەیت).',
    emptyYears: 'هیچ ساڵێکی دارایی تۆمار نەکراوە. بۆ دەستپێکردن کرتە لە «پێناسەکردنی ساڵی نوێ» بکە.',
    accessDeniedTitle: 'سنووردارکردنی دەسەڵات',
    accessDeniedDesc: 'تەنها بەکارهێنەرانی خاوەن مۆڵەتی بەڕێوەبردنی ژمێریاری دەتوانن ساڵە داراییەکان ڕێکبخەن.',
    wizardTitle: 'ویزاردی داخستنی کۆتایی ساڵی دارایی',
    wizardStep1: '١. پشکنینی بەڵگەکان',
    wizardStep2: '٢. تەرازی داخستن و گواستنەوە',
    loadingAudit: 'خەریکە تەرازی داخستن و بەڵگەکانی خول هەژمار دەکرێن...',
    draftsCheckTitle: 'پشکنینی بەڵگە کاتییەکان (پەسەندنەکراو)',
    draftsZeroOk: 'نایابە! هیچ بەڵگەیەکی کاتی پەسەندنەکراو لەم خولەدا نییە و دەفتەرەکان ئامادەن بۆ داخستن.',
    draftsFoundWarn: (cnt) => `${cnt} بەڵگەی کاتی پەسەندنەکراو لەم خولەدا هەیە. پێش داخستن پێویستە هەموویان پەسەند بکرێن.`,
    draftBreakdownIncomes: 'داهاتەکان',
    draftBreakdownExpenses: 'خەرجییەکان',
    draftBreakdownPayments: 'پارەدانەکان',
    draftBreakdownTransfers: 'گواستنەوەکان',
    draftBreakdownLoans: 'قەرزەکان',
    openChequesLabel: 'چەکە کراوەکان',
    overdueChequesLabel: 'چەکە کات‌بەسەرچووەکان',
    openLoansLabel: 'قەرزە کراوەکانی کارمەندان',
    periodTxCountLabel: 'کۆی مامەڵەکانی خول',
    closingAccountsTitle: 'خشتەی باڵانسی کۆتایی سندوق و هەژمارە بانکییەکان',
    colAccount: 'هەژمار / سندوق',
    colOpening: 'سەرەتایی',
    colTurnover: 'گەڕانی خول',
    colClosing: 'باڵانسی کۆتایی',
    pnlSummaryTitle: 'پوختەی قازانج و زیان و گواستنەوە بۆ قازانجی کۆکراوە',
    totalIncomeLabel: 'کۆی داهاتەکان',
    totalExpenseLabel: 'کۆی خەرجی و مووچە',
    netProfitLossLabel: 'قازانج / زیانی پوختی خول',
    retainedBeforeLabel: 'قازانجی کۆکراوەی سەرەتا',
    retainedAfterLabel: 'قازانجی کۆکراوەی کۆتایی',
    totalCashBankLabel: 'کۆی نەختینەی کۆتایی',
    autoInitNextYearLabel: 'دروستکردن / نوێکردنەوەی خۆکاری ساڵی دارایی داهاتوو بە باڵانسی سەرەتاییەوە',
    closingNotesLabel: 'تێبینی و بڕیارەکانی داخستن',
    closingNotesPlaceholder: 'تێبینییەکانی داخستنی ساڵی دارایی...',
    reopenTitle: 'کردنەوەی کۆنترۆڵکراوی ساڵی دارایی داخراو',
    reopenWarning: 'کردنەوەی ئەم ساڵە لە تۆماری وردبینی (Audit Log) پاشەکەوت دەکرێت و باڵانسی سەرەتایی ساڵی داهاتوو بۆ نوێکردنەوە دیاری دەکات.',
    reopenReasonLabel: 'هۆکاری کردنەوە (پێویستە)',
    reopenReasonPlaceholder: 'نموونە: تۆمارکردنی پسووڵەی چاکسازی لە مانگی کۆتایی...',
    reopenAdminOnly: 'تەنها بەڕێوەبەری سەرەکی (Admin) دەتوانێت ساڵی دارایی داخراو بکاتەوە.',
    snapshotTitle: 'ڕاپۆرتی بەڵگەی داخستنی ساڵی دارایی',
    closedAtLabel: 'بەرواری داخستن:',
    closedByLabel: 'لەلایەن:',
    reopenHistoryTitle: 'مێژووی کردنەوە پێشووەکان',
    toastCreated: 'ساڵی دارایی نوێ بە سەرکەوتوویی دروست کرا.',
    toastUpdated: 'زانیارییەکانی ساڵی دارایی نوێکرانەوە.',
    toastActivated: 'ساڵی دارایی چالاک بە سەرکەوتوویی گۆڕدرا.',
    toastClosedWithNext: (oldT, newT) => `ساڵی دارایی «${oldT}» داخرا و باڵانسەکان گواسترانەوە بۆ «${newT}».`,
    toastClosedOnly: (oldT) => `ساڵی دارایی «${oldT}» بە سەرکەوتوویی داخرا و قفڵ کرا.`,
    toastReopened: 'ساڵی دارایی بە سەرکەوتوویی کرایەوە و تۆمار کرا.',
    toastDeleted: 'ساڵی دارایی بە سەرکەوتوویی سڕایەوە.',
    toastApprovedDrafts: (cnt) => `${cnt} بەڵگەی کاتی بە سەرکەوتوویی پەسەند کران.`,
    confirmDeleteTitle: 'دڵنیایت لە سڕینەوەی ئەم ساڵە داراییە؟',
    confirmDeleteDesc: 'تەنها پێناسەی خولەکە دەسڕێتەوە و مامەڵە تۆمارکراوەکان لەناو ناچن.',
    btnConfirmDelete: 'پەسەندکردنی سڕینەوە',
    errorGeneric: 'هەڵە لە جێبەجێکردنی کرداری ساڵی دارایی',
    presetPrefix: 'ساڵی',
    noAccounts: 'هیچ هەژمار یان سندوقێک تۆمار نەکراوە.',
    unsettledPayrollLabel: 'کارکردە پاکتاونەکراوەکان (گواستنەوە بۆ ساڵی نوێ)',
    unsettledPayrollTitle: 'کارکردە پاکتاونەکراوەکانی کارمەندان (بۆ باڵانسی سەرەتایی ساڵی نوێ)',
    unsettledPayrollSubtitle: 'ئەم کارکرد و پێشەکییانە وەک باڵانسی سەرەتایی دەگوازرێنەوە بۆ ساڵی دارایی داهاتوو تا لە کاتی پاکتاوکردندا پارێزراو بن.',
    unsettledPayrollNone: 'هەموو کارکردەکانی کارمەندان تا کۆتایی ئەم خولە پاکتاو کراون و هیچ قەرزێکی ماوە نییە.',
    unpaidExpensesLabel: 'پسووڵە و خەرجییە نەدراوەکان',
    colWorker: 'کارمەند',
    colDaysLogs: 'ڕۆژ / تۆمار',
    colGrossWage: 'کۆی گشتی کارکرد',
    colOpenAdvances: 'پێشەکی کراوە',
    colCarryNet: 'باڵانسی گوازراوە',
    totalCarryPayrollLabel: 'کۆی پوختی مافی کارمەندان (سەرەتای ساڵی نوێ)',
    workersCountUnit: (n) => `${n} کەس`,
    logsCountUnit: (n) => `${n} تۆمار`,
    daysUnit: 'ڕۆژ',
    draftListTitle: 'لیستی بەڵگە کاتییە دۆزراوەکان:'
  },
  en: {
    modalTitle: 'Fiscal Years & Accounting Periods',
    modalSubtitle: 'Define non-overlapping fiscal periods, close books with automated opening/closing carry-overs, and enforce period locks',
    workspaceBadge: 'Workspace-Wide',
    activeBadge: 'Current Active Year',
    openStatus: 'Open & Active',
    closedStatus: 'Closed (Locked)',
    jalaliCal: 'Solar Hijri (Jalali)',
    gregorianCal: 'Gregorian',
    btnNewYear: 'New Fiscal Year',
    btnSetActive: 'Set as Active',
    btnCloseYear: 'Close Fiscal Year',
    btnReopenYear: 'Reopen (Admin)',
    btnViewSnapshot: 'Closing Summary',
    btnEdit: 'Edit',
    btnDelete: 'Delete',
    btnClose: 'Close',
    btnCancel: 'Cancel',
    btnSave: 'Save Fiscal Year',
    btnUpdate: 'Save Changes',
    btnNextStep: 'Next: Preview Closing Balances',
    btnPrevStep: 'Back to Pre-Close Audit',
    btnExecuteClose: 'Lock Books & Carry Balances',
    btnApproveAllDrafts: 'Approve All Draft Vouchers',
    btnRecalcOpening: 'Refresh Opening Balances',
    btnConfirmReopen: 'Confirm Reopen & Log Audit',
    summaryTotalYears: 'Total Periods',
    summaryOpenYears: 'Open Periods',
    summaryClosedYears: 'Closed Periods',
    activeCardLabel: 'Active Default Accounting Period',
    openingVoucherLabel: 'Opening Voucher',
    closingVoucherLabel: 'Closing Voucher',
    needsRecalcBanner: 'The preceding fiscal year was reopened after closing; opening balances for this period should be refreshed.',
    recalcSuccess: 'Opening balances successfully synchronized from the previous fiscal year.',
    createFormTitle: 'Create New Fiscal Year / Period',
    editFormTitle: 'Edit Fiscal Year Details',
    calendarTypeLabel: 'Base Calendar',
    quickPresetsLabel: 'Quick 12-Month Presets:',
    titleLabel: 'Fiscal Year Title',
    titlePlaceholder: 'e.g. Fiscal Year 2026 or FY 1405',
    startDateLabel: 'Start Date (ISO Gregorian)',
    endDateLabel: 'End Date (ISO Gregorian)',
    displayRangeLabel: 'Formatted Period Range:',
    descriptionLabel: 'Period Notes & Description',
    descriptionPlaceholder: 'Optional notes for this accounting period...',
    makeDefaultLabel: 'Set as active default fiscal year',
    nonOverlapHint: 'Fiscal year date ranges cannot overlap. Custom durations (e.g. 6-month or mid-year cycles) are fully supported.',
    emptyYears: 'No fiscal years defined yet. Click "New Fiscal Year" to get started.',
    accessDeniedTitle: 'Accounting Access Restricted',
    accessDeniedDesc: 'Only users with the "accounting.manage" permission can configure or close fiscal years.',
    wizardTitle: 'Fiscal Year Closing Wizard',
    wizardStep1: '1. Pre-Close Audit',
    wizardStep2: '2. Closing Balances & Carry-Over',
    loadingAudit: 'Calculating closing account balances and auditing period documents...',
    draftsCheckTitle: 'Unapproved Draft Vouchers Check',
    draftsZeroOk: 'All clear! Zero unapproved draft documents exist in this period. Books are ready to close.',
    draftsFoundWarn: (cnt) => `${cnt} unapproved draft voucher(s) found in this period. All drafts must be finalized before closing.`,
    draftBreakdownIncomes: 'Incomes',
    draftBreakdownExpenses: 'Expenses',
    draftBreakdownPayments: 'Payments',
    draftBreakdownTransfers: 'Transfers',
    draftBreakdownLoans: 'Loans',
    openChequesLabel: 'Open Cheques',
    overdueChequesLabel: 'Overdue Cheques',
    openLoansLabel: 'Open Staff Loans',
    periodTxCountLabel: 'Period Transactions',
    closingAccountsTitle: 'Ending Account Balances (Carried Forward as Opening Balances)',
    colAccount: 'Account / Cashbox',
    colOpening: 'Opening',
    colTurnover: 'Period Net',
    colClosing: 'Ending Balance',
    pnlSummaryTitle: 'Period P&L & Retained Earnings Carry-Over',
    totalIncomeLabel: 'Total Revenue',
    totalExpenseLabel: 'Total Costs & Payroll',
    netProfitLossLabel: 'Net Profit / Loss',
    retainedBeforeLabel: 'Opening Retained Earnings',
    retainedAfterLabel: 'Ending Retained Earnings',
    totalCashBankLabel: 'Total Ending Cash & Bank',
    autoInitNextYearLabel: 'Automatically initialize / update next fiscal year with carried-forward opening balances',
    closingNotesLabel: 'Closing Notes & Audit Summary',
    closingNotesPlaceholder: 'Audit summary, management sign-off, or closing remarks...',
    reopenTitle: 'Controlled Reopen of Closed Fiscal Year',
    reopenWarning: 'Reopening this period is logged permanently in the Audit Log and flags the successor year opening balances for recalculation.',
    reopenReasonLabel: 'Reason for Reopening (Required)',
    reopenReasonPlaceholder: 'e.g. Recording missed adjusting invoice from final month...',
    reopenAdminOnly: 'Only a workspace Administrator can reopen a closed fiscal year.',
    snapshotTitle: 'Fiscal Year Closing Voucher Snapshot',
    closedAtLabel: 'Closed At:',
    closedByLabel: 'Closed By:',
    reopenHistoryTitle: 'Previous Reopen Audit History',
    toastCreated: 'New fiscal year created successfully.',
    toastUpdated: 'Fiscal year details updated successfully.',
    toastActivated: 'Active fiscal year switched successfully.',
    toastClosedWithNext: (oldT, newT) => `Fiscal year "${oldT}" closed and balances carried forward to "${newT}".`,
    toastClosedOnly: (oldT) => `Fiscal year "${oldT}" closed and books locked successfully.`,
    toastReopened: 'Fiscal year reopened and logged in audit history.',
    toastDeleted: 'Fiscal year deleted successfully.',
    toastApprovedDrafts: (cnt) => `${cnt} draft voucher(s) approved and promoted to permanent numbers.`,
    confirmDeleteTitle: 'Delete this fiscal year?',
    confirmDeleteDesc: 'Only the fiscal period definition is removed; underlying transactions are preserved.',
    btnConfirmDelete: 'Confirm Delete',
    errorGeneric: 'Error executing fiscal year action',
    presetPrefix: 'FY',
    noAccounts: 'No cashboxes or bank accounts defined.',
    unsettledPayrollLabel: 'Unsettled Payroll (Carried Forward)',
    unsettledPayrollTitle: 'Unsettled Personnel Work Logs (Carried into Next Year Opening)',
    unsettledPayrollSubtitle: 'These unsettled work logs and open advances are carried forward into the next fiscal year opening balances so nothing is lost when settled next year.',
    unsettledPayrollNone: 'All personnel work logs through period end are settled with zero pending carry-over.',
    unpaidExpensesLabel: 'Unpaid Invoices / Contracts',
    colWorker: 'Personnel',
    colDaysLogs: 'Days / Logs',
    colGrossWage: 'Gross Earned',
    colOpenAdvances: 'Open Advances',
    colCarryNet: 'Net Carried Over',
    totalCarryPayrollLabel: 'Total Accrued Payroll Payable (Next Opening)',
    workersCountUnit: (n) => `${n} workers`,
    logsCountUnit: (n) => `${n} logs`,
    daysUnit: 'days',
    draftListTitle: 'Detected Unapproved Draft Vouchers:'
  }
};

export default function FinancialYearsModal({ isOpen = true, onClose, embedded = false }) {
  const { language, direction, calendarType } = useLanguage();
  const { user, isAdmin } = useAuth();
  const { hasPermission } = usePermissions();
  const canManageAccounting = hasPermission('accounting.manage');
  const isWorkspaceAdmin = Boolean(isAdmin || String(user?.role || '').toLowerCase() === 'admin');
  const txt = COPY[language] || COPY.fa;

  const [syncTick, setSyncTick] = useState(0);
  const [notification, setNotification] = useState(null);

  // Create / Edit Form state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingYear, setEditingYear] = useState(null);
  const [formCalendarType, setFormCalendarType] = useState(calendarType || (language === 'fa' ? 'jalali' : 'gregorian'));
  const [formTitle, setFormTitle] = useState('');
  const [formStartDate, setFormStartDate] = useState('');
  const [formEndDate, setFormEndDate] = useState('');
  const [formStartDisplay, setFormStartDisplay] = useState('');
  const [formEndDisplay, setFormEndDisplay] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formIsDefault, setFormIsDefault] = useState(false);
  const [isSavingForm, setIsSavingForm] = useState(false);

  // 2-Step Closing Wizard state
  const [closingYearTarget, setClosingYearTarget] = useState(null);
  const [wizardStep, setWizardStep] = useState(1);
  const [auditSummary, setAuditSummary] = useState(null);
  const [isLoadingAudit, setIsLoadingAudit] = useState(false);
  const [isApprovingDrafts, setIsApprovingDrafts] = useState(false);
  const [isExecutingClose, setIsExecutingClose] = useState(false);
  const [closingNotes, setClosingNotes] = useState('');
  const [autoInitNext, setAutoInitNext] = useState(true);

  // Controlled Reopen Modal state
  const [reopenTarget, setReopenTarget] = useState(null);
  const [reopenReason, setReopenReason] = useState('');
  const [isReopening, setIsReopening] = useState(false);

  // Snapshot Viewer Modal state
  const [snapshotTarget, setSnapshotTarget] = useState(null);

  // Delete Confirmation Modal state
  const [deleteTarget, setDeleteTarget] = useState(null);

  // Recalc state
  const [recalcLoadingId, setRecalcLoadingId] = useState(null);

  // Escape key close for standalone modal
  useEffect(() => {
    if (embedded || !isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (deleteTarget) setDeleteTarget(null);
        else if (snapshotTarget) setSnapshotTarget(null);
        else if (reopenTarget) setReopenTarget(null);
        else if (closingYearTarget) setClosingYearTarget(null);
        else if (isFormOpen) setIsFormOpen(false);
        else onClose?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [embedded, isOpen, onClose, deleteTarget, snapshotTarget, reopenTarget, closingYearTarget, isFormOpen]);

  // Listen to cloud sync
  useEffect(() => {
    const onSync = () => setSyncTick((t) => t + 1);
    window.addEventListener('workshop-financial-years-sync', onSync);
    return () => window.removeEventListener('workshop-financial-years-sync', onSync);
  }, []);

  // Auto-seed a single default financial year if none exist
  useEffect(() => {
    if (!canManageAccounting) return;
    if (!isOpen && !embedded) return;
    ensureDefaultFinancialYears(calendarType).catch((err) => {
      console.warn('Failed to ensure default financial years:', err);
    });
  }, [isOpen, embedded, canManageAccounting, calendarType]);

  // Auto-dismiss notification
  useEffect(() => {
    if (!notification) return;
    const timer = setTimeout(() => setNotification(null), 5000);
    return () => clearTimeout(timer);
  }, [notification]);

  // Live Query from Dexie (Workspace-wide)
  const financialYears = useLiveQuery(async () => {
    return await getFinancialYears();
  }, [syncTick]) || [];

  const activeYear = useMemo(() => {
    return (
      financialYears.find((y) => y.isDefault && y.status !== 'closed') ||
      financialYears.find((y) => y.status !== 'closed') ||
      financialYears.find((y) => y.isDefault) ||
      financialYears[0] ||
      null
    );
  }, [financialYears]);

  const stats = useMemo(() => {
    const open = financialYears.filter((y) => y.status !== 'closed').length;
    const closed = financialYears.filter((y) => y.status === 'closed').length;
    return { total: financialYears.length, open, closed };
  }, [financialYears]);

  // Quick preset apply
  const handleApplyPreset = (yearNum, calType) => {
    const preset = getPresetFinancialYear(yearNum, calType);
    setFormCalendarType(calType);
    setFormTitle(language === 'ku' ? preset.title_ku : language === 'en' ? preset.title_en : preset.title);
    setFormStartDate(preset.startDate);
    setFormEndDate(preset.endDate);
    setFormStartDisplay(preset.startDisplay);
    setFormEndDisplay(preset.endDisplay);
  };

  const handleOpenNewForm = () => {
    const now = new Date();
    const gYear = now.getFullYear();
    const jData = gregorianToJalali(gYear, now.getMonth() + 1, now.getDate());
    const defaultCal = calendarType || (language === 'fa' ? 'jalali' : 'gregorian');
    // Pick next non-overlapping year automatically if current year already exists
    let targetYearNum = defaultCal === 'jalali' ? jData.jy : gYear;
    const existingCodes = new Set(financialYears.map((y) => String(y.code || '')));
    while (existingCodes.has(String(targetYearNum))) {
      targetYearNum += 1;
    }

    setEditingYear(null);
    setFormCalendarType(defaultCal);
    handleApplyPreset(targetYearNum, defaultCal);
    setFormDescription('');
    setFormIsDefault(financialYears.length === 0);
    setIsFormOpen(true);
  };

  const handleOpenEdit = (fy) => {
    setEditingYear(fy);
    setFormCalendarType(fy.calendarType || 'gregorian');
    setFormTitle(getFinancialYearDisplayTitle(fy, language));
    setFormStartDate(fy.startDate || '');
    setFormEndDate(fy.endDate || '');
    setFormStartDisplay(fy.startDisplay || formatIsoDateForCalendar(fy.startDate, fy.calendarType));
    setFormEndDisplay(fy.endDisplay || formatIsoDateForCalendar(fy.endDate, fy.calendarType));
    setFormDescription(fy.description || '');
    setFormIsDefault(Boolean(fy.isDefault));
    setIsFormOpen(true);
  };

  const handleDateChange = (field, val) => {
    if (field === 'start') {
      setFormStartDate(val);
      setFormStartDisplay(formatIsoDateForCalendar(val, formCalendarType));
    } else {
      setFormEndDate(val);
      setFormEndDisplay(formatIsoDateForCalendar(val, formCalendarType));
    }
  };

  const handleCalendarSwitch = (newCal) => {
    setFormCalendarType(newCal);
    if (formStartDate) setFormStartDisplay(formatIsoDateForCalendar(formStartDate, newCal));
    if (formEndDate) setFormEndDisplay(formatIsoDateForCalendar(formEndDate, newCal));
  };

  const handleSaveForm = async (e) => {
    e.preventDefault();
    if (!formTitle.trim() || !formStartDate || !formEndDate) return;
    setIsSavingForm(true);
    try {
      const startDisp = formatIsoDateForCalendar(formStartDate, formCalendarType);
      const endDisp = formatIsoDateForCalendar(formEndDate, formCalendarType);
      const codeMatch = String(startDisp || formStartDate).match(/(\d{4})/);
      const derivedCode = codeMatch ? codeMatch[1] : formStartDate.slice(0, 4);

      if (editingYear) {
        const titleField = language === 'ku' ? { title_ku: formTitle.trim() } : language === 'en' ? { title_en: formTitle.trim() } : { title: formTitle.trim() };
        await updateFinancialYear(editingYear.id, {
          ...titleField,
          title: language === 'fa' ? formTitle.trim() : editingYear.title || formTitle.trim(),
          code: derivedCode,
          calendarType: formCalendarType,
          startDate: formStartDate,
          endDate: formEndDate,
          startDisplay: startDisp,
          endDisplay: endDisp,
          description: formDescription,
          isDefault: formIsDefault
        });
        setNotification({ type: 'success', message: txt.toastUpdated });
      } else {
        await createFinancialYear({
          code: derivedCode,
          title: formTitle.trim(),
          title_ku: formTitle.trim(),
          title_en: formTitle.trim(),
          calendarType: formCalendarType,
          startDate: formStartDate,
          endDate: formEndDate,
          startDisplay: startDisp,
          endDisplay: endDisp,
          description: formDescription,
          isDefault: formIsDefault
        });
        setNotification({ type: 'success', message: txt.toastCreated });
      }
      setIsFormOpen(false);
    } catch (err) {
      setNotification({ type: 'error', message: err.message || txt.errorGeneric });
    } finally {
      setIsSavingForm(false);
    }
  };

  const handleSetActive = async (fy) => {
    try {
      await setActiveFinancialYear(fy.id);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('karsync:fy-selection-changed', { detail: { id: fy.id } }));
      }
      setNotification({ type: 'success', message: txt.toastActivated });
    } catch (err) {
      setNotification({ type: 'error', message: err.message || txt.errorGeneric });
    }
  };

  // Open 2-Step Closing Wizard
  const loadAuditForYear = useCallback(async (fyId) => {
    setIsLoadingAudit(true);
    try {
      const summary = await getPreCloseAuditSummary(fyId);
      setAuditSummary(summary);
    } catch (err) {
      setNotification({ type: 'error', message: err.message || txt.errorGeneric });
    } finally {
      setIsLoadingAudit(false);
    }
  }, [txt.errorGeneric]);

  const handleOpenClosingWizard = async (fy) => {
    setClosingYearTarget(fy);
    setWizardStep(1);
    setClosingNotes('');
    setAutoInitNext(true);
    setAuditSummary(null);
    await loadAuditForYear(fy.id);
  };

  const handleApproveAllDrafts = async () => {
    if (!closingYearTarget || !isWorkspaceAdmin) return;
    setIsApprovingDrafts(true);
    try {
      const res = await approveAllDraftsInFinancialYear(closingYearTarget.id, user);
      setNotification({ type: 'success', message: txt.toastApprovedDrafts(res.approvedCount) });
      await loadAuditForYear(closingYearTarget.id);
    } catch (err) {
      setNotification({ type: 'error', message: err.message || txt.errorGeneric });
    } finally {
      setIsApprovingDrafts(false);
    }
  };

  const handleConfirmCloseYear = async () => {
    if (!closingYearTarget) return;
    setIsExecutingClose(true);
    try {
      const actorName = user?.full_name || user?.name || user?.username || 'Admin';
      const res = await closeFinancialYear(closingYearTarget.id, {
        closingNotes,
        closedBy: actorName,
        initializeNextYear: autoInitNext
      });
      const oldTitle = getFinancialYearDisplayTitle(closingYearTarget, language);
      const nextTitle = res.nextYear ? getFinancialYearDisplayTitle(res.nextYear, language) : null;
      setNotification({
        type: 'success',
        message: nextTitle ? txt.toastClosedWithNext(oldTitle, nextTitle) : txt.toastClosedOnly(oldTitle)
      });
      if (res.nextYear && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('karsync:fy-selection-changed', { detail: { id: res.nextYear.id } }));
      }
      setClosingYearTarget(null);
      setAuditSummary(null);
    } catch (err) {
      setNotification({ type: 'error', message: err.message || txt.errorGeneric });
    } finally {
      setIsExecutingClose(false);
    }
  };

  const handleConfirmReopen = async (e) => {
    e.preventDefault();
    if (!reopenTarget || !reopenReason.trim()) return;
    setIsReopening(true);
    try {
      const actorName = user?.full_name || user?.name || user?.username || 'Admin';
      await reopenFinancialYear(reopenTarget.id, {
        reason: reopenReason.trim(),
        reopenedBy: actorName,
        isAdmin: isWorkspaceAdmin
      });
      setNotification({ type: 'success', message: txt.toastReopened });
      setReopenTarget(null);
      setReopenReason('');
    } catch (err) {
      setNotification({ type: 'error', message: err.message || txt.errorGeneric });
    } finally {
      setIsReopening(false);
    }
  };

  const handleRecalcOpening = async (fy) => {
    setRecalcLoadingId(fy.id);
    try {
      await recalculateOpeningSnapshot(fy.id);
      setNotification({ type: 'success', message: txt.recalcSuccess });
    } catch (err) {
      setNotification({ type: 'error', message: err.message || txt.errorGeneric });
    } finally {
      setRecalcLoadingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteFinancialYear(deleteTarget.id);
      setNotification({ type: 'success', message: txt.toastDeleted });
      setDeleteTarget(null);
    } catch (err) {
      setNotification({ type: 'error', message: err.message || txt.errorGeneric });
    }
  };

  if (!isOpen && !embedded) return null;

  const nowGYear = new Date().getFullYear();
  const nowJYear = gregorianToJalali(nowGYear, new Date().getMonth() + 1, new Date().getDate()).jy;
  const jalaliPresets = [nowJYear - 1, nowJYear, nowJYear + 1];
  const gregorianPresets = [nowGYear - 1, nowGYear, nowGYear + 1];

  const mainContent = (
    <div dir={direction} className="space-y-6">
      {/* Header (embedded or modal top) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200/70 dark:border-slate-800/80">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white flex items-center justify-center shadow-lg shadow-sky-500/25 flex-shrink-0">
            <CalendarDays className="w-6 h-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight">
                {txt.modalTitle}
              </h2>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-500/20">
                {txt.workspaceBadge}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
              {txt.modalSubtitle}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 self-end sm:self-center">
          {canManageAccounting && (
            <button
              type="button"
              onClick={handleOpenNewForm}
              className="px-4 py-2.5 rounded-2xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-extrabold shadow-lg shadow-sky-600/25 flex items-center gap-2 transition-all active:scale-95 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{txt.btnNewYear}</span>
            </button>
          )}
          {!embedded && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-2.5 rounded-2xl bg-white/70 dark:bg-slate-800/70 hover:bg-white dark:hover:bg-slate-800 text-slate-500 dark:text-slate-300 border border-slate-200/70 dark:border-slate-700/70 transition-all active:scale-95 cursor-pointer"
              aria-label={txt.btnClose}
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {/* Permission Guard */}
      {!canManageAccounting ? (
        <div className="p-8 rounded-3xl bg-white/75 dark:bg-slate-900/75 border border-rose-200/80 dark:border-rose-900/50 text-center space-y-3">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-500/10 text-rose-500 flex items-center justify-center">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <h3 className="text-base font-black text-slate-900 dark:text-white">{txt.accessDeniedTitle}</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">{txt.accessDeniedDesc}</p>
        </div>
      ) : (
        <>
          {/* Inline Notification Banner */}
          {notification && (
            <div
              className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center justify-between gap-3 animate-in fade-in duration-200 ${
                notification.type === 'error'
                  ? 'bg-rose-50/90 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                  : 'bg-emerald-50/90 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              <div className="flex items-center gap-2">
                {notification.type === 'error' ? (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                )}
                <span>{notification.message}</span>
              </div>
              <button type="button" onClick={() => setNotification(null)} className="opacity-70 hover:opacity-100 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Desktop 12-Column Overview Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left / Start 5 Columns: Active Year Spotlight & KPIs */}
            <div className="lg:col-span-5 space-y-4">
              {/* Active Year Glass Card */}
              <div className="p-5 rounded-3xl bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-950 text-white border border-white/15 shadow-xl relative overflow-hidden">
                <div className="absolute -top-10 -end-10 w-36 h-36 bg-sky-500/20 rounded-full blur-2xl pointer-events-none" />
                <div className="relative space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-sky-300 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" />
                      {txt.activeCardLabel}
                    </span>
                    {activeYear && (
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                          activeYear.status === 'closed'
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-400/30'
                            : 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                        }`}
                      >
                        {activeYear.status === 'closed' ? txt.closedStatus : txt.openStatus}
                      </span>
                    )}
                  </div>

                  {activeYear ? (
                    <>
                      <h3 className="text-xl font-black tracking-tight">
                        {getFinancialYearDisplayTitle(activeYear, language)}
                      </h3>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300 font-mono">
                        <span className="px-2.5 py-1 rounded-xl bg-white/10 border border-white/10">
                          {activeYear.startDisplay || activeYear.startDate} → {activeYear.endDisplay || activeYear.endDate}
                        </span>
                        <span className="px-2.5 py-1 rounded-xl bg-white/10 border border-white/10 font-sans text-[11px]">
                          {activeYear.calendarType === 'jalali' ? txt.jalaliCal : txt.gregorianCal}
                        </span>
                      </div>

                      {activeYear.openingVoucherNo && (
                        <div className="pt-2 border-t border-white/10 flex items-center justify-between text-[11px] text-slate-300">
                          <span>{txt.openingVoucherLabel}:</span>
                          <span className="font-mono font-bold text-emerald-300">{activeYear.openingVoucherNo}</span>
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="text-xs text-slate-300">{txt.emptyYears}</p>
                  )}
                </div>
              </div>

              {/* 3 Mini Stat Tiles (Matte Glass) */}
              <div className="grid grid-cols-3 gap-3">
                <div className="p-3.5 rounded-2xl ks-glass-card text-center">
                  <div className="text-xl font-black text-slate-900 dark:text-white font-mono">{stats.total}</div>
                  <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mt-0.5">{txt.summaryTotalYears}</div>
                </div>
                <div className="p-3.5 rounded-2xl ks-glass-card text-center">
                  <div className="text-xl font-black text-emerald-600 dark:text-emerald-400 font-mono">{stats.open}</div>
                  <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mt-0.5">{txt.summaryOpenYears}</div>
                </div>
                <div className="p-3.5 rounded-2xl ks-glass-card text-center">
                  <div className="text-xl font-black text-amber-600 dark:text-amber-400 font-mono">{stats.closed}</div>
                  <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mt-0.5">{txt.summaryClosedYears}</div>
                </div>
              </div>
            </div>

            {/* Right / End 7 Columns: List of Fiscal Years */}
            <div className="lg:col-span-7 space-y-3">
              {financialYears.length === 0 ? (
                <div className="p-10 rounded-3xl bg-white/75 dark:bg-slate-900/75 border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-3">
                  <Calendar className="w-10 h-10 mx-auto text-slate-400" />
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">{txt.emptyYears}</p>
                </div>
              ) : (
                financialYears.map((fy) => {
                  const isClosed = fy.status === 'closed';
                  const isCurrentDefault = Boolean(fy.isDefault);
                  const needsRecalc = Boolean(fy.openingSnapshot?.needsRecalc);
                  const displayTitle = getFinancialYearDisplayTitle(fy, language);

                  return (
                    <div
                      key={fy.id}
                      className={`p-4 sm:p-5 rounded-3xl bg-white/75 dark:bg-slate-900/75 border transition-all shadow-sm space-y-3 ${
                        isCurrentDefault
                          ? 'border-sky-400/80 dark:border-sky-500/60 ring-1 ring-sky-500/20'
                          : isClosed
                          ? 'border-amber-200/80 dark:border-amber-900/50'
                          : 'border-white/80 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="text-sm sm:text-base font-black text-slate-900 dark:text-white truncate">
                              {displayTitle}
                            </h4>
                            {isCurrentDefault && (
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-sky-500 text-white shadow-xs">
                                {txt.activeBadge}
                              </span>
                            )}
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                                isClosed
                                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/25'
                                  : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25'
                              }`}
                            >
                              {isClosed ? <Lock className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
                              {isClosed ? txt.closedStatus : txt.openStatus}
                            </span>
                            <span className="px-2 py-0.5 rounded-lg text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                              {fy.calendarType === 'jalali' ? txt.jalaliCal : txt.gregorianCal}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono">
                            <span>{fy.startDisplay || fy.startDate}</span>
                            <span>→</span>
                            <span>{fy.endDisplay || fy.endDate}</span>
                            {fy.openingVoucherNo && (
                              <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                                {txt.openingVoucherLabel}: {fy.openingVoucherNo}
                              </span>
                            )}
                            {fy.closingVoucherNo && (
                              <span className="px-2 py-0.5 rounded-md bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold">
                                {txt.closingVoucherLabel}: {fy.closingVoucherNo}
                              </span>
                            )}
                          </div>

                          {fy.description && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">{fy.description}</p>
                          )}
                        </div>

                        {/* Actions */}
                        <div className="flex flex-wrap items-center gap-1.5 flex-shrink-0">
                          {!isCurrentDefault && !isClosed && (
                            <button
                              type="button"
                              onClick={() => handleSetActive(fy)}
                              className="px-3 py-1.5 rounded-xl text-[11px] font-bold bg-sky-500/10 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 border border-sky-500/20 transition-all cursor-pointer"
                            >
                              {txt.btnSetActive}
                            </button>
                          )}

                          {!isClosed ? (
                            <button
                              type="button"
                              onClick={() => handleOpenClosingWizard(fy)}
                              className="px-3 py-1.5 rounded-xl text-[11px] font-bold bg-amber-500 hover:bg-amber-600 text-white shadow-sm flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                            >
                              <Lock className="w-3.5 h-3.5" />
                              <span>{txt.btnCloseYear}</span>
                            </button>
                          ) : (
                            <>
                              {fy.closingSnapshot && (
                                <button
                                  type="button"
                                  onClick={() => setSnapshotTarget(fy)}
                                  className="px-3 py-1.5 rounded-xl text-[11px] font-bold bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border border-indigo-500/20 flex items-center gap-1 transition-all cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>{txt.btnViewSnapshot}</span>
                                </button>
                              )}
                              {isWorkspaceAdmin && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReopenTarget(fy);
                                    setReopenReason('');
                                  }}
                                  className="px-3 py-1.5 rounded-xl text-[11px] font-bold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center gap-1 transition-all cursor-pointer"
                                >
                                  <Unlock className="w-3.5 h-3.5" />
                                  <span>{txt.btnReopenYear}</span>
                                </button>
                              )}
                            </>
                          )}

                          <button
                            type="button"
                            onClick={() => handleOpenEdit(fy)}
                            className="p-2 rounded-xl text-slate-500 hover:text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-950/30 transition-all cursor-pointer"
                            title={txt.btnEdit}
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>

                          {!isClosed && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(fy)}
                              className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-all cursor-pointer"
                              title={txt.btnDelete}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Needs Opening Balance Recalc Warning */}
                      {needsRecalc && (
                        <div className="p-3 rounded-2xl bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-semibold">
                            <AlertTriangle className="w-4 h-4 shrink-0" />
                            <span>{txt.needsRecalcBanner}</span>
                          </div>
                          <button
                            type="button"
                            disabled={recalcLoadingId === fy.id}
                            onClick={() => handleRecalcOpening(fy)}
                            className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-bold flex items-center gap-1.5 self-start sm:self-center disabled:opacity-50 cursor-pointer"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${recalcLoadingId === fy.id ? 'animate-spin' : ''}`} />
                            <span>{txt.btnRecalcOpening}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );

  // Create / Edit Form Overlay (Apple Liquid Glass)
  const formModal = isFormOpen && createPortal(
    <div
      className="fixed inset-0 z-[10002] ks-glass-backdrop flex items-center justify-center p-3 sm:p-5"
      onClick={(e) => { if (e.target === e.currentTarget) setIsFormOpen(false); }}
    >
      <form
        dir={direction}
        onSubmit={handleSaveForm}
        className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-3xl overflow-hidden ks-glass-shell rounded-[28px] sm:rounded-[32px]"
      >
        {/* Header */}
        <div className="px-6 py-4 flex items-center justify-between border-b border-white/40 dark:border-slate-800/80">
          <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
            <CalendarDays className="w-5 h-5 text-sky-500" />
            <span>{editingYear ? txt.editFormTitle : txt.createFormTitle}</span>
          </h3>
          <button
            type="button"
            onClick={() => setIsFormOpen(false)}
            className="p-2 rounded-xl bg-white/60 dark:bg-slate-800/60 text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body (12-column responsive grid) */}
        <div className="p-5 sm:p-6 overflow-y-auto grid grid-cols-1 md:grid-cols-12 gap-5">
          {/* Primary 7 cols */}
          <div className="md:col-span-7 space-y-4">
            <div className="p-4 rounded-3xl ks-glass-card space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  {txt.titleLabel}
                </label>
                <input
                  type="text"
                  required
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder={txt.titlePlaceholder}
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    {txt.startDateLabel}
                  </label>
                  <input
                    type="date"
                    required
                    disabled={editingYear?.status === 'closed'}
                    value={formStartDate}
                    onChange={(e) => handleDateChange('start', e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-2xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-mono font-bold text-slate-900 dark:text-white disabled:opacity-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    {txt.endDateLabel}
                  </label>
                  <input
                    type="date"
                    required
                    disabled={editingYear?.status === 'closed'}
                    value={formEndDate}
                    onChange={(e) => handleDateChange('end', e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-2xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-mono font-bold text-slate-900 dark:text-white disabled:opacity-50"
                  />
                </div>
              </div>

              <div className="px-3.5 py-2.5 rounded-2xl bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200/70 dark:border-sky-800/50 flex items-center justify-between text-xs">
                <span className="font-bold text-sky-800 dark:text-sky-300">{txt.displayRangeLabel}</span>
                <span className="font-mono font-extrabold text-sky-900 dark:text-sky-200">
                  {formStartDisplay || formStartDate} → {formEndDisplay || formEndDate}
                </span>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  {txt.descriptionLabel}
                </label>
                <textarea
                  rows={2}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder={txt.descriptionPlaceholder}
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-sky-500 outline-none resize-none"
                />
              </div>
            </div>
          </div>

          {/* Meta / Calendar 5 cols */}
          <div className="md:col-span-5 space-y-4">
            <div className="p-4 rounded-3xl ks-glass-card space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                  {txt.calendarTypeLabel}
                </label>
                <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-slate-100/90 dark:bg-slate-800/80">
                  <button
                    type="button"
                    disabled={editingYear?.status === 'closed'}
                    onClick={() => handleCalendarSwitch('gregorian')}
                    className={`py-2 px-3 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                      formCalendarType === 'gregorian'
                        ? 'bg-sky-600 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700'
                    }`}
                  >
                    {txt.gregorianCal}
                  </button>
                  <button
                    type="button"
                    disabled={editingYear?.status === 'closed'}
                    onClick={() => handleCalendarSwitch('jalali')}
                    className={`py-2 px-3 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                      formCalendarType === 'jalali'
                        ? 'bg-sky-600 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700'
                    }`}
                  >
                    {txt.jalaliCal}
                  </button>
                </div>
              </div>

              {editingYear?.status !== 'closed' && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-2">
                    {txt.quickPresetsLabel}
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {(formCalendarType === 'jalali' ? jalaliPresets : gregorianPresets).map((yr) => (
                      <button
                        key={yr}
                        type="button"
                        onClick={() => handleApplyPreset(yr, formCalendarType)}
                        className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 hover:bg-sky-500 hover:text-white text-slate-700 dark:text-slate-200 transition-all cursor-pointer"
                      >
                        {txt.presetPrefix} {yr}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {editingYear?.status !== 'closed' && (
                <label className="flex items-center gap-2.5 p-3 rounded-2xl bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formIsDefault}
                    onChange={(e) => setFormIsDefault(e.target.checked)}
                    className="w-4 h-4 rounded accent-sky-600"
                  />
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200">{txt.makeDefaultLabel}</span>
                </label>
              )}

              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                {txt.nonOverlapHint}
              </p>
            </div>
          </div>
        </div>

        {/* Sticky Glass Bottom Dock */}
        <div className="px-6 py-4 ks-glass-footer flex items-center justify-between gap-3">
          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
            {formStartDisplay} — {formEndDisplay}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="px-4 py-2.5 rounded-2xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all cursor-pointer"
            >
              {txt.btnCancel}
            </button>
            <button
              type="submit"
              disabled={isSavingForm}
              className="px-5 py-2.5 rounded-2xl text-xs font-extrabold bg-sky-600 hover:bg-sky-500 text-white shadow-lg shadow-sky-600/25 flex items-center gap-1.5 transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>{editingYear ? txt.btnUpdate : txt.btnSave}</span>
            </button>
          </div>
        </div>
      </form>
    </div>,
    document.body
  );

  // 2-Step Closing Wizard Modal (Apple Liquid Glass)
  const closingWizardModal = closingYearTarget && createPortal(
    <div
      className="fixed inset-0 z-[10003] ks-glass-backdrop flex items-center justify-center p-3 sm:p-5"
      onClick={(e) => { if (e.target === e.currentTarget && !isExecutingClose) setClosingYearTarget(null); }}
    >
      <div
        dir={direction}
        className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-3xl overflow-hidden ks-glass-shell rounded-[28px] sm:rounded-[32px]"
      >
        {/* Top Header + Stepper */}
        <div className="px-6 py-4 border-b border-white/40 dark:border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-amber-500 to-rose-600 text-white flex items-center justify-center shadow-lg">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900 dark:text-white">{txt.wizardTitle}</h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 font-mono">
                {getFinancialYearDisplayTitle(closingYearTarget, language)} ({closingYearTarget.startDisplay} → {closingYearTarget.endDisplay})
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 p-1 rounded-2xl bg-white/70 dark:bg-slate-900/70 border border-white/80 dark:border-slate-800 text-[11px] font-bold">
              <span className={`px-3 py-1 rounded-xl transition-all ${wizardStep === 1 ? 'bg-amber-500 text-white shadow-xs' : 'text-slate-500'}`}>
                {txt.wizardStep1}
              </span>
              <span className={`px-3 py-1 rounded-xl transition-all ${wizardStep === 2 ? 'bg-amber-500 text-white shadow-xs' : 'text-slate-500'}`}>
                {txt.wizardStep2}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setClosingYearTarget(null)}
              className="p-2 rounded-xl bg-white/60 dark:bg-slate-800/60 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Wizard Content */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-5">
          {isLoadingAudit || !auditSummary ? (
            <div className="py-16 text-center space-y-3">
              <RefreshCw className="w-8 h-8 mx-auto text-sky-500 animate-spin" />
              <p className="text-xs font-bold text-slate-600 dark:text-slate-300">{txt.loadingAudit}</p>
            </div>
          ) : wizardStep === 1 ? (
            /* STEP 1: Pre-Close Audit */
            <div className="space-y-5">
              {/* Draft Vouchers Gate */}
              <div
                className={`p-5 rounded-3xl border shadow-sm space-y-4 ${
                  auditSummary.draftCount > 0
                    ? 'bg-rose-50/90 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800'
                    : 'bg-emerald-50/90 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div
                      className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                        auditSummary.draftCount > 0
                          ? 'bg-rose-500/20 text-rose-600 dark:text-rose-400'
                          : 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {auditSummary.draftCount > 0 ? <AlertTriangle className="w-5 h-5" /> : <FileCheck2 className="w-5 h-5" />}
                    </div>
                    <div>
                      <h4 className="text-sm font-black text-slate-900 dark:text-white">{txt.draftsCheckTitle}</h4>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                        {auditSummary.draftCount > 0 ? txt.draftsFoundWarn(auditSummary.draftCount) : txt.draftsZeroOk}
                      </p>
                    </div>
                  </div>

                  {auditSummary.draftCount > 0 && isWorkspaceAdmin && (
                    <button
                      type="button"
                      disabled={isApprovingDrafts}
                      onClick={handleApproveAllDrafts}
                      className="px-4 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold shadow-md flex items-center gap-2 shrink-0 disabled:opacity-50 cursor-pointer"
                    >
                      <CheckCircle2 className={`w-4 h-4 ${isApprovingDrafts ? 'animate-spin' : ''}`} />
                      <span>{txt.btnApproveAllDrafts} ({auditSummary.draftCount})</span>
                    </button>
                  )}
                </div>

                {auditSummary.draftCount > 0 && (
                  <div className="space-y-3 pt-2 border-t border-rose-200/70 dark:border-rose-800/50 text-xs">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {[
                        { label: txt.draftBreakdownIncomes, val: auditSummary.draftBreakdown.incomes },
                        { label: txt.draftBreakdownExpenses, val: auditSummary.draftBreakdown.expenses },
                        { label: txt.draftBreakdownPayments, val: auditSummary.draftBreakdown.payments },
                        { label: txt.draftBreakdownTransfers, val: auditSummary.draftBreakdown.transfers }
                      ].map((b) => (
                        <div key={b.label} className="p-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 text-center">
                          <div className="text-sm font-black font-mono text-rose-600 dark:text-rose-400">{b.val}</div>
                          <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400">{b.label}</div>
                        </div>
                      ))}
                    </div>
                    {Array.isArray(auditSummary.draftItems) && auditSummary.draftItems.length > 0 && (
                      <div className="p-3 rounded-2xl bg-white/75 dark:bg-slate-900/70 border border-rose-200/60 dark:border-rose-900/50 space-y-1.5">
                        <div className="text-[10px] font-black text-rose-700 dark:text-rose-300">{txt.draftListTitle}</div>
                        <div className="max-h-32 overflow-y-auto divide-y divide-rose-100/70 dark:divide-rose-900/40">
                          {auditSummary.draftItems.slice(0, 8).map((item) => (
                            <div key={`${item.tableName}_${item.id}`} className="py-1.5 flex items-center justify-between gap-2 text-[11px]">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-700 dark:text-rose-300 shrink-0">
                                  {item.voucherNumber}
                                </span>
                                <span className="font-bold text-slate-700 dark:text-slate-200 truncate">{item.title}</span>
                              </div>
                              <div className="flex items-center gap-2 shrink-0 font-mono">
                                <span className="text-[10px] text-slate-400">{item.date}</span>
                                <span className="font-black text-slate-900 dark:text-white">
                                  {formatAmount(item.amount, auditSummary.currency)}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 5 Audit Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-4 rounded-2xl ks-glass-card">
                  <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">{txt.periodTxCountLabel}</div>
                  <div className="text-xl font-black text-slate-900 dark:text-white font-mono mt-1">
                    {auditSummary.totalPeriodTransactions}
                  </div>
                </div>
                <div className="p-4 rounded-2xl ks-glass-card border border-indigo-200/70 dark:border-indigo-800/60">
                  <div className="text-[11px] font-bold text-indigo-600 dark:text-indigo-300 flex items-center gap-1">
                    <Users className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{txt.unsettledPayrollLabel}</span>
                  </div>
                  <div className="text-xl font-black text-indigo-600 dark:text-indigo-400 font-mono mt-1">
                    {txt.workersCountUnit(auditSummary.unsettledPayrollCarryOver?.workersCount || 0)}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                    {formatAmount(auditSummary.unsettledPayrollCarryOver?.totalNetPayable || 0, auditSummary.currency)}{' '}
                    {getCurrencySymbol(auditSummary.currency, language)}
                  </div>
                </div>
                <div className="p-4 rounded-2xl ks-glass-card">
                  <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">{txt.openChequesLabel}</div>
                  <div className="text-xl font-black text-sky-600 dark:text-sky-400 font-mono mt-1">
                    {auditSummary.openChequesCount}
                  </div>
                  <div className="text-[10px] text-slate-400 font-mono">
                    {formatAmount(auditSummary.openChequesAmount, auditSummary.currency)} {getCurrencySymbol(auditSummary.currency, language)}
                    {auditSummary.overdueChequesCount > 0 ? ` • ${txt.overdueChequesLabel}: ${auditSummary.overdueChequesCount}` : ''}
                  </div>
                </div>
                <div className="p-4 rounded-2xl ks-glass-card">
                  <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">{txt.openLoansLabel}</div>
                  <div className="text-xl font-black text-amber-600 dark:text-amber-400 font-mono mt-1">
                    {auditSummary.openLoansCount}
                  </div>
                  <div className="text-[10px] text-slate-400 font-mono">
                    {formatAmount(auditSummary.openLoansRemaining, auditSummary.currency)} {getCurrencySymbol(auditSummary.currency, language)}
                  </div>
                </div>
              </div>

              {(auditSummary.unpaidExpensesCarryOver?.count || 0) > 0 && (
                <div className="p-3.5 rounded-2xl ks-glass-card flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2 font-bold text-slate-700 dark:text-slate-200">
                    <Receipt className="w-4 h-4 text-purple-500 shrink-0" />
                    <span>{txt.unpaidExpensesLabel}</span>
                    <span className="px-2 py-0.5 rounded-lg bg-purple-500/15 text-purple-700 dark:text-purple-300 font-mono text-[10px]">
                      {auditSummary.unpaidExpensesCarryOver.count}
                    </span>
                  </div>
                  <span className="font-mono font-black text-purple-700 dark:text-purple-300">
                    {formatAmount(auditSummary.unpaidExpensesCarryOver.totalRemaining, auditSummary.currency)}{' '}
                    {getCurrencySymbol(auditSummary.currency, language)}
                  </span>
                </div>
              )}
            </div>
          ) : (
            /* STEP 2: Closing Balances Preview + Unsettled Payroll Carry-Over + P&L + Final Confirm */
            <div className="space-y-5">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* 7 cols: Accounts Ending Balance Table */}
                <div className="lg:col-span-7 p-4 sm:p-5 rounded-3xl ks-glass-card space-y-3">
                  <h4 className="text-xs font-black text-slate-800 dark:text-white flex items-center gap-2">
                    <Landmark className="w-4 h-4 text-sky-500" />
                    <span>{txt.closingAccountsTitle}</span>
                  </h4>

                  {auditSummary.accountRows.length === 0 ? (
                    <p className="text-xs text-slate-500 py-4 text-center">{txt.noAccounts}</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                            <th className="py-2 text-start font-bold">{txt.colAccount}</th>
                            <th className="py-2 text-end font-bold">{txt.colOpening}</th>
                            <th className="py-2 text-end font-bold">{txt.colTurnover}</th>
                            <th className="py-2 text-end font-bold">{txt.colClosing}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                          {auditSummary.accountRows.map((row) => {
                            const net = (row.periodInflow || 0) - (row.periodOutflow || 0);
                            return (
                              <tr key={row.accountId} className="hover:bg-white/60 dark:hover:bg-slate-800/40">
                                <td className="py-2.5 font-bold text-slate-800 dark:text-slate-200">{row.name}</td>
                                <td className="py-2.5 text-end font-mono text-slate-500 dark:text-slate-400">
                                  {formatAmount(row.openingBalance, auditSummary.currency)}
                                </td>
                                <td className={`py-2.5 text-end font-mono font-bold ${net >= 0 ? 'text-emerald-600' : 'text-rose-500'}`}>
                                  {net >= 0 ? '+' : ''}{formatAmount(net, auditSummary.currency)}
                                </td>
                                <td className="py-2.5 text-end font-mono font-black text-slate-900 dark:text-white">
                                  {formatAmount(row.balance, auditSummary.currency)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-600 dark:text-slate-300">{txt.totalCashBankLabel}</span>
                    <span className="font-mono font-black text-sm text-sky-600 dark:text-sky-400">
                      {formatAmount(auditSummary.totalCashAndBank, auditSummary.currency)} {getCurrencySymbol(auditSummary.currency, language)}
                    </span>
                  </div>
                </div>

                {/* 5 cols: P&L + Retained Earnings + Closing Notes */}
                <div className="lg:col-span-5 space-y-4">
                  <div className="p-4 sm:p-5 rounded-3xl ks-glass-card space-y-2.5 text-xs">
                    <h4 className="font-black text-slate-800 dark:text-white flex items-center gap-2 pb-1">
                      {auditSummary.netProfitLoss >= 0 ? (
                        <TrendingUp className="w-4 h-4 text-emerald-500" />
                      ) : (
                        <TrendingDown className="w-4 h-4 text-rose-500" />
                      )}
                      <span>{txt.pnlSummaryTitle}</span>
                    </h4>
                    <div className="flex justify-between">
                      <span className="text-slate-500">{txt.totalIncomeLabel}</span>
                      <span className="font-mono font-bold text-emerald-600">{formatAmount(auditSummary.totalIncome, auditSummary.currency)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">{txt.totalExpenseLabel}</span>
                      <span className="font-mono font-bold text-rose-500">{formatAmount(auditSummary.totalExpense, auditSummary.currency)}</span>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-slate-200 dark:border-slate-800 font-black">
                      <span className="text-slate-800 dark:text-white">{txt.netProfitLossLabel}</span>
                      <span className={`font-mono ${auditSummary.netProfitLoss >= 0 ? 'text-emerald-600' : 'text-rose-500'}`}>
                        {formatAmount(auditSummary.netProfitLoss, auditSummary.currency)} {getCurrencySymbol(auditSummary.currency, language)}
                      </span>
                    </div>
                    <div className="flex justify-between text-[11px] text-slate-500">
                      <span>{txt.retainedBeforeLabel}</span>
                      <span className="font-mono">{formatAmount(auditSummary.retainedEarningsBefore, auditSummary.currency)}</span>
                    </div>
                    <div className="flex justify-between text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
                      <span>{txt.retainedAfterLabel}</span>
                      <span className="font-mono">{formatAmount(auditSummary.retainedEarningsAfter, auditSummary.currency)}</span>
                    </div>
                  </div>

                  <div className="p-4 rounded-3xl ks-glass-card space-y-3">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      {txt.closingNotesLabel}
                    </label>
                    <textarea
                      rows={2}
                      value={closingNotes}
                      onChange={(e) => setClosingNotes(e.target.value)}
                      placeholder={txt.closingNotesPlaceholder}
                      className="w-full px-3 py-2 rounded-2xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200 resize-none outline-none focus:ring-2 focus:ring-amber-500"
                    />
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoInitNext}
                        onChange={(e) => setAutoInitNext(e.target.checked)}
                        className="mt-0.5 w-4 h-4 rounded accent-amber-600"
                      />
                      <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 leading-relaxed">
                        {txt.autoInitNextYearLabel}
                      </span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Unsettled Personnel Work Logs Carry-Over Section */}
              <div className="p-4 sm:p-5 rounded-3xl ks-glass-card border border-indigo-200/70 dark:border-indigo-800/60 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-black text-slate-800 dark:text-white flex items-center gap-2">
                      <Users className="w-4 h-4 text-indigo-500" />
                      <span>{txt.unsettledPayrollTitle}</span>
                    </h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {txt.unsettledPayrollSubtitle}
                    </p>
                  </div>
                  {(auditSummary.unsettledPayrollCarryOver?.workersCount || 0) > 0 && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="px-2.5 py-1 rounded-xl bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-[11px] font-extrabold">
                        {txt.workersCountUnit(auditSummary.unsettledPayrollCarryOver.workersCount)}
                      </span>
                      <span className="px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] font-mono font-bold">
                        {txt.logsCountUnit(auditSummary.unsettledPayrollCarryOver.totalLogsCount)}
                      </span>
                    </div>
                  )}
                </div>

                {!auditSummary.unsettledPayrollCarryOver?.items?.length ? (
                  <p className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold py-2">
                    {txt.unsettledPayrollNone}
                  </p>
                ) : (
                  <>
                    <div className="overflow-x-auto max-h-56 overflow-y-auto">
                      <table className="w-full text-xs">
                        <thead className="sticky top-0 bg-white/95 dark:bg-slate-900/95">
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                            <th className="py-2 text-start font-bold">{txt.colWorker}</th>
                            <th className="py-2 text-center font-bold">{txt.colDaysLogs}</th>
                            <th className="py-2 text-end font-bold">{txt.colGrossWage}</th>
                            <th className="py-2 text-end font-bold">{txt.colOpenAdvances}</th>
                            <th className="py-2 text-end font-bold">{txt.colCarryNet}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                          {auditSummary.unsettledPayrollCarryOver.items.map((w) => (
                            <tr key={w.workerId} className="hover:bg-white/60 dark:hover:bg-slate-800/40">
                              <td className="py-2 font-bold text-slate-800 dark:text-slate-200">
                                <div>{w.workerName}</div>
                                {w.firstLogDate && w.lastLogDate && (
                                  <div className="text-[10px] font-mono font-normal text-slate-400">
                                    {w.firstLogDate} → {w.lastLogDate}
                                  </div>
                                )}
                              </td>
                              <td className="py-2 text-center font-mono text-slate-600 dark:text-slate-300">
                                {w.effectiveDays} {txt.daysUnit}
                                <span className="text-[10px] text-slate-400 block">({w.logsCount})</span>
                              </td>
                              <td className="py-2 text-end font-mono text-slate-700 dark:text-slate-200">
                                {formatAmount(w.grossWages, auditSummary.currency)}
                              </td>
                              <td className="py-2 text-end font-mono text-amber-600 dark:text-amber-400">
                                {formatAmount(w.openAdvances, auditSummary.currency)}
                              </td>
                              <td className={`py-2 text-end font-mono font-black ${w.netDue >= 0 ? 'text-indigo-700 dark:text-indigo-300' : 'text-emerald-600 dark:text-emerald-400'}`}>
                                {formatAmount(w.netDue, auditSummary.currency)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-600 dark:text-slate-300">{txt.totalCarryPayrollLabel}</span>
                      <span className="font-mono font-black text-sm text-indigo-600 dark:text-indigo-400">
                        {formatAmount(auditSummary.unsettledPayrollCarryOver.totalNetPayable, auditSummary.currency)}{' '}
                        {getCurrencySymbol(auditSummary.currency, language)}
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Sticky Glass Bottom Dock */}
        <div className="px-6 py-4 ks-glass-footer flex flex-wrap items-center justify-between gap-3">
          <div>
            {wizardStep === 2 && (
              <button
                type="button"
                onClick={() => setWizardStep(1)}
                className="px-4 py-2 rounded-2xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
              >
                {direction === 'rtl' ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
                <span>{txt.btnPrevStep}</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setClosingYearTarget(null)}
              className="px-4 py-2.5 rounded-2xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {txt.btnCancel}
            </button>

            {wizardStep === 1 ? (
              <button
                type="button"
                disabled={isLoadingAudit || !auditSummary || auditSummary.draftCount > 0}
                onClick={() => setWizardStep(2)}
                className="px-5 py-2.5 rounded-2xl text-xs font-extrabold bg-amber-500 hover:bg-amber-600 text-white shadow-lg shadow-amber-500/25 flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
              >
                <span>{txt.btnNextStep}</span>
                {direction === 'rtl' ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
              </button>
            ) : (
              <button
                type="button"
                disabled={isExecutingClose}
                onClick={handleConfirmCloseYear}
                className="px-5 py-2.5 rounded-2xl text-xs font-extrabold bg-gradient-to-r from-amber-500 to-rose-600 hover:from-amber-600 hover:to-rose-700 text-white shadow-lg flex items-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <Lock className={`w-4 h-4 ${isExecutingClose ? 'animate-spin' : ''}`} />
                <span>{txt.btnExecuteClose}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );

  // Admin Reopen Modal
  const reopenModal = reopenTarget && createPortal(
    <div
      className="fixed inset-0 z-[10004] ks-glass-backdrop flex items-center justify-center p-4"
      onClick={(e) => { if (e.target === e.currentTarget && !isReopening) setReopenTarget(null); }}
    >
      <form
        dir={direction}
        onSubmit={handleConfirmReopen}
        className="w-full max-w-lg rounded-3xl overflow-hidden ks-glass-shell rounded-[28px] sm:rounded-[32px]"
      >
        <div className="px-6 py-4 border-b border-white/40 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
            <Unlock className="w-4 h-4 text-amber-500" />
            <span>{txt.reopenTitle}</span>
          </h3>
          <button type="button" onClick={() => setReopenTarget(null)} className="p-1.5 rounded-xl text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="p-3.5 rounded-2xl bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
            {txt.reopenWarning}
          </div>

          <div className="p-4 rounded-2xl ks-glass-card space-y-2">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              {txt.reopenReasonLabel}
            </label>
            <textarea
              required
              rows={3}
              value={reopenReason}
              onChange={(e) => setReopenReason(e.target.value)}
              placeholder={txt.reopenReasonPlaceholder}
              className="w-full px-3.5 py-2.5 rounded-2xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-amber-500 resize-none"
            />
          </div>
        </div>

        <div className="px-6 py-4 ks-glass-footer flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setReopenTarget(null)}
            className="px-4 py-2 rounded-2xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            {txt.btnCancel}
          </button>
          <button
            type="submit"
            disabled={isReopening || !reopenReason.trim()}
            className="px-4 py-2 rounded-2xl text-xs font-extrabold bg-amber-500 hover:bg-amber-600 text-white shadow-md disabled:opacity-50 cursor-pointer"
          >
            {txt.btnConfirmReopen}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );

  // Closing Snapshot Viewer Modal
  const snapshotModal = snapshotTarget?.closingSnapshot && createPortal(
    <div
      className="fixed inset-0 z-[10004] ks-glass-backdrop flex items-center justify-center p-4"
      onClick={(e) => { if (e.target === e.currentTarget) setSnapshotTarget(null); }}
    >
      <div
        dir={direction}
        className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-3xl overflow-hidden ks-glass-shell rounded-[28px] sm:rounded-[32px]"
      >
        <div className="px-6 py-4 border-b border-white/40 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
              <Layers className="w-4 h-4 text-indigo-500" />
              <span>{txt.snapshotTitle} — {getFinancialYearDisplayTitle(snapshotTarget, language)}</span>
            </h3>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono mt-0.5 flex flex-wrap items-center gap-3">
              {snapshotTarget.closingVoucherNo && <span>{txt.closingVoucherLabel}: {snapshotTarget.closingVoucherNo}</span>}
              {snapshotTarget.closedBy && <span>{txt.closedByLabel} {snapshotTarget.closedBy}</span>}
              {snapshotTarget.closedAt && <span>{txt.closedAtLabel} {snapshotTarget.closedAt.slice(0, 10)}</span>}
            </div>
          </div>
          <button type="button" onClick={() => setSnapshotTarget(null)} className="p-2 rounded-xl bg-white/60 dark:bg-slate-800/60 text-slate-500 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3.5 rounded-2xl ks-glass-card">
              <div className="text-[10px] text-slate-500 font-bold">{txt.totalIncomeLabel}</div>
              <div className="text-sm font-black font-mono text-emerald-600 mt-1">
                {formatAmount(snapshotTarget.closingSnapshot.totalIncome, snapshotTarget.closingSnapshot.currency)}
              </div>
            </div>
            <div className="p-3.5 rounded-2xl ks-glass-card">
              <div className="text-[10px] text-slate-500 font-bold">{txt.totalExpenseLabel}</div>
              <div className="text-sm font-black font-mono text-rose-500 mt-1">
                {formatAmount(snapshotTarget.closingSnapshot.totalExpense, snapshotTarget.closingSnapshot.currency)}
              </div>
            </div>
            <div className="p-3.5 rounded-2xl ks-glass-card">
              <div className="text-[10px] text-slate-500 font-bold">{txt.netProfitLossLabel}</div>
              <div className={`text-sm font-black font-mono mt-1 ${(snapshotTarget.closingSnapshot.netProfitLoss || 0) >= 0 ? 'text-emerald-600' : 'text-rose-500'}`}>
                {formatAmount(snapshotTarget.closingSnapshot.netProfitLoss, snapshotTarget.closingSnapshot.currency)}
              </div>
            </div>
            <div className="p-3.5 rounded-2xl ks-glass-card">
              <div className="text-[10px] text-slate-500 font-bold">{txt.totalCashBankLabel}</div>
              <div className="text-sm font-black font-mono text-sky-600 mt-1">
                {formatAmount(snapshotTarget.closingSnapshot.totalCashAndBank, snapshotTarget.closingSnapshot.currency)}
              </div>
            </div>
          </div>

          <div className="p-4 rounded-3xl ks-glass-card">
            <h4 className="text-xs font-black text-slate-800 dark:text-white mb-3">{txt.closingAccountsTitle}</h4>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {Object.values(snapshotTarget.closingSnapshot.accountClosingBalances || {}).map((acc) => (
                <div key={acc.accountId} className="py-2 flex items-center justify-between">
                  <span className="font-bold text-slate-800 dark:text-slate-200">{acc.name}</span>
                  <span className="font-mono font-black text-slate-900 dark:text-white">
                    {formatAmount(acc.balance, snapshotTarget.closingSnapshot.currency)} {getCurrencySymbol(snapshotTarget.closingSnapshot.currency, language)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {Array.isArray(snapshotTarget.closingSnapshot.unsettledPayrollCarryOver?.items) &&
            snapshotTarget.closingSnapshot.unsettledPayrollCarryOver.items.length > 0 && (
              <div className="p-4 rounded-3xl ks-glass-card border border-indigo-200/70 dark:border-indigo-800/60 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-black text-slate-800 dark:text-white flex items-center gap-2">
                    <Users className="w-4 h-4 text-indigo-500" />
                    <span>{txt.unsettledPayrollTitle}</span>
                  </h4>
                  <span className="font-mono text-xs font-black text-indigo-600 dark:text-indigo-400">
                    {formatAmount(
                      snapshotTarget.closingSnapshot.unsettledPayrollCarryOver.totalNetPayable,
                      snapshotTarget.closingSnapshot.currency
                    )}{' '}
                    {getCurrencySymbol(snapshotTarget.closingSnapshot.currency, language)}
                  </span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs max-h-48 overflow-y-auto">
                  {snapshotTarget.closingSnapshot.unsettledPayrollCarryOver.items.map((w) => (
                    <div key={w.workerId} className="py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-bold text-slate-800 dark:text-slate-200">{w.workerName}</span>
                        <span className="text-[10px] text-slate-400 ms-2 font-mono">
                          ({w.effectiveDays} {txt.daysUnit} • {w.logsCount})
                        </span>
                      </div>
                      <span className="font-mono font-black text-indigo-700 dark:text-indigo-300 shrink-0">
                        {formatAmount(w.netDue, snapshotTarget.closingSnapshot.currency)}{' '}
                        {getCurrencySymbol(snapshotTarget.closingSnapshot.currency, language)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

          {snapshotTarget.closingNotes && (
            <div className="p-3.5 rounded-2xl ks-glass-card text-xs text-slate-600 dark:text-slate-300">
              <strong className="block text-[11px] mb-1 text-slate-800 dark:text-white">{txt.closingNotesLabel}:</strong>
              {snapshotTarget.closingNotes}
            </div>
          )}

          {Array.isArray(snapshotTarget.reopenHistory) && snapshotTarget.reopenHistory.length > 0 && (
            <div className="p-3.5 rounded-2xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/50 space-y-2 text-xs">
              <div className="font-black text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                <History className="w-3.5 h-3.5" />
                <span>{txt.reopenHistoryTitle}</span>
              </div>
              {snapshotTarget.reopenHistory.map((h, i) => (
                <div key={i} className="text-[11px] text-amber-900/80 dark:text-amber-200/80">
                  <span className="font-mono">{String(h.reopenedAt || '').slice(0, 10)}</span> — <strong>{h.reopenedBy}</strong>: {h.reason}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="px-6 py-3.5 ks-glass-footer flex justify-end">
          <button
            type="button"
            onClick={() => setSnapshotTarget(null)}
            className="px-4 py-2 rounded-2xl text-xs font-bold bg-slate-900 dark:bg-white text-white dark:text-slate-900 cursor-pointer"
          >
            {txt.btnClose}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );

  // Delete Confirmation Modal (No browser window.confirm)
  const deleteConfirmModal = deleteTarget && createPortal(
    <div
      className="fixed inset-0 z-[10005] ks-glass-backdrop flex items-center justify-center p-4"
      onClick={(e) => { if (e.target === e.currentTarget) setDeleteTarget(null); }}
    >
      <div
        dir={direction}
        className="w-full max-w-md rounded-3xl overflow-hidden ks-glass-shell rounded-[28px] sm:rounded-[32px] p-6 space-y-4"
      >
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-rose-500/15 text-rose-600 flex items-center justify-center shrink-0">
            <Trash2 className="w-5 h-5" />
          </div>
          <div>
            <h4 className="text-sm font-black text-slate-900 dark:text-white">{txt.confirmDeleteTitle}</h4>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{txt.confirmDeleteDesc}</p>
          </div>
        </div>
        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={() => setDeleteTarget(null)}
            className="px-4 py-2 rounded-2xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800 cursor-pointer"
          >
            {txt.btnCancel}
          </button>
          <button
            type="button"
            onClick={handleConfirmDelete}
            className="px-4 py-2 rounded-2xl text-xs font-extrabold bg-rose-600 hover:bg-rose-500 text-white shadow-md cursor-pointer"
          >
            {txt.btnConfirmDelete}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );

  const hasSubModal = Boolean(isFormOpen || closingYearTarget || reopenTarget || snapshotTarget || deleteTarget);

  if (embedded) {
    return (
      <>
        {mainContent}
        {formModal}
        {closingWizardModal}
        {reopenModal}
        {snapshotModal}
        {deleteConfirmModal}
      </>
    );
  }

  return (
    <>
      <LiquidGlassModal
        isOpen={isOpen}
        onClose={onClose}
        dir={direction}
        size="xl"
        accent="emerald"
        zIndexClass="z-[10000]"
        hideHeader
        closeOnEscape={!hasSubModal}
        closeOnBackdrop={!hasSubModal}
        bodyClassName="p-5 sm:p-7"
      >
        {mainContent}
      </LiquidGlassModal>
      {formModal}
      {closingWizardModal}
      {reopenModal}
      {snapshotModal}
      {deleteConfirmModal}
    </>
  );
}
