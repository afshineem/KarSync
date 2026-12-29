import { deleteLogLive } from '../services/realtimeSync';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { calculateWorkerFinancials } from "../utils/settlementCalculations";
import { useLiveQuery } from 'dexie-react-hooks';
import { db, DEFAULT_PROJECT_ID } from '../db/db';
import { isWorkerInProject } from '../utils/workerScope';
import { useLanguage } from '../i18n/LanguageContext';
import { useProject } from '../context/ProjectContext';
import { usePermissions } from '../context/AuthContext';
import { EditRecordModal } from './EditRecordModal';
import AttendanceRecycleBinModal from './AttendanceRecycleBinModal';
import { WorkersModal } from './WorkersModal';
import { LiquidGlassModal } from './ui/LiquidGlassModal';
import { 
  formatCurrency, 
  formatAmount,
  formatNumber, 
  getCurrentYearMonth, 
  getTodayDateString, 
  formatDateDisplay, 
  formatFullDateWithWeekday, 
  formatHoursAndMinutes,
  formatHoursDigital,
  roundCurrency,
  getCurrencySymbol,
  formatMonthOnly,
  formatMonthWithYear,
  shiftCalendarMonth,
  getCalendarMonthDetails,
  isJalaliCalendar,
  convertDigits
} from '../utils/formatters';
import { exportAttendanceToExcel } from './ExportEngine';
import {
  PrintPreviewModal,
  PrintDocument,
  PrintHeader,
  PrintMetaGrid,
  PrintSummaryStrip,
  PrintTable,
  PrintSignatures,
  PrintFooter
} from './print';
import { 
  Calendar as CalendarIcon, 
  ListFilter, 
  FileSpreadsheet, 
  Printer, 
  Trash2, 
  Edit2,
  ChevronLeft, 
  ChevronRight, 
  Users, 
  Clock, 
  Coins, 
  CalendarDays,
  LayoutGrid,
  List,
  ClipboardList,
  X, 
  PieChart, 
  TableProperties, 
  FileText, 
  CalendarCheck, 
  PlusCircle, 
  Search, 
  ArrowUpDown, 
  ArrowUpNarrowWide,
  ArrowDownWideNarrow,
  ArrowDown01,
  ArrowDown10,
  CheckCircle2, 
  AlertCircle,
  Layers,
  CalendarPlus,
  RotateCcw,
  Filter,
  User,
  TrendingUp,
  Calendar,
  ChevronDown,
  ChevronUp,
  Download,
  Award,
  Sparkles,
  Lock
} from 'lucide-react';

const TIMELINE_SORT_KEY = 'karsync_timeline_sort_ascending';
const CALENDAR_VIEW_MODE_KEY = 'karsync_calendar_view_mode';

export function CalendarReportsView({ onOpenLoggingModal, navTarget, onNavConsumed }) {
  const { t, language, direction, numberFormat, calendarType } = useLanguage();
  const { hasPermission } = usePermissions();
  const canWriteAttendance = hasPermission('attendance.write');
  const canManageWorkers = hasPermission('workers.manage');
  const langKey = language === 'fa' ? 'fa' : language === 'ku' ? 'ku' : 'en';

  // Comprehensive Trilingual Dictionary for Attendance & Reports (Zero Cross-Language Leakage)
  const copy = {
    fa: {
      pageTitle: 'گزارش کارکرد',
      pageSubtitle: 'ثبت و پایش شیفت‌های کاری، ساعات اضافه‌کار و گزارش‌گیری تفکیکی پروژه',
      tabTimeline: 'تفکیک روزانه',
      tabCalendar: 'ماه‌نما',
      tabLogs: 'گزارش و بیلان جامع',
      personnelButton: 'پرسنل',
      personnelTooltip: 'مدیریت و بانک پرسنل (Shift + P)',
      aiAssistantLabel: 'دستیار هوشمند (AI)',
      aiAssistantTooltip: 'دستیار هوشمند کارکرد و تحلیل تسویه‌نشده‌ها (Gemini AI)',
      recycleBinLabel: 'سطل بازیافت کارکردهای حذف‌شده',
      recycleBinShort: 'سطل زباله',
      exportExcel: 'خروجی اکسل',
      printPdf: 'چاپ گزارش',
      monthlyPulse: 'نبض کارکرد و دستمزد ماه',
      totalGrossWages: 'مجموع ناخالص حقوق و کارکرد ثبت‌شده در این ماه',
      workingDays: 'روزهای کاری:',
      totalOvertime: 'کل اضافه‌کاری:',
      entriesCount: 'ثبت‌ها:',
      logDailyAttendance: 'ثبت کارکرد روزانه',
      quickAddLog: 'ثبت کار',
      quickAddLogTooltip: 'ثبت کارکرد برای این روز',
      prevMonth: 'ماه قبل',
      nextMonth: 'ماه بعد',
      collapseAll: 'بستن همه',
      expandAll: 'باز کردن همه',
      sortAscendingTitle: 'مرتب‌سازی: صعودی',
      sortDescendingTitle: 'مرتب‌سازی: نزولی',
      sortAscendingLabel: 'قدیمی به جدید',
      sortDescendingLabel: 'جدید به قدیمی',
      searchPlaceholder: 'جستجو در روزها، نام پرسنل، توضیحات...',
      friday: 'جمعه',
      fullDaysBadge: 'کامل',
      halfDaysBadge: 'نیمه',
      hourlyDaysBadge: 'ساعتی',
      unitWorkers: 'نفر',
      unitDays: 'روز',
      unitShifts: 'شیفت',
      registeredShifts: 'شیفت ثبت‌شده',
      unitRecords: 'رکورد',
      overtimeDayTitle: 'اضافه کاری روز',
      dayTotalPayTitle: 'مجموع دستمزد ناخالص روز',
      presentWorkersTitle: 'کارگر حاضر',
      viewWorkerProfile: 'مشاهده پروفایل جامع پرسنل',
      settledLockedTitle: 'مشاهده جزئیات (تسویه شده - قفل)',
      locked: 'قفل',
      settledBadge: 'تسویه شده',
      currentBadge: 'جاری',
      generalSection: 'عمومی / بدون بخش',
      general: 'عمومی',
      allSections: 'همه بخش‌ها',
      independentWorkers: 'پرسنل مستقل (بدون گروه)',
      noLogsThisDay: 'هیچ کارکردی در این روز ثبت نشده است',
      noLogsForMonth: 'هیچ کارکردی در این ماه ثبت نشده است',
      noDataForMonth: 'هیچ داده‌ای در این بازه زمانی یافت نشد.',
      totalEntries: 'مجموع رکوردها',
      quickAddLogThisDate: 'ثبت کارکرد در این روز',
      searchWorkerOrGroup: 'جستجوی پرسنل یا گروه... (کلید / یا \\)',
      clearFiltersTooltip: 'پاک کردن انتخاب و فیلترها',
      noResultsFound: 'موردی یافت نشد',
      workGroups: 'گروه‌های کاری',
      workshopWorkers: 'پرسنل کارگاه',
      thisMonth: 'این ماه',
      lastMonth: 'ماه قبل',
      last30Days: '۳۰ روز اخیر',
      allTime: 'کل دوره',
      filters: 'فیلترها',
      advancedFiltersTitle: 'فیلترهای پیشرفته',
      resetFilters: 'آمار کل',
      resetFiltersTooltip: 'پاک کردن تمام فیلترها و بازگشت به آمار کل',
      advancedFiltersHeader: 'تنظیمات و فیلترهای تکمیلی گزارش',
      closeDrawer: 'بستن کشو',
      workerStatement: 'کارنامه کارکرد و دستمزد:',
      groupAggregate: 'بیلان تجمیعی گروه:',
      projectIntelligence: 'بیلان جامع کارکرد و هزینه‌های کل پروژه',
      grossLaborCostLabel: 'مجموع دستمزد ناخالص کارکرد در این بازه',
      showDetailedLogs: 'نمایش ریز کارکرد و روزها',
      hideDetailedLogs: 'بستن ریز کارکرد',
      viewFullProfile: 'مشاهده پرونده کامل مالی',
      settlementStatusTitle: 'وضعیت تسویه و تعهدات نقدینگی',
      settledPercentLabel: 'تسویه شده',
      settledAndPaid: 'تسویه و پرداخت‌شده',
      unsettledDue: 'مانده تسویه‌نشده (تعهد)',
      filterSettledTooltip: 'کلیک جهت فیلتر رکوردهای تسویه شده',
      filterUnsettledTooltip: 'کلیک جهت فیلتر رکوردهای تسویه نشده',
      shiftDistributionRatio: 'ترکیب و سهم شیفت‌های کاری',
      aggregatedDays: 'مجموع روزهای کار',
      aggregatedOvertime: 'مجموع اضافه کاری',
      basePay: 'مجموع دستمزد پایه',
      logsForWorker: 'ریز روزهای کارکرد:',
      logsForGroup: 'ریز کارکرد گروه:',
      detailedAuditLedger: 'ریز اقلام و روزهای ثبت‌شده',
      showAllWorkers: 'بازگشت به آمار کل',
      workerSummariesHeader: 'کارنامه خلاصه پرسنل در این دوره (جهت فیلتر لمس کنید):',
      cardsView: 'کارت',
      listView: 'لیست',
      gridViewTooltip: 'نمایش کارتی',
      listViewTooltip: 'نمایش لیستی',
      totalPayLabel: 'مجموع دستمزد',
      dateColumn: 'تاریخ',
      workerName: 'نام کارگر',
      typeColumn: 'نوع شیفت',
      overtimeHours: 'اضافه‌کاری',
      sectionColumn: 'بخش پروژه',
      settlementStatusColumn: 'وضعیت تسویه',
      notesColumn: 'توضیحات / یادداشت',
      actions: 'عملیات',
      edit: 'ویرایش',
      delete: 'حذف',
      cancel: 'انصراف',
      deleteLockedAlert: 'این رکورد در امور مالی تسویه شده و کاملاً قفل است. امکان حذف آن وجود ندارد.',
      deleteConfirm: 'آیا از حذف این کارکرد اطمینان دارید؟',
      daysCountFullTooltip: 'روزهای کامل',
      daysCountHalfTooltip: 'نیمه‌روز',
      overtimeTooltip: 'اضافه‌کاری',
      unknownWorker: 'نامشخص',
      weekDays: ['یک‌شنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنج‌شنبه', 'جمعه', 'شنبه']
    },
    ku: {
      pageTitle: 'ڕاپۆرتی کارکردن',
      pageSubtitle: 'تۆمارکردن و چاودێریی دەوام، کاتژمێری زیادە و ڕاپۆرتی جیاکراوەی پڕۆژە',
      tabTimeline: 'لیستی ڕۆژانە',
      tabCalendar: 'تەقویم',
      tabLogs: 'ڕاپۆرت و بیلان',
      personnelButton: 'کارمەندان',
      personnelTooltip: 'بەڕێوەبردنی کارمەندان (Shift + P)',
      aiAssistantLabel: 'یاریدەدەری زیرەک (AI)',
      aiAssistantTooltip: 'یاریدەدەری زیرەکی دەوام و شیکاریی تەسویەنەکراوەکان (Gemini AI)',
      recycleBinLabel: 'سەبەتەی کارکردی سڕاوە',
      recycleBinShort: 'سڕاوەکان',
      exportExcel: 'دەرکردن بۆ ئەکسڵ',
      printPdf: 'چاپکردنی ڕاپۆرت',
      monthlyPulse: 'کۆی کارکرد و حەقدەستی مانگ',
      totalGrossWages: 'کۆی گشتیی حەقدەستی تۆمارکراو لەم مانگەدا',
      workingDays: 'ڕۆژانی کاری:',
      totalOvertime: 'کۆی زیادەکاری:',
      entriesCount: 'تۆمارەکان:',
      logDailyAttendance: 'تۆمارکردنی کارکردی ڕۆژانە',
      quickAddLog: 'تۆمار',
      quickAddLogTooltip: 'تۆمارکردنی کارکرد بۆ ئەم ڕۆژە',
      prevMonth: 'مانگی پێشوو',
      nextMonth: 'مانگی داهاتوو',
      collapseAll: 'داخستنی هەموو',
      expandAll: 'کردنەوەی هەموو',
      sortAscendingTitle: 'ڕیزکردن: کۆن بۆ نوێ',
      sortDescendingTitle: 'ڕیزکردن: نوێ بۆ کۆن',
      sortAscendingLabel: 'کۆن بۆ نوێ',
      sortDescendingLabel: 'نوێ بۆ کۆن',
      searchPlaceholder: 'گەڕان لە ڕۆژەکان، ناوی کرێکار، تێبینی...',
      friday: 'هەینی',
      fullDaysBadge: 'تەواو',
      halfDaysBadge: 'نیوە',
      hourlyDaysBadge: 'کاتژمێری',
      unitWorkers: 'کەس',
      unitDays: 'ڕۆژ',
      unitShifts: 'شفت',
      registeredShifts: 'شفتی تۆمارکراو',
      unitRecords: 'تۆمار',
      overtimeDayTitle: 'زیادەکاریی ڕۆژ',
      dayTotalPayTitle: 'کۆی حەقدەستی ڕۆژ',
      presentWorkersTitle: 'کرێکاری ئامادە',
      viewWorkerProfile: 'بینینی پرۆفایلی کارمەند',
      settledLockedTitle: 'بینینی وردەکاری (یەکلاکراوە - قفڵ)',
      locked: 'قفڵ',
      settledBadge: 'یەکلاکراوەتەوە',
      currentBadge: 'جاری',
      generalSection: 'گشتی / بێ بەش',
      general: 'گشتی',
      allSections: 'هەموو بەشەکان',
      independentWorkers: 'کارمەندانی سەربەخۆ (بێ گروپ)',
      noLogsThisDay: 'هیچ کارکردێک لەم ڕۆژەدا تۆمار نەکراوە',
      noLogsForMonth: 'هیچ کارکردێک لەم مانگەدا تۆمار نەکراوە',
      noDataForMonth: 'هیچ زانیارییەک لەم ماوەیەدا نەدۆزرایەوە.',
      totalEntries: 'کۆی تۆمارەکان',
      quickAddLogThisDate: 'تۆمارکردنی کارکرد لەم ڕۆژەدا',
      searchWorkerOrGroup: 'گەڕان بۆ کارمەند یان گروپ... (کلیل / یان \\)',
      clearFiltersTooltip: 'سڕینەوەی فلتەرەکان',
      noResultsFound: 'هیچ دەرئەنجامێک نەدۆزرایەوە',
      workGroups: 'گروپەکانی کارکردن',
      workshopWorkers: 'کارمەندانی پڕۆژە',
      thisMonth: 'ئەم مانگە',
      lastMonth: 'مانگی پێشوو',
      last30Days: '٣٠ ڕۆژی ڕابردوو',
      allTime: 'هەموو کات',
      filters: 'فلتەرەکان',
      advancedFiltersTitle: 'فلتەرە پێشکەوتووەکان',
      resetFilters: 'ئاماری گشتی',
      resetFiltersTooltip: 'پاککردنەوەی هەموو فلتەرەکان و گەڕانەوە بۆ ئاماری گشتی',
      advancedFiltersHeader: 'ڕێکخستن و فلتەرە زیاترەکانی ڕاپۆرت',
      closeDrawer: 'داخستنی کشۆ',
      workerStatement: 'ڕاپۆرتی کارکرد و حەقدەست:',
      groupAggregate: 'کۆی گشتیی گروپ:',
      projectIntelligence: 'بیلان و تێچووی گشتیی کارکردی پڕۆژە',
      grossLaborCostLabel: 'کۆی گشتیی حەقدەستی دیاریکراو لەم ماوەیەدا',
      showDetailedLogs: 'پیشاندانی وردەکاریی کارکرد و ڕۆژەکان',
      hideDetailedLogs: 'شاردنەوەی وردەکاریی کارکرد',
      viewFullProfile: 'بینینی پەڕگەی تەواوی دارایی',
      settlementStatusTitle: 'دۆخی یەکلاکردنەوە و ئەرکە داراییەکان',
      settledPercentLabel: 'یەکلاکراوەتەوە',
      settledAndPaid: 'یەکلاکراوە و دراوە',
      unsettledDue: 'ماوەی یەکلانەکراوە (شایستە)',
      filterSettledTooltip: 'کلیک بکە بۆ فلتەرکردنی تۆمارە یەکلاکراوەکان',
      filterUnsettledTooltip: 'کلیک بکە بۆ فلتەرکردنی تۆمارە یەکلانەکراوەکان',
      shiftDistributionRatio: 'ڕێژەی دابەشبوونی دەوامەکان',
      aggregatedDays: 'کۆی ڕۆژانی کار',
      aggregatedOvertime: 'کۆی زیادەکاری',
      basePay: 'کۆی حەقدەستی بنەڕەتی',
      logsForWorker: 'وردەکاریی ڕۆژانی کارکرد:',
      logsForGroup: 'وردەکاریی کارکردی گروپ:',
      detailedAuditLedger: 'وردەکاریی بابەتەکان و ڕۆژە تۆمارکراوەکان',
      showAllWorkers: 'گەڕانەوە بۆ هەموو کارمەندان',
      workerSummariesHeader: 'پوختەی کارنامەی کارمەندان لەم ماوەیەدا (بۆ فلتەر کلیک بکە):',
      cardsView: 'کارت',
      listView: 'لیست',
      gridViewTooltip: 'پیشاندانی کارتی',
      listViewTooltip: 'پیشاندانی لیستی',
      totalPayLabel: 'کۆی حەقدەست',
      dateColumn: 'بەروار',
      workerName: 'ناوی کرێکار',
      typeColumn: 'جۆری دەوام',
      overtimeHours: 'زیادەکاری',
      sectionColumn: 'بەشی پڕۆژە',
      settlementStatusColumn: 'دۆخی یەکلاکردنەوە',
      notesColumn: 'تێبینییەکان',
      actions: 'کردارەکان',
      edit: 'دەستکاری',
      delete: 'سڕینەوە',
      cancel: 'پاشگەزبوونەوە',
      deleteLockedAlert: 'ئەم تۆمارە لە بەشی دارایی یەکلاکراوەتەوە و قفڵە. سڕینەوەی مەحاڵە.',
      deleteConfirm: 'ئایا دڵنیایت لە سڕینەوەی ئەم کارکردە؟',
      daysCountFullTooltip: 'ڕۆژانی تەواو',
      daysCountHalfTooltip: 'نیوەڕۆژ',
      overtimeTooltip: 'زیادەکاری',
      unknownWorker: 'نادیار',
      weekDays: ['یەکشەممە', 'دووشەممە', 'سێشەممە', 'چوارشەممە', 'پێنجشەممە', 'هەینی', 'شەممە']
    },
    en: {
      pageTitle: 'Attendance & Reports',
      pageSubtitle: 'Track daily shifts, overtime hours, and comprehensive workshop attendance',
      tabTimeline: 'Daily Timeline',
      tabCalendar: 'Month Grid',
      tabLogs: 'Reports & Analytics',
      personnelButton: 'Workers',
      personnelTooltip: 'Personnel Management (Shift + P)',
      aiAssistantLabel: 'AI Copilot',
      aiAssistantTooltip: 'AI-Powered Attendance & Unsettled Audit (Gemini AI)',
      recycleBinLabel: 'Recycle Bin for Deleted Logs',
      recycleBinShort: 'Recycle',
      exportExcel: 'Export to Excel',
      printPdf: 'Print Report',
      monthlyPulse: 'Monthly Shift & Payroll Pulse',
      totalGrossWages: 'Total gross wages for the selected month',
      workingDays: 'Work Days:',
      totalOvertime: 'Total Overtime:',
      entriesCount: 'Entries:',
      logDailyAttendance: 'Log Daily Attendance',
      quickAddLog: 'Log Work',
      quickAddLogTooltip: 'Log attendance for this day',
      prevMonth: 'Previous Month',
      nextMonth: 'Next Month',
      collapseAll: 'Collapse All',
      expandAll: 'Expand All',
      sortAscendingTitle: 'Sort: Oldest to Newest',
      sortDescendingTitle: 'Sort: Newest to Oldest',
      sortAscendingLabel: 'Oldest First',
      sortDescendingLabel: 'Newest First',
      searchPlaceholder: 'Search days, worker name, notes...',
      friday: 'Friday',
      fullDaysBadge: 'Full',
      halfDaysBadge: 'Half',
      hourlyDaysBadge: 'Hourly',
      unitWorkers: 'workers',
      unitDays: 'days',
      unitShifts: 'shifts',
      registeredShifts: 'logged shifts',
      unitRecords: 'records',
      overtimeDayTitle: 'Daily Overtime',
      dayTotalPayTitle: 'Total daily wage',
      presentWorkersTitle: 'Present workers',
      viewWorkerProfile: 'View Worker Profile',
      settledLockedTitle: 'View details (settled - locked)',
      locked: 'Locked',
      settledBadge: 'Settled',
      currentBadge: 'Current',
      generalSection: 'General / Unassigned',
      general: 'General',
      allSections: 'All Sections',
      independentWorkers: 'Independent Workers',
      noLogsThisDay: 'No work logged for this day',
      noLogsForMonth: 'No work logged for this month',
      noDataForMonth: 'No data found for the selected range.',
      totalEntries: 'Total Entries',
      quickAddLogThisDate: 'Log attendance for this date',
      searchWorkerOrGroup: 'Search worker or group... (/ or \\)',
      clearFiltersTooltip: 'Clear filters',
      noResultsFound: 'No results found',
      workGroups: 'Work Groups',
      workshopWorkers: 'Workshop Workers',
      thisMonth: 'This Month',
      lastMonth: 'Last Month',
      last30Days: 'Last 30 Days',
      allTime: 'All Time',
      filters: 'Filters',
      advancedFiltersTitle: 'Advanced Filters',
      resetFilters: 'Reset',
      resetFiltersTooltip: 'Clear all filters and reset to overall stats',
      advancedFiltersHeader: 'Advanced Report Filters',
      closeDrawer: 'Close Drawer',
      workerStatement: 'Worker Statement:',
      groupAggregate: 'Group Aggregate:',
      projectIntelligence: 'Project Executive Intelligence',
      grossLaborCostLabel: 'Calculated Gross Labor Cost',
      showDetailedLogs: 'Show Detailed Logs',
      hideDetailedLogs: 'Hide Detailed Logs',
      viewFullProfile: 'View Full Profile',
      settlementStatusTitle: 'Settlement & Liquidity Status',
      settledPercentLabel: 'Settled',
      settledAndPaid: 'Settled & Paid',
      unsettledDue: 'Unsettled (Due)',
      filterSettledTooltip: 'Click to filter settled records',
      filterUnsettledTooltip: 'Click to filter unsettled records',
      shiftDistributionRatio: 'Shift Distribution Ratio',
      aggregatedDays: 'Total Days Worked',
      aggregatedOvertime: 'Total Overtime',
      basePay: 'Total Base Pay',
      logsForWorker: 'Logs for:',
      logsForGroup: 'Group logs for:',
      detailedAuditLedger: 'Detailed Audit Ledger',
      showAllWorkers: 'Show All Workers',
      workerSummariesHeader: 'Worker Summaries (tap to inspect):',
      cardsView: 'Cards',
      listView: 'List',
      gridViewTooltip: 'Grid View',
      listViewTooltip: 'List View',
      totalPayLabel: 'Total Pay',
      dateColumn: 'Date',
      workerName: 'Worker Name',
      typeColumn: 'Shift Type',
      overtimeHours: 'Overtime',
      sectionColumn: 'Project Section',
      settlementStatusColumn: 'Settlement Status',
      notesColumn: 'Notes',
      actions: 'Actions',
      edit: 'Edit',
      delete: 'Delete',
      cancel: 'Cancel',
      deleteLockedAlert: 'This record is settled and locked. It cannot be deleted.',
      deleteConfirm: 'Are you sure you want to delete this attendance log?',
      daysCountFullTooltip: 'Full days',
      daysCountHalfTooltip: 'Half days',
      overtimeTooltip: 'Overtime',
      unknownWorker: 'Unknown',
      weekDays: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
    }
  }[langKey];

  const localizeWorkerRole = (role) => {
    if (!role) {
      return langKey === 'fa' ? 'پرسنل' : langKey === 'ku' ? 'کارمەند' : 'Personnel';
    }
    const clean = String(role).trim().toLowerCase();
    if (clean === 'کارگر' || clean === 'worker' || clean === 'کرێکار') {
      return langKey === 'fa' ? 'کارگر' : langKey === 'ku' ? 'کرێکار' : 'Worker';
    }
    if (clean === 'استادکار' || clean === 'اوستا' || clean === 'master' || clean === 'وەستا') {
      return langKey === 'fa' ? 'استادکار' : langKey === 'ku' ? 'وەستا' : 'Master Craftsperson';
    }
    if (clean === 'شاگرد' || clean === 'کمک‌استاد' || clean === 'apprentice' || clean === 'یاریدەدەر') {
      return langKey === 'fa' ? 'شاگرد / کمک‌استاد' : langKey === 'ku' ? 'شاگرد / یاریدەدەر' : 'Apprentice / Helper';
    }
    if (clean === 'تکنسین' || clean === 'technician' || clean === 'تەکنیکار') {
      return langKey === 'fa' ? 'تکنسین' : langKey === 'ku' ? 'تەکنیکار' : 'Technician';
    }
    if (clean === 'سرپرست' || clean === 'supervisor' || clean === 'سەرپەرشتیار') {
      return langKey === 'fa' ? 'سرپرست' : langKey === 'ku' ? 'سەرپەرشتیار' : 'Supervisor';
    }
    if (clean === 'مهندس' || clean === 'engineer' || clean === 'ئەندازیار') {
      return langKey === 'fa' ? 'مهندس' : langKey === 'ku' ? 'ئەندازیار' : 'Engineer';
    }
    if (clean === 'پرسنل' || clean === 'پرسنل کارگاه' || clean === 'personnel' || clean === 'کارمەند' || clean === 'کارمەندانی پڕۆژە') {
      return langKey === 'fa' ? 'پرسنل کارگاه' : langKey === 'ku' ? 'کارمەندی پڕۆژە' : 'Workshop Personnel';
    }
    return role;
  };

  const localizeSectionName = (secName) => {
    if (!secName) return copy.generalSection;
    const clean = String(secName).trim().toLowerCase();
    if (clean === 'عمومی' || clean === 'عمومی / بدون بخش' || clean === 'general' || clean === 'گشتی' || clean === 'گشتی / بێ بەش') {
      return copy.generalSection;
    }
    return secName;
  };

  const localizeGroupName = (gName) => {
    if (!gName) return copy.independentWorkers;
    const clean = String(gName).trim().toLowerCase();
    if (clean.includes('مستقل') || clean.includes('بدون گروه') || clean.includes('independent') || clean.includes('سەربەخۆ')) {
      return copy.independentWorkers;
    }
    return gName;
  };
  const { currentProject, openWorkerProfile } = useProject();
  const currency = currentProject?.currency || 'IQD';

  // Primary view mode: 'timeline' (لیست تفکیک روزانه) | 'calendar' (تقویم شبکه‌ای) | 'logs' (گزارش‌ها)
  const [viewMode, setViewModeState] = useState(() => {
    try {
      const saved = localStorage.getItem(CALENDAR_VIEW_MODE_KEY);
      return saved && ['timeline', 'calendar', 'logs'].includes(saved) ? saved : 'timeline';
    } catch {
      return 'timeline';
    }
  }); 

  const setViewMode = (mode) => {
    setViewModeState(mode);
    try {
      localStorage.setItem(CALENDAR_VIEW_MODE_KEY, mode);
    } catch (_) {}
  };

  const [calendarMonth, setCalendarMonth] = useState(() => getCurrentYearMonth(calendarType, language)); // 'YYYY-MM'

  useEffect(() => {
    setCalendarMonth(getCurrentYearMonth(calendarType, language));
  }, [calendarType, language]);
  const [editingLog, setEditingLog] = useState(null);
  const [isRecycleBinOpen, setIsRecycleBinOpen] = useState(false);
  const [isPrintOpen, setIsPrintOpen] = useState(false);
  const [isHeroExpandedMobile, setIsHeroExpandedMobile] = useState(false);
  const [isWorkersModalOpen, setIsWorkersModalOpen] = useState(false);

  // Timeline list controls with persistent sort order
  const [filterOnlyWithLogs, setFilterOnlyWithLogs] = useState(true);
  const [sortAscending, setSortAscending] = useState(() => {
    try {
      const saved = localStorage.getItem(TIMELINE_SORT_KEY);
      return saved !== null ? JSON.parse(saved) : true;
    } catch {
      return true;
    }
  });

  const toggleSortOrder = () => {
    setSortAscending((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(TIMELINE_SORT_KEY, JSON.stringify(next));
      } catch (_) {}
      return next;
    });
  };

  const [timelineSearch, setTimelineSearch] = useState('');

  // Timeline Day Cards Expansion State: Set of expanded date strings (defaults to latest days or today)
  const [expandedDayKeys, setExpandedDayKeys] = useState(() => {
    try {
      const today = getTodayDateString();
      return new Set([today]);
    } catch {
      return new Set();
    }
  });

  const toggleDayExpanded = (dateStr) => {
    setExpandedDayKeys((prev) => {
      const next = new Set(prev);
      if (next.has(dateStr)) {
        next.delete(dateStr);
      } else {
        next.add(dateStr);
      }
      return next;
    });
  };

  const expandAllDays = (allDateStrings) => {
    setExpandedDayKeys(new Set(allDateStrings));
  };

  const collapseAllDays = () => {
    setExpandedDayKeys(new Set());
  };

  // In Reporting mode: Dynamic Adaptive Hub states
  const [isFilterDrawerOpen, setIsFilterDrawerOpen] = useState(false);
  const [showDetailsInHero, setShowDetailsInHero] = useState(false);
  const [summaryLayoutMode, setSummaryLayoutMode] = useState(() => {
    try {
      return localStorage.getItem('karsync_report_summary_layout') || 'grid';
    } catch {
      return 'grid';
    }
  });
  const handleSetSummaryLayoutMode = (mode) => {
    setSummaryLayoutMode(mode);
    try {
      localStorage.setItem('karsync_report_summary_layout', mode);
    } catch (_) {}
  };
  const [reportSearch, setReportSearch] = useState('');
  const [isSearchPickerOpen, setIsSearchPickerOpen] = useState(false);
  const [searchSelectedIndex, setSearchSelectedIndex] = useState(0);
  const searchInputRef = useRef(null);

  // Keyboard shortcut: Pressing '/' or '\' focuses the search input in reports view
  useEffect(() => {
    const handleGlobalKeyDown = (e) => {
      if (viewMode !== 'logs') return;
      // Do not trigger if user is already typing in an input, textarea, or contentEditable element
      const activeTag = document.activeElement?.tagName?.toLowerCase();
      if (activeTag === 'input' || activeTag === 'textarea' || document.activeElement?.isContentEditable) {
        return;
      }
      if (e.key === '/' || e.key === '\\') {
        e.preventDefault();
        if (searchInputRef.current) {
          searchInputRef.current.focus();
          searchInputRef.current.select?.();
          setIsSearchPickerOpen(true);
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [viewMode]);

  // Filters for reporting
  const [selectedWorkerId, setSelectedWorkerId] = useState('all');
  const [selectedGroupId, setSelectedGroupId] = useState('all');
  const [selectedSettlementStatus, setSelectedSettlementStatus] = useState('all'); // 'all' | 'current' | 'settled'
  const [selectedType, setSelectedType] = useState('all');
  const [selectedSectionId, setSelectedSectionId] = useState('all');
  const [reportFormat, setReportFormat] = useState('summary'); // 'summary' | 'detailed'

  const clearAllFilters = () => {
    setSelectedWorkerId('all');
    setSelectedGroupId('all');
    setSelectedSettlementStatus('all');
    setSelectedType('all');
    setSelectedSectionId('all');
    setReportSearch('');
    setShowDetailsInHero(false);
  };
  
  // Date range defaults to current month
  const [dateFrom, setDateFrom] = useState(() => `${getCurrentYearMonth()}-01`);
  const [dateTo, setDateTo] = useState(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const lastDay = new Date(y, Number(m), 0).getDate();
    return `${y}-${m}-${String(lastDay).padStart(2, '0')}`;
  });
  const [activeDatePreset, setActiveDatePreset] = useState('thisMonth'); // 'thisMonth' | 'lastMonth' | 'last30Days' | 'custom'

  const applyDatePreset = (presetKey) => {
    setActiveDatePreset(presetKey);
    const now = new Date();
    if (presetKey === 'thisMonth') {
      const ym = getCurrentYearMonth();
      const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
      setDateFrom(`${ym}-01`);
      setDateTo(`${ym}-${String(lastDay).padStart(2, '0')}`);
    } else if (presetKey === 'lastMonth') {
      const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const y = prevDate.getFullYear();
      const m = String(prevDate.getMonth() + 1).padStart(2, '0');
      const lastDay = new Date(y, prevDate.getMonth() + 1, 0).getDate();
      setDateFrom(`${y}-${m}-01`);
      setDateTo(`${y}-${m}-${String(lastDay).padStart(2, '0')}`);
    } else if (presetKey === 'last30Days') {
      const past = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      const toY = now.getFullYear();
      const toM = String(now.getMonth() + 1).padStart(2, '0');
      const toD = String(now.getDate()).padStart(2, '0');
      const fromY = past.getFullYear();
      const fromM = String(past.getMonth() + 1).padStart(2, '0');
      const fromD = String(past.getDate()).padStart(2, '0');
      setDateFrom(`${fromY}-${fromM}-${fromD}`);
      setDateTo(`${toY}-${toM}-${toD}`);
    } else if (presetKey === 'allTime') {
      setDateFrom('2020-01-01');
      const toY = now.getFullYear();
      const toM = String(now.getMonth() + 1).padStart(2, '0');
      const toD = String(now.getDate()).padStart(2, '0');
      setDateTo(`${toY}-${toM}-${toD}`);
    }
  };

  // Inspected date string for quick modal inspection from monthly calendar
  const [inspectedDateStr, setInspectedDateStr] = useState(null);
  useEffect(() => {
    const handleInspect = (e) => {
      if (e.detail?.date) {
        setDateFrom(e.detail.date);
        setDateTo(e.detail.date);
        setInspectedDateStr(e.detail.date);
      }
    };
    window.addEventListener('inspectDate', handleInspect);
    return () => window.removeEventListener('inspectDate', handleInspect);
  }, []);

  // Open a specific day requested from outside (e.g. the audit log "eye" button):
  // show the monthly calendar on that month and open the day's details.
  useEffect(() => {
    const date = navTarget?.date;
    if (!date) return;
    setViewMode('calendar');
    setCalendarMonth(String(date).slice(0, 7));
    setInspectedDateStr(date);
    if (onNavConsumed) onNavConsumed();
  }, [navTarget]);

  // Listen to external group navigation (e.g. clicking on task group in dashboard)
  useEffect(() => {
    const handleFilterGroup = async (e) => {
      let gId = e.detail?.groupId;
      const gName = e.detail?.groupName;
      if (!gId && gName) {
        try {
          const match = await db.groups.where('name').equalsIgnoreCase(gName).first();
          if (match) gId = match.id;
        } catch (_) {}
      }
      if (gId) {
        setSelectedGroupId(String(gId));
      }
      setViewMode('logs');
      setReportFormat('detailed');
    };
    window.addEventListener('karsync-filter-group', handleFilterGroup);
    return () => window.removeEventListener('karsync-filter-group', handleFilterGroup);
  }, []);

  const targetProjectId = currentProject?.id || DEFAULT_PROJECT_ID;

  // Fetch project sections
  const projectSections = useLiveQuery(
    async () => {
      if (!targetProjectId) return [];
      return await db.projectSections.where('projectId').equals(targetProjectId).toArray();
    },
    [targetProjectId]
  ) || [];

  const sectionMap = useMemo(() => {
    const map = {};
    projectSections.forEach((s) => {
      map[s.id] = s;
    });
    return map;
  }, [projectSections]);

  // Dexie live queries (Reactive) scoped to active project with fallback for legacy records
  const workers = useLiveQuery(
    async () => {
      const list = await db.workers.toArray();
      return list.filter((w) => isWorkerInProject(w, targetProjectId));
    },
    [targetProjectId]
  ) || [];

  const rawLogs = useLiveQuery(
    async () => {
      const [list, wList] = await Promise.all([
        db.attendanceLogs.toArray(),
        db.workers.toArray()
      ]);
      const projectWorkerIds = new Set(
        wList
          .filter((w) => (w.projectId || DEFAULT_PROJECT_ID) === targetProjectId)
          .map((w) => String(w.id))
      );
      return list.filter((l) => 
        (l.projectId || DEFAULT_PROJECT_ID) === targetProjectId || 
        projectWorkerIds.has(String(l.workerId))
      );
    },
    [targetProjectId]
  ) || [];

  // Deduplicate logs by workerId + date in memory to guarantee 1 log per worker per day
  const allLogs = useMemo(() => {
    const map = new Map();
    rawLogs.forEach((l) => {
      const key = `${String(l.workerId)}_${l.date}`;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, l);
      } else {
        const timeL = l.updatedAt || l.createdAt || '';
        const timeEx = existing.updatedAt || existing.createdAt || '';
        if (timeL.localeCompare(timeEx) > 0) {
          map.set(key, l);
        }
      }
    });
    return Array.from(map.values());
  }, [rawLogs]);

  const workerMap = useMemo(() => {
    const map = {};
    workers.forEach((w) => {
      map[w.id] = w;
      map[String(w.id)] = w;
    });
    return map;
  }, [workers]);

  // Live query groups for current project with fallback for legacy/unscoped records
  const groups = useLiveQuery(
    async () => {
      try {
        const [allDbGroups, allDbWorkers] = await Promise.all([
          db.groups.toArray(),
          db.workers.toArray()
        ]);
        const projectWorkerGroupIds = new Set(
          allDbWorkers
            .filter((w) => isWorkerInProject(w, targetProjectId) && w.groupId)
            .map((w) => String(w.groupId))
        );
        let list = allDbGroups.filter((g) => 
          !targetProjectId || 
          !g.projectId || 
          String(g.projectId) === String(targetProjectId) ||
          (g.projectId || DEFAULT_PROJECT_ID) === targetProjectId ||
          projectWorkerGroupIds.has(String(g.id))
        );
        if (list.length === 0 && allDbGroups.length > 0) {
          list = allDbGroups;
        }
        return list;
      } catch (err) {
        console.error('Error fetching groups in CalendarReportsView:', err);
        return [];
      }
    },
    [targetProjectId]
  ) || [];

  // Group options combining db.groups and any group referenced by workers
  const groupOptions = useMemo(() => {
    const list = [...groups];
    const existingIds = new Set(list.map((g) => String(g.id)));
    workers.forEach((w) => {
      if (w.groupId && !existingIds.has(String(w.groupId))) {
        list.push({
          id: w.groupId,
          name: w.groupName || w.groupId,
          projectId: targetProjectId
        });
        existingIds.add(String(w.groupId));
      }
    });
    return list;
  }, [groups, workers, targetProjectId]);

  const groupMap = useMemo(() => {
    const map = {};
    groupOptions.forEach((g) => {
      map[g.id] = g;
      map[String(g.id)] = g;
    });
    return map;
  }, [groupOptions]);

  // Live query payments to track settlement receipts & dates
  const allPayments = useLiveQuery(
    async () => {
      const [list, wList] = await Promise.all([
        db.payments.toArray(),
        db.workers.toArray()
      ]);
      const projectWorkerIds = new Set(
        wList
          .filter((w) => (w.projectId || DEFAULT_PROJECT_ID) === targetProjectId)
          .map((w) => String(w.id))
      );
      return list.filter((p) => 
        (p.projectId || DEFAULT_PROJECT_ID) === targetProjectId || 
        projectWorkerIds.has(String(p.workerId))
      );
    },
    [targetProjectId]
  ) || [];

  const settledLogIds = useMemo(() => {
    const ids = new Set();
    workers.forEach((w) => {
      const workerLogs = allLogs.filter(l => String(l.workerId) === String(w.id));
      const workerPayments = allPayments.filter(p => String(p.workerId) === String(w.id) || (w.groupId && p.groupId === w.groupId));
      const fin = calculateWorkerFinancials(w, workerLogs, workerPayments);
      workerLogs.forEach(l => {
        if (fin.isLogSettled(l)) {
          ids.add(String(l.id));
        }
      });
    });
    return ids;
  }, [workers, allLogs, allPayments]);

  const isLogSettled = (log) => {
    return settledLogIds.has(String(log.id));
  };

  // Filter workers list for worker dropdown when a group is selected (both summary & detailed)
  const workersForSelect = useMemo(() => {
    if (selectedGroupId === 'all') return workers;
    if (selectedGroupId === 'unassigned') {
      return workers.filter((w) => !w.groupId);
    }
    return workers.filter((w) => String(w.groupId) === String(selectedGroupId));
  }, [workers, selectedGroupId]);

  // Search picker items for instant suggestion & keyboard arrow navigation
  const searchPickerItems = useMemo(() => {
    const q = reportSearch.trim().toLowerCase();
    const items = [];

    // Filter groups
    const matchedGroups = groupOptions.filter((g) => !q || g.name.toLowerCase().includes(q));
    matchedGroups.forEach((g) => {
      items.push({
        type: 'group',
        id: String(g.id),
        name: g.name,
        count: workers.filter((w) => String(w.groupId) === String(g.id)).length
      });
    });

    // Filter workers
    const matchedWorkers = workers.filter(
      (w) => !q || w.name.toLowerCase().includes(q) || (w.role && w.role.toLowerCase().includes(q))
    );
    matchedWorkers.forEach((w) => {
      items.push({
        type: 'worker',
        id: String(w.id),
        name: w.name,
        role: w.role,
        groupName: w.groupId && groupMap[w.groupId] ? groupMap[w.groupId].name : null
      });
    });

    return items;
  }, [groupOptions, workers, groupMap, reportSearch]);

  // ========================================================
  // 1. MONTHLY TIMELINE DATA (Day-by-Day Detailed Breakdown)
  // ========================================================
  const monthTimelineData = useMemo(() => {
    const monthDetails = getCalendarMonthDetails(calendarMonth, calendarType, language);
    const list = [];

    let totalMonthDaysWorked = 0;
    let totalMonthOt = 0;
    let totalMonthSalary = 0;
    let totalEntriesCount = 0;

    monthDetails.days.forEach((dayInfo) => {
      const dateStr = dayInfo.dateStr;
      const dayLogs = allLogs.filter((l) => l.date === dateStr);

      const totalWorkers = dayLogs.length;
      totalEntriesCount += totalWorkers;
      const fullDaysCount = dayLogs.filter((l) => l.type === 'full').length;
      const halfDaysCount = dayLogs.filter((l) => l.type === 'half').length;
      const hourlyDaysCount = dayLogs.filter((l) => l.type === 'hourly').length;
      const totalOvertime = dayLogs.reduce((acc, l) => acc + (Number(l.overtimeHours) || 0), 0);
      const totalPay = dayLogs.reduce((acc, l) => acc + (Number(l.totalDayPay) || 0), 0);

      if (totalWorkers > 0) {
        totalMonthDaysWorked += 1;
        totalMonthOt = Number((totalMonthOt + totalOvertime).toFixed(4));
        totalMonthSalary = roundCurrency(totalMonthSalary + totalPay, currency);
      }

      // Collect notes
      const notesList = [];
      dayLogs.forEach((l) => {
        if (l.notes && l.notes.trim()) {
          const workerName = workerMap[l.workerId]?.name || copy.unknownWorker;
          notesList.push({
            workerId: l.workerId,
            workerName,
            text: l.notes.trim(),
            log: l
          });
        }
      });

      list.push({
        dayNumber: dayInfo.dayNumber,
        dateStr,
        dayOfWeek: dayInfo.dayOfWeek,
        isFriday: dayInfo.isFriday,
        logs: dayLogs,
        totalWorkers,
        fullDaysCount,
        halfDaysCount,
        hourlyDaysCount,
        totalOvertime,
        totalPay,
        notesList
      });
    });

    return {
      days: list,
      monthStats: {
        daysWorked: totalMonthDaysWorked,
        totalOvertime: Number(totalMonthOt.toFixed(4)),
        totalSalary: totalMonthSalary,
        totalEntries: totalEntriesCount
      }
    };
  }, [calendarMonth, calendarType, language, allLogs, currency, workerMap, copy.unknownWorker]);

  // Filter & Search on timeline days
  const displayedTimelineDays = useMemo(() => {
    let result = monthTimelineData.days;

    if (filterOnlyWithLogs) {
      result = result.filter((d) => d.totalWorkers > 0);
    }

    if (timelineSearch.trim()) {
      const q = timelineSearch.toLowerCase();
      result = result.filter((d) => {
        if (d.dateStr.includes(q)) return true;
        const hasWorker = d.logs.some((l) => {
          const w = workerMap[l.workerId];
          return w && w.name.toLowerCase().includes(q);
        });
        if (hasWorker) return true;
        const hasNotes = d.notesList.some((n) => n.text.toLowerCase().includes(q));
        return hasNotes;
      });
    }

    if (!sortAscending) {
      result = [...result].reverse();
    }

    return result;
  }, [monthTimelineData, filterOnlyWithLogs, timelineSearch, sortAscending, workerMap]);

  // ========================================================
  // 2. CALENDAR GRID MATRIX
  // ========================================================
  const calendarData = useMemo(() => {
    const monthDetails = getCalendarMonthDetails(calendarMonth, calendarType, language);
    const isJalali = monthDetails.isJalali;

    const dayLogsMap = {};
    allLogs.forEach((l) => {
      if (l.date) {
        if (!dayLogsMap[l.date]) dayLogsMap[l.date] = [];
        dayLogsMap[l.date].push(l);
      }
    });

    const days = [];
    const blankSlots = isJalali
      ? (monthDetails.firstDayOfWeek + 1) % 7
      : monthDetails.firstDayOfWeek;

    for (let i = 0; i < blankSlots; i++) {
      days.push(null);
    }

    monthDetails.days.forEach((dayInfo) => {
      const dateStr = dayInfo.dateStr;
      const dayLogs = dayLogsMap[dateStr] || [];
      const totalWorkers = dayLogs.length;
      const totalOvertime = dayLogs.reduce((acc, l) => acc + (Number(l.overtimeHours) || 0), 0);
      const totalPay = dayLogs.reduce((acc, l) => acc + (Number(l.totalDayPay) || 0), 0);

      days.push({
        dayNumber: dayInfo.dayNumber,
        dateStr,
        dayOfWeek: dayInfo.dayOfWeek,
        isFriday: dayInfo.isFriday,
        logs: dayLogs,
        totalWorkers,
        totalOvertime,
        totalPay
      });
    });

    return days;
  }, [calendarMonth, calendarType, language, allLogs]);

  // Modal inspection logs
  const inspectedDateLogs = useMemo(() => {
    if (!inspectedDateStr) return [];
    return allLogs.filter((l) => l.date === inspectedDateStr);
  }, [allLogs, inspectedDateStr]);

  const inspectedTotalPay = useMemo(() => {
    return inspectedDateLogs.reduce((acc, l) => acc + (Number(l.totalDayPay) || 0), 0);
  }, [inspectedDateLogs]);

  // ========================================================
  // 3. REPORTING ENGINE DATA (Summary vs Detailed)
  // ========================================================
  const filteredLogs = useMemo(() => {
    return allLogs
      .filter((log) => {
        if (selectedWorkerId !== 'all' && String(log.workerId) !== String(selectedWorkerId)) return false;
        if (selectedType !== 'all' && log.type !== selectedType) return false;
        if (selectedSectionId !== 'all') {
          if (selectedSectionId === 'unassigned') {
            if (log.sectionId) return false;
          } else if (String(log.sectionId) !== String(selectedSectionId)) {
            return false;
          }
        }
        // Filters for Group and Settlement Status (applies to both Summary and Detailed reports)
        if (selectedGroupId !== 'all') {
          const w = workerMap[String(log.workerId)];
          if (selectedGroupId === 'unassigned') {
            if (w?.groupId) return false;
          } else {
            if (!w || String(w.groupId) !== String(selectedGroupId)) return false;
          }
        }
        if (selectedSettlementStatus === 'current') {
          if (isLogSettled(log)) return false;
        } else if (selectedSettlementStatus === 'settled') {
          if (!isLogSettled(log)) return false;
        }
        if (dateFrom && log.date < dateFrom) return false;
        if (dateTo && log.date > dateTo) return false;
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [allLogs, selectedWorkerId, selectedType, selectedSectionId, selectedGroupId, selectedSettlementStatus, dateFrom, dateTo, workerMap]);

  // Project section breakdown in reporting
  const sectionBreakdown = useMemo(() => {
    if (projectSections.length === 0) return [];
    const breakdown = {};

    projectSections.forEach((s) => {
      breakdown[s.id] = {
        id: s.id,
        name: s.name,
        days: 0,
        otHours: 0,
        totalCost: 0,
        entriesCount: 0
      };
    });

    breakdown['unassigned'] = {
      id: 'unassigned',
      name: copy.generalSection,
      days: 0,
      otHours: 0,
      totalCost: 0,
      entriesCount: 0
    };

    filteredLogs.forEach((l) => {
      const targetSecId = l.sectionId && breakdown[String(l.sectionId)] ? String(l.sectionId) : 'unassigned';
      const item = breakdown[targetSecId];
      item.days += l.type === 'hourly' ? 0 : l.type === 'half' ? 0.5 : 1.0;
      item.otHours += Number(l.overtimeHours) || 0;
      item.totalCost += Number(l.totalDayPay) || 0;
      item.entriesCount += 1;
    });

    return Object.values(breakdown).filter((b) => b.entriesCount > 0);
  }, [filteredLogs, projectSections, language]);

  const aggregatedStats = useMemo(() => {
    let days = 0;
    let otHours = 0;
    let basePay = 0;
    let otPay = 0;
    let totalPay = 0;
    let settledPay = 0;
    let unsettledPay = 0;
    let settledEntries = 0;
    let unsettledEntries = 0;

    filteredLogs.forEach((l) => {
      days += l.type === 'hourly' ? 0 : l.type === 'half' ? 0.5 : 1.0;
      otHours += Number(l.overtimeHours) || 0;
      basePay += Number(l.calculatedDailyWage) || 0;
      otPay += Number(l.calculatedOvertimeWage) || 0;
      const dayTotal = Number(l.totalDayPay) || 0;
      totalPay += dayTotal;

      if (isLogSettled(l)) {
        settledPay += dayTotal;
        settledEntries += 1;
      } else {
        unsettledPay += dayTotal;
        unsettledEntries += 1;
      }
    });

    const settledPercent = totalPay > 0 ? Math.round((settledPay / totalPay) * 100) : 0;
    const unsettledPercent = totalPay > 0 ? 100 - settledPercent : 0;

    return {
      entriesCount: filteredLogs.length,
      days,
      otHours,
      basePay: roundCurrency(basePay, currency),
      otPay: roundCurrency(otPay, currency),
      totalPay: roundCurrency(totalPay, currency),
      settledPay: roundCurrency(settledPay, currency),
      unsettledPay: roundCurrency(unsettledPay, currency),
      settledEntries,
      unsettledEntries,
      settledPercent,
      unsettledPercent
    };
  }, [filteredLogs, currency, isLogSettled]);

  const summaryGroupedData = useMemo(() => {
    const grouped = {};

    filteredLogs.forEach((log) => {
      if (!grouped[log.workerId]) {
        grouped[log.workerId] = {
          workerId: log.workerId,
          fullDaysCount: 0,
          fullDaysPay: 0,
          halfDaysCount: 0,
          halfDaysPay: 0,
          hourlyDaysCount: 0,
          overtimeHours: 0,
          overtimePay: 0,
          totalPay: 0
        };
      }
      const g = grouped[log.workerId];
      if (log.type === 'half') {
        g.halfDaysCount += 1;
        g.halfDaysPay += Number(log.calculatedDailyWage) || 0;
      } else if (log.type === 'hourly') {
        g.hourlyDaysCount += 1;
      } else {
        g.fullDaysCount += 1;
        g.fullDaysPay += Number(log.calculatedDailyWage) || 0;
      }
      g.overtimeHours += Number(log.overtimeHours) || 0;
      g.overtimePay += Number(log.calculatedOvertimeWage) || 0;
      g.totalPay += Number(log.totalDayPay) || 0;
    });

    return Object.values(grouped).map((g) => {
      const worker = workerMap[g.workerId] || { name: 'Unknown', role: '' };
      return {
        ...g,
        fullDaysPay: roundCurrency(g.fullDaysPay, currency),
        halfDaysPay: roundCurrency(g.halfDaysPay, currency),
        overtimePay: roundCurrency(g.overtimePay, currency),
        totalPay: roundCurrency(g.totalPay, currency),
        worker
      };
    });
  }, [filteredLogs, workerMap, currency]);

  // Search-filtered worker summaries
  const displayedWorkerSummaries = useMemo(() => {
    if (!reportSearch.trim()) return summaryGroupedData;
    const q = reportSearch.toLowerCase().trim();
    return summaryGroupedData.filter((r) => {
      const name = (r.worker.name || '').toLowerCase();
      const role = (r.worker.role || '').toLowerCase();
      const groupName = (groupMap[r.worker.groupId]?.name || '').toLowerCase();
      return name.includes(q) || role.includes(q) || groupName.includes(q);
    });
  }, [summaryGroupedData, reportSearch, groupMap]);

  // Grouped aggregation across all project workgroups
  const groupSummaries = useMemo(() => {
    const map = {};

    filteredLogs.forEach((log) => {
      const w = workerMap[log.workerId];
      const gId = w?.groupId ? String(w.groupId) : 'unassigned';
      if (!map[gId]) {
        map[gId] = {
          groupId: gId,
          groupName: gId === 'unassigned' ? copy.independentWorkers : (groupMap[gId]?.name || gId),
          workerIds: new Set(),
          fullDays: 0,
          halfDays: 0,
          hourlyDays: 0,
          totalOt: 0,
          totalPay: 0,
          entriesCount: 0
        };
      }
      const item = map[gId];
      item.workerIds.add(String(log.workerId));
      if (log.type === 'half') item.halfDays += 1;
      else if (log.type === 'hourly') item.hourlyDays += 1;
      else item.fullDays += 1;
      item.totalOt += Number(log.overtimeHours) || 0;
      item.totalPay += Number(log.totalDayPay) || 0;
      item.entriesCount += 1;
    });

    const list = Object.values(map).map((g) => ({
      ...g,
      workersCount: g.workerIds.size,
      totalOt: Number(g.totalOt.toFixed(2)),
      totalPay: roundCurrency(g.totalPay, currency)
    }));

    if (!reportSearch.trim()) return list;
    const q = reportSearch.toLowerCase().trim();
    return list.filter((g) => g.groupName.toLowerCase().includes(q));
  }, [filteredLogs, workerMap, groupMap, language, currency, reportSearch]);

  // Delete an individual log
  const handleDeleteLog = async (logId) => {
    try {
      const target = await db.attendanceLogs.get(logId);
      if (target && isLogSettled(target)) {
        alert(copy.deleteLockedAlert);
        return;
      }
    } catch (_) {}

    if (window.confirm(copy.deleteConfirm)) {
      await db.attendanceLogs.delete(logId);
      deleteLogLive(logId).catch(() => {});
    }
  };

  // Month shifting helper
  const handleMonthShift = (delta) => {
    setCalendarMonth((prev) => shiftCalendarMonth(prev, delta, calendarType, language));
  };

  const isJalali = isJalaliCalendar(calendarType, language);
  const weekDayLabels = useMemo(() => {
    if (isJalali) {
      if (langKey === 'ku') {
        return ['شەممە', 'یەکشەممە', 'دووشەممە', 'سێشەممە', 'چوارشەممە', 'پێنجشەممە', 'هەینی'];
      }
      if (langKey === 'en') {
        return ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
      }
      return ['شنبه', 'یک‌شنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنج‌شنبه', 'جمعه'];
    }
    return copy.weekDays;
  }, [isJalali, langKey, copy.weekDays]);

  return (
    <div className="space-y-6 pb-20">
      
      {/* Top Header: Liquid Glass Capsule with 3-Way Mode Switcher & Integrated Actions */}
      <div className="relative overflow-hidden rounded-3xl p-5 sm:p-6 backdrop-blur-2xl bg-white/75 dark:bg-slate-900/75 border border-white/60 dark:border-white/10 shadow-xl shadow-slate-200/50 dark:shadow-black/30 transition-all duration-300 no-print">
        <div className="absolute -top-24 -right-24 w-60 h-60 bg-sky-500/10 dark:bg-sky-400/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-60 h-60 bg-indigo-500/10 dark:bg-indigo-400/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-sky-500 to-indigo-600 flex items-center justify-center text-white shadow-md shadow-sky-500/20 flex-shrink-0">
              <CalendarDays className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl sm:text-2xl font-black text-slate-800 dark:text-white tracking-tight">
                {copy.pageTitle}
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                {copy.pageSubtitle}
              </p>
            </div>
          </div>

          {/* Action Controls: Pure Segmented View Switcher & Action Capsule */}
          <div className="flex items-center gap-3 flex-wrap sm:flex-nowrap">
            {/* Pure 3-Mode Switcher */}
            <div className="h-[52px] sm:h-[56px] flex items-center gap-1 sm:gap-1.5 bg-slate-100/80 dark:bg-slate-800/80 p-1.5 rounded-2xl border border-slate-200/60 dark:border-slate-700/60 shadow-inner flex-shrink-0 backdrop-blur-md">
              {[
                { id: 'timeline', label: copy.tabTimeline, icon: CalendarDays },
                { id: 'calendar', label: copy.tabCalendar, icon: LayoutGrid },
                { id: 'logs', label: copy.tabLogs, icon: Sparkles }
              ].map((tab) => {
                const Icon = tab.icon;
                const isSelected = viewMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setViewMode(tab.id)}
                    aria-label={tab.label}
                    title={tab.label}
                    className={`relative h-full flex items-center gap-2 rounded-xl transition-all duration-300 active:scale-95 cursor-pointer ${
                      isSelected
                        ? 'bg-sky-500 text-white shadow-md shadow-sky-500/30 font-bold px-3.5 sm:px-4'
                        : 'text-slate-500 hover:text-slate-900 hover:bg-white/70 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-700/50 px-2.5 sm:px-3'
                    }`}
                  >
                    <Icon className="w-5 h-5 flex-shrink-0" />
                    {isSelected && (
                      <span className="text-xs font-semibold whitespace-nowrap">
                        {tab.label}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Export & Utility Actions Dock */}
            <div className="h-[52px] sm:h-[56px] flex items-center gap-1.5 bg-slate-100/80 dark:bg-slate-800/80 p-1.5 rounded-2xl border border-slate-200/60 dark:border-slate-700/60 shadow-inner flex-shrink-0 backdrop-blur-md">
              {/* Personnel / Workers Management Button */}
              {canManageWorkers && (
                <>
                  <button
                    type="button"
                    onClick={() => setIsWorkersModalOpen(true)}
                    className="h-full px-3 text-xs font-bold text-sky-600 dark:text-sky-400 hover:text-white hover:bg-sky-500 dark:hover:bg-sky-500 rounded-xl transition-all duration-200 active:scale-95 flex items-center gap-1.5 cursor-pointer shadow-xs bg-sky-500/10 dark:bg-sky-500/10 border border-sky-500/20"
                    title={copy.personnelTooltip}
                    aria-label={copy.personnelButton}
                  >
                    <Users className="w-4.5 h-4.5 flex-shrink-0" />
                    <span className="hidden sm:inline">{copy.personnelButton}</span>
                  </button>

                  <div className="w-px h-5 bg-slate-200 dark:bg-slate-700 mx-0.5" />
                </>
              )}

              {/* Quick Export to Excel */}
              <button
                type="button"
                onClick={() => exportAttendanceToExcel({ logs: filteredLogs, workers, reportType: reportFormat, language, currency, calendarType })}
                className="h-full aspect-square text-slate-500 hover:text-emerald-600 hover:bg-white/80 dark:text-slate-400 dark:hover:text-emerald-400 dark:hover:bg-slate-700/60 rounded-xl transition-all duration-200 active:scale-95 flex items-center justify-center cursor-pointer"
                title={t('exportExcel')}
                aria-label={t('exportExcel')}
              >
                <FileSpreadsheet className="w-4.5 h-4.5 text-emerald-500 flex-shrink-0" />
              </button>

              {/* Quick Print PDF */}
              <button
                type="button"
                onClick={() => setIsPrintOpen(true)}
                className="h-full aspect-square text-slate-500 hover:text-sky-600 hover:bg-white/80 dark:text-slate-400 dark:hover:text-sky-400 dark:hover:bg-slate-700/60 rounded-xl transition-all duration-200 active:scale-95 flex items-center justify-center cursor-pointer"
                title={t('printPdf')}
                aria-label={t('printPdf')}
              >
                <Printer className="w-4.5 h-4.5 flex-shrink-0" />
              </button>

              {canWriteAttendance && (
                <>
                  <div className="w-px h-5 bg-slate-200 dark:bg-slate-700 mx-0.5" />

                  {/* Recycle Bin Action Button */}
                  <button
                    type="button"
                    onClick={() => setIsRecycleBinOpen(true)}
                    aria-label={copy.recycleBinLabel}
                    title={copy.recycleBinLabel}
                    className="h-full aspect-square rounded-xl text-slate-400 hover:text-amber-500 hover:bg-white/80 dark:text-slate-400 dark:hover:text-amber-400 dark:hover:bg-slate-700/60 transition-all active:scale-95 flex items-center justify-center flex-shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-4.5 h-4.5 flex-shrink-0" />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ======================================================== */}
      {/* VIEW 1: MONTHLY DAY-BY-DAY BREAKDOWN LIST (TIMELINE)     */}
      {/* ======================================================== */}
      {viewMode === 'timeline' && (
        <div className="space-y-4 no-print">
          
          {/* Top Month Selector & Executive Hero Command Banner (Matching Dashboard Identity) */}
          <div className="relative overflow-hidden rounded-3xl p-4 sm:p-6 lg:p-7 backdrop-blur-2xl bg-gradient-to-br from-slate-900/90 via-slate-900/95 to-slate-950 text-white border border-white/10 shadow-2xl">
            <div className="absolute top-0 right-1/4 w-96 h-96 bg-sky-500/15 rounded-full blur-3xl pointer-events-none" />
            <div className="absolute -bottom-10 right-0 w-80 h-80 bg-indigo-600/10 rounded-full blur-3xl pointer-events-none" />

            <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-3.5 sm:gap-6 items-center">
              {/* Main Monthly Metrics */}
              <div className={`${(canWriteAttendance || canManageWorkers) ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-2.5 sm:space-y-4`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-semibold text-sky-400 min-w-0">
                    <CalendarCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                    <span className="truncate whitespace-nowrap">{copy.monthlyPulse}</span>
                  </div>

                  {/* Compact Month Switcher Pill */}
                  <div className="flex items-center gap-1 sm:gap-1.5 bg-white/10 p-0.5 sm:p-1 rounded-2xl border border-white/10 backdrop-blur-md shrink-0">
                    <button
                      onClick={() => handleMonthShift(direction === 'rtl' ? 1 : -1)}
                      className="p-1 sm:p-1.5 hover:bg-white/20 rounded-xl transition-all text-white cursor-pointer"
                      title={copy.prevMonth}
                    >
                      {direction === 'rtl' ? <ChevronRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : <ChevronLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
                    </button>
                    <div className="relative flex items-center justify-center cursor-pointer min-w-[6.2rem] sm:min-w-[7.5rem]">
                      <span className="text-[11px] sm:text-xs font-bold text-white px-1.5 sm:px-2 py-0.5 whitespace-nowrap">
                        {formatMonthWithYear(calendarMonth, language, calendarType, numberFormat)}
                      </span>
                      <input
                        type="month"
                        value={calendarMonth}
                        onChange={(e) => setCalendarMonth(e.target.value)}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      />
                    </div>
                    <button
                      onClick={() => handleMonthShift(direction === 'rtl' ? -1 : 1)}
                      className="p-1 sm:p-1.5 hover:bg-white/20 rounded-xl transition-all text-white cursor-pointer"
                      title={copy.nextMonth}
                    >
                      {direction === 'rtl' ? <ChevronLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : <ChevronRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <div className="text-2xl sm:text-4xl md:text-5xl font-black tracking-tight text-white flex items-baseline gap-2">
                    <span dir="ltr" className="font-mono">{formatAmount(monthTimelineData.monthStats.totalSalary, currency)}</span>
                    <span className="text-xs sm:text-base font-bold text-sky-400">{getCurrencySymbol(currency, language)}</span>
                  </div>
                  <p className="text-[11px] sm:text-sm text-slate-400 mt-0.5 sm:mt-1">
                    {copy.totalGrossWages}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 sm:gap-3 pt-0.5 sm:pt-1 text-[11px] sm:text-xs">
                  <div className="px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-xl bg-white/10 border border-white/10 backdrop-blur-md flex items-center gap-1.5 sm:gap-2">
                    <span className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-emerald-400 shrink-0" />
                    <span className="text-slate-300 hidden sm:inline">{copy.workingDays}</span>
                    <span className="font-black text-white whitespace-nowrap">{monthTimelineData.monthStats.daysWorked} {copy.unitDays}</span>
                  </div>

                  <div className="px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-xl bg-white/10 border border-white/10 backdrop-blur-md flex items-center gap-1.5 sm:gap-2">
                    <span className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-amber-400 shrink-0" />
                    <span className="text-slate-300 hidden sm:inline">{copy.totalOvertime}</span>
                    <span className="font-black font-mono text-white whitespace-nowrap">
                      <span dir="ltr" className="inline-block">+{formatHoursDigital(monthTimelineData.monthStats.totalOvertime)}</span>
                    </span>
                  </div>

                  <div className="px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-xl bg-white/10 border border-white/10 backdrop-blur-md flex items-center gap-1.5 sm:gap-2">
                    <span className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-sky-400 shrink-0" />
                    <span className="text-slate-300">{copy.entriesCount}</span>
                    <span className="font-black font-mono text-white">{monthTimelineData.monthStats.totalEntries}</span>
                  </div>
                </div>
              </div>

              {/* Quick Action Dock */}
              {(canWriteAttendance || canManageWorkers) && (
                <div className="lg:col-span-5 grid grid-cols-2 sm:flex sm:flex-col gap-2 sm:gap-3 bg-white/5 p-2 sm:p-4 rounded-2xl border border-white/10 backdrop-blur-md">
                  {canWriteAttendance && (
                    <button
                      type="button"
                      onClick={() => onOpenLoggingModal && onOpenLoggingModal(getTodayDateString())}
                      className="w-full flex items-center justify-center gap-1.5 sm:gap-2 py-2.5 sm:py-3.5 px-2.5 sm:px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-white font-bold text-[11px] sm:text-xs shadow-lg shadow-sky-500/25 transition-all duration-300 cursor-pointer active:scale-95 whitespace-nowrap"
                    >
                      <CalendarPlus className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                      <span className="truncate">{copy.logDailyAttendance}</span>
                    </button>
                  )}

                  {/* Contextual AI Attendance Copilot Button */}
                  <button
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent('karsync-open-ai-assistant'))}
                    className={`flex items-center justify-center gap-1.5 sm:gap-2 py-2.5 sm:py-3 px-2.5 sm:px-3 rounded-xl bg-gradient-to-r from-purple-600/30 to-indigo-600/30 hover:from-purple-600/40 hover:to-indigo-600/40 text-white font-bold text-[11px] sm:text-xs border border-purple-400/30 shadow-md shadow-purple-900/20 transition-all duration-300 cursor-pointer active:scale-95 whitespace-nowrap ${canWriteAttendance ? 'w-full' : 'col-span-2 w-full'}`}
                    title={copy.aiAssistantTooltip}
                  >
                    <Sparkles className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-purple-300 shrink-0" />
                    <span className="truncate">{copy.aiAssistantLabel}</span>
                  </button>
                </div>
              )}
            </div>

            {/* Filter & Search Sub-Dock */}
            <div className="mt-3.5 sm:mt-5 pt-3 sm:pt-4 border-t border-white/10 flex flex-col md:flex-row items-center justify-between gap-2.5 sm:gap-3">
              {/* Search input */}
              <div className="relative w-full md:w-80">
                <Search className="w-4 h-4 absolute start-3 top-2.5 text-slate-400" />
                <input
                  type="text"
                  value={timelineSearch}
                  onChange={(e) => setTimelineSearch(e.target.value)}
                  placeholder={copy.searchPlaceholder}
                  className="w-full ps-9 pe-4 py-2 text-xs bg-white/10 border border-white/15 rounded-xl text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500 transition-all"
                />
                {timelineSearch && (
                  <button
                    onClick={() => setTimelineSearch('')}
                    className="absolute end-2.5 top-2.5 text-slate-400 hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Toggles */}
              <div className="flex items-center gap-2 w-full md:w-auto justify-between md:justify-end flex-wrap sm:flex-nowrap">
                {/* Expand / Collapse All Days */}
                <div className="inline-flex items-center gap-1 bg-white/10 p-1 rounded-xl border border-white/15">
                  <button
                    type="button"
                    onClick={() => collapseAllDays()}
                    className="px-2.5 py-1 text-[11px] font-bold text-slate-300 hover:text-white rounded-lg hover:bg-white/10 transition-all flex items-center gap-1 cursor-pointer"
                    title={copy.collapseAll}
                  >
                    <ChevronUp className="w-3.5 h-3.5" />
                    <span>{copy.collapseAll}</span>
                  </button>
                  <div className="w-px h-3.5 bg-white/20" />
                  <button
                    type="button"
                    onClick={() => expandAllDays(displayedTimelineDays.map((d) => d.dateStr))}
                    className="px-2.5 py-1 text-[11px] font-bold text-slate-300 hover:text-white rounded-lg hover:bg-white/10 transition-all flex items-center gap-1 cursor-pointer"
                    title={copy.expandAll}
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                    <span>{copy.expandAll}</span>
                  </button>
                </div>

                {/* Filter days with logs */}
                <button
                  onClick={() => setFilterOnlyWithLogs(!filterOnlyWithLogs)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all border cursor-pointer ${
                    filterOnlyWithLogs
                      ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                      : 'bg-white/5 text-slate-400 border-white/10 hover:bg-white/10'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{filterOnlyWithLogs ? t('filterOnlyWithLogs') : t('showAllMonthDays')}</span>
                </button>

                {/* Sort order toggle */}
                <button
                  type="button"
                  onClick={toggleSortOrder}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all border border-white/15 bg-white/10 hover:bg-white/20 text-white cursor-pointer active:scale-95"
                  title={sortAscending ? copy.sortAscendingTitle : copy.sortDescendingTitle}
                >
                  {sortAscending ? (
                    <ArrowUpNarrowWide className="w-4 h-4 text-sky-400 stroke-[2.2]" />
                  ) : (
                    <ArrowDownWideNarrow className="w-4 h-4 text-amber-400 stroke-[2.2]" />
                  )}
                  <span>{sortAscending ? copy.sortAscendingLabel : copy.sortDescendingLabel}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Timeline Days List */}
          {displayedTimelineDays.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-12 text-center text-slate-400">
              <CalendarIcon className="w-12 h-12 mx-auto mb-3 opacity-30 text-sky-500" />
              <p className="text-sm font-semibold">{t('noLogsForMonth')}</p>
              {canWriteAttendance && (
                <button
                  onClick={() => onOpenLoggingModal && onOpenLoggingModal(`${calendarMonth}-01`)}
                  className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold rounded-xl shadow-sm transition-all"
                >
                  <PlusCircle className="w-4 h-4" />
                  <span>{t('logDailyAttendance')}</span>
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {displayedTimelineDays.map((dayItem) => {
                const hasLogs = dayItem.totalWorkers > 0;
                const formattedDate = formatFullDateWithWeekday(dayItem.dateStr, language, numberFormat, calendarType);
                const isFriday = dayItem.isFriday;
                const isExpanded = expandedDayKeys.has(dayItem.dateStr);

                // Compact summary worker avatars (take top 4 workers)
                const avatarWorkers = dayItem.logs.slice(0, 4).map((l) => workerMap[l.workerId] || { name: 'W' });
                const extraWorkersCount = Math.max(0, dayItem.totalWorkers - 4);

                // Shift distribution counts for this specific day
                const fullCount = dayItem.logs.filter((l) => l.type !== 'half' && l.type !== 'hourly').length;
                const halfCount = dayItem.logs.filter((l) => l.type === 'half').length;
                const hourlyCount = dayItem.logs.filter((l) => l.type === 'hourly').length;

                return (
                  <div
                    key={dayItem.dateStr}
                    className={`relative overflow-hidden rounded-3xl border transition-all duration-300 backdrop-blur-xl ${
                      hasLogs
                        ? 'bg-white/80 dark:bg-slate-900/80 border-white/70 dark:border-white/10 shadow-lg shadow-slate-200/40 dark:shadow-black/20 hover:border-sky-400/40'
                        : isFriday
                        ? 'bg-amber-500/[0.04] dark:bg-amber-500/[0.04] border-amber-500/20'
                        : 'bg-white/40 dark:bg-slate-900/40 border-slate-200/40 dark:border-slate-800/40 opacity-70 hover:opacity-100'
                    }`}
                  >
                    {/* Collapsible Header Row (Clickable to Toggle) */}
                    <div 
                      onClick={() => toggleDayExpanded(dayItem.dateStr)}
                      className={`p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 cursor-pointer select-none transition-colors ${
                        isExpanded ? 'border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/40 dark:bg-slate-800/30' : 'hover:bg-slate-50/50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      {/* Left: Day Badge & Date */}
                      <div className="flex items-center gap-3.5">
                        <div className={`w-11 h-11 sm:w-12 sm:h-12 rounded-2xl flex flex-col items-center justify-center font-black text-base border shadow-md transition-all flex-shrink-0 ${
                          hasLogs
                            ? 'bg-gradient-to-br from-sky-500 to-indigo-600 text-white border-sky-400/30 shadow-sky-500/20'
                            : isFriday
                            ? 'bg-gradient-to-br from-amber-500 to-amber-600 text-white border-amber-400/30 shadow-amber-500/20'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-400 border-slate-200 dark:border-slate-700'
                        }`}>
                          <span>{convertDigits(dayItem.dayNumber, numberFormat)}</span>
                        </div>

                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                              {formattedDate}
                            </h3>
                            {isFriday && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                                {copy.friday}
                              </span>
                            )}
                          </div>
                          
                          {/* Mini Shift Ratio Bar (when day has logs) */}
                          {hasLogs ? (
                            <div className="flex items-center gap-2 mt-1">
                              <span className="text-[11px] text-slate-400 font-mono">
                                {formatDateDisplay(dayItem.dateStr, language, numberFormat, calendarType)}
                              </span>
                              <div className="w-16 h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden flex">
                                {fullCount > 0 && (
                                  <div style={{ width: `${(fullCount / dayItem.totalWorkers) * 100}%` }} className="bg-emerald-500 h-full" title={`${fullCount} ${copy.fullDaysBadge}`} />
                                )}
                                {halfCount > 0 && (
                                  <div style={{ width: `${(halfCount / dayItem.totalWorkers) * 100}%` }} className="bg-amber-500 h-full" title={`${halfCount} ${copy.halfDaysBadge}`} />
                                )}
                                {hourlyCount > 0 && (
                                  <div style={{ width: `${(hourlyCount / dayItem.totalWorkers) * 100}%` }} className="bg-purple-500 h-full" title={`${hourlyCount} ${copy.hourlyDaysBadge}`} />
                                )}
                              </div>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400 font-mono mt-0.5 block">
                              {formatDateDisplay(dayItem.dateStr, language, numberFormat, calendarType)}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Right: Metrics & Collapse Trigger */}
                      <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
                        {hasLogs ? (
                          <>
                            {/* Avatar Stack for compact view */}
                            {!isExpanded && (
                              <div className="hidden md:flex items-center -space-x-1.5 rtl:space-x-reverse me-1">
                                {avatarWorkers.map((w, wIdx) => (
                                  <div
                                    key={wIdx}
                                    title={w.name}
                                    className="w-7 h-7 rounded-full bg-gradient-to-tr from-sky-500 to-indigo-600 border-2 border-white dark:border-slate-800 text-[10px] font-bold text-white flex items-center justify-center shadow-xs"
                                  >
                                    {w.name?.charAt(0) || 'W'}
                                  </div>
                                ))}
                                {extraWorkersCount > 0 && (
                                  <div className="w-7 h-7 rounded-full bg-slate-200 dark:bg-slate-700 border-2 border-white dark:border-slate-800 text-[10px] font-black text-slate-600 dark:text-slate-300 flex items-center justify-center shadow-xs">
                                    +{extraWorkersCount}
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Unified Day Metric Capsule (کپسول یکپارچه متریک‌های روز) */}
                            <div className="inline-flex items-center gap-2.5 px-3 py-1.5 rounded-2xl bg-slate-100/90 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/80 shadow-inner backdrop-blur-md text-xs font-bold">
                              {/* 1. Worker count */}
                              <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200" title={`${dayItem.totalWorkers} ${copy.presentWorkersTitle}`}>
                                <Users className="w-3.5 h-3.5 text-sky-500" />
                                <span>{dayItem.totalWorkers} <span className="font-normal text-[11px] text-slate-400">{copy.unitWorkers}</span></span>
                              </div>

                              {/* 2. Overtime in digital +H:MM format */}
                              {dayItem.totalOvertime > 0 && (
                                <>
                                  <div className="w-px h-3.5 bg-slate-200 dark:bg-slate-700" />
                                  <div className="flex items-center gap-1 text-amber-600 dark:text-amber-400 font-mono" title={copy.overtimeDayTitle}>
                                    <Clock className="w-3.5 h-3.5 text-amber-500" />
                                    <span>+{formatHoursDigital(dayItem.totalOvertime)}</span>
                                  </div>
                                </>
                              )}

                              {/* 3. Total day wages */}
                              <div className="w-px h-3.5 bg-slate-200 dark:bg-slate-700" />
                              <div className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-mono font-black" title={copy.dayTotalPayTitle}>
                                <Coins className="w-3.5 h-3.5 text-emerald-500" />
                                <span>{formatAmount(dayItem.totalPay, currency)}</span>
                              </div>
                            </div>
                          </>
                        ) : (
                          <span className="text-xs text-slate-400 italic px-2">
                            {t('noLogsThisDay')}
                          </span>
                        )}

                        {/* Quick Add Log Button [APP_THEME_BUTTON] */}
                        {canWriteAttendance && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (onOpenLoggingModal) onOpenLoggingModal(dayItem.dateStr);
                            }}
                            className="flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs font-bold bg-sky-500 hover:bg-sky-400 text-white shadow-md shadow-sky-500/25 transition-all cursor-pointer active:scale-95 border border-sky-400/30"
                            title={copy.quickAddLogTooltip}
                          >
                            <PlusCircle className="w-4 h-4" />
                            <span className="hidden sm:inline">{copy.quickAddLog}</span>
                          </button>
                        )}

                        {/* Collapse/Expand Chevron */}
                        <div className={`w-8 h-8 rounded-xl flex items-center justify-center transition-transform duration-300 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 ${
                          isExpanded ? 'bg-slate-200/60 dark:bg-slate-700/60 text-sky-500' : 'bg-slate-100 dark:bg-slate-800'
                        }`}>
                          {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </div>
                      </div>
                    </div>

                    {/* Collapsible Content: Micro-Rows of Workers & Notes */}
                    {isExpanded && (
                      <div className="p-4 sm:p-5 space-y-4 animate-in fade-in slide-in-from-top-2 duration-200">
                        {hasLogs ? (
                          <>
                            {/* Workers Micro-Grid / List */}
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                              {dayItem.logs.map((log) => {
                                const worker = workerMap[log.workerId] || { name: copy.unknownWorker, role: '' };
                                const logSettled = isLogSettled(log);

                                return (
                                  <div
                                    key={log.id}
                                    className="group relative flex items-center justify-between p-3 rounded-2xl bg-white/90 dark:bg-slate-800/90 border border-slate-200/70 dark:border-slate-700/70 shadow-xs hover:border-sky-400 hover:shadow-md transition-all duration-200"
                                  >
                                    {/* Worker Info */}
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-sky-500/20 to-indigo-500/20 border border-sky-400/30 flex items-center justify-center text-xs font-black text-sky-600 dark:text-sky-400 flex-shrink-0">
                                        {worker.name?.charAt(0) || 'W'}
                                      </div>
                                      <div className="min-w-0">
                                        <h5 
                                          onClick={() => openWorkerProfile(log.workerId)}
                                          className="font-bold text-xs text-slate-900 dark:text-white truncate cursor-pointer hover:text-sky-500 transition-colors"
                                          title={copy.viewWorkerProfile}
                                        >
                                          {worker.name}
                                        </h5>
                                        <div className="flex items-center gap-1.5 mt-0.5">
                                          {/* Shift badge */}
                                          <span className={`px-1.5 py-0.2 rounded text-[10px] font-bold ${
                                            log.type === 'hourly'
                                              ? 'bg-purple-500/10 text-purple-700 dark:text-purple-300'
                                              : log.type === 'half'
                                              ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                                              : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                          }`}>
                                            {log.type === 'hourly' ? t('hourlyOnlyOption') : log.type === 'half' ? t('halfDays') : t('normalDays')}
                                          </span>

                                          {/* Section badge if any */}
                                          {projectSections.length > 0 && log.sectionId && sectionMap[log.sectionId] && (
                                            <span className="text-[10px] text-slate-400 truncate max-w-[80px]">
                                              • {sectionMap[log.sectionId].name}
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                    </div>

                                    {/* Overtime & Actions */}
                                    <div className="flex items-center gap-2 flex-shrink-0">
                                      {log.overtimeHours > 0 && (
                                        <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400 font-mono">
                                          +{formatHoursDigital(log.overtimeHours)}
                                        </span>
                                      )}

                                      {/* Action buttons (Minimal on hover) */}
                                      {logSettled ? (
                                        <span className="p-1 text-emerald-500 bg-emerald-500/10 rounded-lg text-[10px] font-bold flex items-center gap-0.5" title={copy.settledLockedTitle}>
                                          <Lock className="w-3 h-3" />
                                        </span>
                                      ) : canWriteAttendance ? (
                                        <div className="flex items-center gap-1">
                                          <button
                                            type="button"
                                            onClick={() => setEditingLog(log)}
                                            className="p-1.5 hover:bg-sky-500/10 text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 rounded-lg transition-colors cursor-pointer"
                                            title={t('edit')}
                                          >
                                            <Edit2 className="w-3.5 h-3.5" />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => handleDeleteLog(log.id)}
                                            className="p-1.5 hover:bg-rose-500/10 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg transition-colors cursor-pointer"
                                            title={t('delete')}
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      ) : null}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>

                            {/* Daily Notes & Descriptions */}
                            {dayItem.notesList.length > 0 && (
                              <div className="pt-3 border-t border-slate-100 dark:border-slate-800/60">
                                <div className="p-3.5 bg-sky-500/5 dark:bg-sky-500/5 rounded-2xl border border-sky-500/15 text-xs text-slate-700 dark:text-slate-300 leading-relaxed space-y-2 backdrop-blur-md">
                                  {dayItem.notesList.map((noteItem, nIdx) => (
                                    <div key={nIdx} className="flex items-start justify-between gap-2.5">
                                      <div className="flex items-start gap-2 flex-1">
                                        <FileText className="w-3.5 h-3.5 text-sky-500 mt-0.5 flex-shrink-0" />
                                        <div>
                                          {dayItem.notesList.length > 1 && (
                                            <span className="font-bold text-slate-900 dark:text-white me-1.5">
                                              {noteItem.workerName}:
                                            </span>
                                          )}
                                          <span className="font-medium text-slate-700 dark:text-slate-300">
                                            {noteItem.text}
                                          </span>
                                        </div>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </>
                        ) : (
                          <div className="text-center py-4 text-xs text-slate-400">
                            {t('noLogsThisDay')}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

        </div>
      )}

      {/* ======================================================== */}
      {/* VIEW 2: MONTHLY CALENDAR GRID (LIQUID GLASS CANVAS)       */}
      {/* ======================================================== */}
      {viewMode === 'calendar' && (
        <div className="space-y-4 sm:space-y-5 no-print">
          {/* Calendar Container */}
          <div className="relative overflow-hidden rounded-3xl p-3.5 sm:p-6 backdrop-blur-2xl bg-white/75 dark:bg-slate-900/75 border border-white/60 dark:border-white/10 shadow-xl shadow-slate-200/50 dark:shadow-black/20 transition-all duration-300">
            
            {/* Calendar Month Selector Header */}
            <div className="flex items-center justify-between pb-3.5 sm:pb-5 mb-3 sm:mb-5 border-b border-slate-100 dark:border-slate-800/80 gap-2 sm:gap-4 flex-wrap">
              <div className="flex items-center gap-1.5 sm:gap-2 bg-slate-100/80 dark:bg-slate-800/80 p-1 sm:p-1.5 rounded-2xl border border-slate-200/60 dark:border-slate-700/60 shadow-inner">
                <button
                  onClick={() => handleMonthShift(direction === 'rtl' ? 1 : -1)}
                  className="p-1.5 sm:p-2 hover:bg-white dark:hover:bg-slate-700 rounded-xl transition-all text-slate-700 dark:text-slate-300 cursor-pointer"
                  title={copy.prevMonth}
                >
                  {direction === 'rtl' ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
                </button>
                <div className="relative flex items-center justify-center cursor-pointer min-w-[7.5rem] sm:min-w-[8.5rem]">
                  <div className="pointer-events-none text-xs sm:text-sm font-bold text-slate-800 dark:text-white px-2 sm:px-3 py-1 text-center w-full flex items-center justify-center gap-1.5">
                    <CalendarIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-sky-500" />
                    <span>{formatMonthWithYear(calendarMonth, language, calendarType, numberFormat)}</span>
                  </div>
                  <input
                    type="month"
                    value={calendarMonth}
                    onChange={(e) => setCalendarMonth(e.target.value)}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  />
                </div>
                <button
                  onClick={() => handleMonthShift(direction === 'rtl' ? -1 : 1)}
                  className="p-1.5 sm:p-2 hover:bg-white dark:hover:bg-slate-700 rounded-xl transition-all text-slate-700 dark:text-slate-300 cursor-pointer"
                  title={copy.nextMonth}
                >
                  {direction === 'rtl' ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                </button>
              </div>

              <div className="flex items-center gap-2 sm:gap-3">
                <div className="text-[11px] sm:text-xs font-bold text-slate-500 dark:text-slate-400 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl sm:rounded-2xl bg-slate-100/80 dark:bg-slate-800/80 border border-slate-200/50 dark:border-slate-700/50">
                  <span>{monthTimelineData.monthStats?.totalEntries || 0} {t('totalEntries')}</span>
                </div>
                {canWriteAttendance && (
                  <button
                    type="button"
                    onClick={() => onOpenLoggingModal && onOpenLoggingModal(getTodayDateString())}
                    className="px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl sm:rounded-2xl bg-sky-500 hover:bg-sky-400 text-white font-bold text-xs shadow-md shadow-sky-500/25 flex items-center gap-1.5 sm:gap-2 transition-all cursor-pointer active:scale-95"
                  >
                    <CalendarPlus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    <span className="hidden xs:inline">{t('logDailyAttendance')}</span>
                    <span className="xs:hidden">{copy.quickAddLog}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Weekday Names Header */}
            <div className="grid grid-cols-7 gap-1 sm:gap-2 mb-2 sm:mb-3 text-center text-[10px] sm:text-xs font-black text-slate-400 uppercase tracking-wider">
              {weekDayLabels.map((dayName, idx) => (
                <div key={idx} className="py-1 sm:py-1.5 rounded-lg sm:rounded-xl bg-slate-50/60 dark:bg-slate-800/40">
                  <span className="hidden sm:inline">{dayName}</span>
                  <span className="sm:hidden">{dayName.slice(0, 2)}</span>
                </div>
              ))}
            </div>

            {/* Calendar Day Cells Grid */}
            <div className="grid grid-cols-7 gap-1 sm:gap-2.5">
              {calendarData.map((dayItem, index) => {
                if (!dayItem) {
                  return (
                    <div 
                      key={`blank_${index}`} 
                      className="h-12 xs:h-14 sm:min-h-[110px] bg-slate-50/20 dark:bg-slate-800/10 rounded-xl sm:rounded-2xl border border-dashed border-slate-200/20 dark:border-slate-800/20 opacity-20" 
                    />
                  );
                }

                const hasLogs = dayItem.totalWorkers > 0;
                const isFriday = dayItem.isFriday;
                const isInspected = inspectedDateStr === dayItem.dateStr;
                const isToday = dayItem.dateStr === getTodayDateString();

                return (
                  <div
                    key={dayItem.dateStr}
                    onClick={() => setInspectedDateStr(isInspected ? null : dayItem.dateStr)}
                    className={`h-12 xs:h-14 sm:min-h-[110px] p-1.5 sm:p-2.5 rounded-xl sm:rounded-2xl border flex flex-col justify-between transition-all duration-200 cursor-pointer select-none relative ${
                      isInspected
                        ? 'ring-2 ring-sky-500 bg-sky-50 dark:bg-sky-950/60 border-sky-400 shadow-lg scale-[1.03] z-10'
                        : isToday
                        ? 'border-sky-500/80 bg-sky-500/[0.06] shadow-xs'
                        : hasLogs
                        ? 'bg-white/90 dark:bg-slate-800/80 border-slate-200/70 dark:border-white/10 shadow-xs hover:border-sky-400 dark:hover:border-sky-500 hover:shadow-md'
                        : isFriday
                        ? 'bg-amber-500/[0.04] dark:bg-amber-500/[0.04] border-amber-500/20 text-slate-400 opacity-80'
                        : 'bg-white/40 dark:bg-slate-800/20 border-slate-200/40 dark:border-slate-800/40 hover:border-slate-300 opacity-60 hover:opacity-100'
                    }`}
                  >
                    {/* Top Row: Day Number + Status Dots */}
                    <div className="flex items-center justify-between w-full">
                      <span className={`text-[11px] xs:text-xs sm:text-sm font-black transition-colors ${
                        isInspected
                          ? 'text-sky-600 dark:text-sky-400'
                          : isToday
                          ? 'text-sky-500 font-black'
                          : hasLogs
                          ? 'text-slate-800 dark:text-slate-100'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}>
                        {convertDigits(dayItem.dayNumber, numberFormat)}
                      </span>

                      {/* Mobile Compact Indicators (dots) */}
                      <div className="flex items-center gap-0.5 sm:hidden">
                        {hasLogs && (
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shadow-xs shadow-emerald-500/50" />
                        )}
                        {dayItem.totalOvertime > 0 && (
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                        )}
                      </div>

                      {/* Desktop Glow indicator */}
                      {hasLogs && (
                        <span className="hidden sm:inline-block w-2 h-2 rounded-full bg-emerald-500 shadow-xs shadow-emerald-500/50" />
                      )}
                    </div>

                    {/* Mobile Micro Count Pill (shows worker count cleanly without clipping) */}
                    <div className="sm:hidden flex items-center justify-center mt-auto">
                      {hasLogs ? (
                        <div className="flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-500/10 text-[10px] font-black text-emerald-600 dark:text-emerald-400">
                          <span>{dayItem.totalWorkers}</span>
                          <span className="text-[10px] opacity-75">{copy.unitWorkers}</span>
                        </div>
                      ) : (
                        <span className="text-[10px] text-slate-300 dark:text-slate-600">-</span>
                      )}
                    </div>

                    {/* Desktop Rich Content */}
                    <div className="hidden sm:block mt-1 space-y-1 text-[11px]">
                      {hasLogs ? (
                        <>
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-1 text-slate-700 dark:text-slate-200 font-bold">
                              <Users className="w-3 h-3 text-sky-500" />
                              <span>{dayItem.totalWorkers} {copy.unitWorkers}</span>
                            </div>
                            {dayItem.totalOvertime > 0 && (
                              <div className="flex items-center gap-0.5 text-amber-600 dark:text-amber-400 font-mono text-[10px] font-bold">
                                <span>+{Math.floor(dayItem.totalOvertime)}:{String(Math.round((dayItem.totalOvertime % 1) * 60)).padStart(2, '0')}</span>
                              </div>
                            )}
                          </div>
                          <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-black truncate font-mono bg-emerald-500/[0.06] px-1.5 py-0.5 rounded-md">
                            {formatCurrency(dayItem.totalPay, currency, language)}
                          </div>
                        </>
                      ) : (
                        <div className="text-[10px] text-slate-300 dark:text-slate-600 text-center py-2">
                          -
                        </div>
                      )}
                    </div>

                  </div>
                );
              })}
            </div>

          </div>

          {/* Interactive Day Inspector Capsule (باز شدن مشخصات روز انتخابی) */}
          {inspectedDateStr && (
            <div className="relative overflow-hidden rounded-3xl p-4 sm:p-6 backdrop-blur-2xl bg-white/90 dark:bg-slate-900/90 border border-sky-400/40 dark:border-sky-500/40 shadow-xl shadow-sky-500/10 space-y-3.5 sm:space-y-4 animate-in fade-in slide-in-from-top-3 duration-250">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 gap-2 flex-wrap">
                <div className="flex items-center gap-2.5 sm:gap-3">
                  <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-2xl bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center font-bold shrink-0">
                    <CalendarCheck className="w-4 h-4 sm:w-5 sm:h-5" />
                  </div>
                  <div>
                    <h3 className="text-xs sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <span>{formatFullDateWithWeekday(inspectedDateStr, language, numberFormat, calendarType)}</span>
                      <span className="font-mono text-[10px] sm:text-xs text-slate-400">({formatDateDisplay(inspectedDateStr, language, numberFormat, calendarType)})</span>
                    </h3>
                    <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                      {inspectedDateLogs.length} {t('workers')} • {formatCurrency(inspectedTotalPay, currency, language)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {canWriteAttendance && (
                    <button
                      onClick={() => onOpenLoggingModal && onOpenLoggingModal(inspectedDateStr)}
                      className="px-3 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-white font-bold text-xs shadow-md shadow-sky-500/20 flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                    >
                      <PlusCircle className="w-3.5 h-3.5" />
                      <span>{copy.quickAddLogThisDate}</span>
                    </button>
                  )}
                  <button
                    onClick={() => setInspectedDateStr(null)}
                    className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Day logs list */}
              {inspectedDateLogs.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400">
                  {t('noLogsThisDay')}
                </div>
              ) : (
                <div className="flex flex-wrap gap-2 sm:gap-2.5">
                  {inspectedDateLogs.map((log) => {
                    const worker = workerMap[log.workerId] || { name: 'Unknown', role: '' };
                    return (
                      <div
                        key={log.id}
                        className="flex items-center gap-2 sm:gap-2.5 px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-2xl text-xs font-medium bg-white/95 dark:bg-slate-800/95 border border-slate-200/80 dark:border-slate-700/80 shadow-xs"
                      >
                        <span 
                          onClick={() => openWorkerProfile(log.workerId)}
                          className="font-bold text-slate-900 dark:text-white cursor-pointer hover:text-sky-500 transition-colors"
                        >
                          {worker.name}
                        </span>
                        <span className={`px-2 py-0.5 rounded-lg text-[10px] font-bold ${
                          log.type === 'hourly'
                            ? 'bg-purple-500/10 text-purple-700 dark:text-purple-300'
                            : log.type === 'half'
                            ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                            : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        }`}>
                          {log.type === 'hourly' ? t('hourlyOnlyOption') : log.type === 'half' ? t('halfDays') : t('normalDays')}
                        </span>
                        {log.overtimeHours > 0 && (
                          <span className="text-[10px] text-amber-600 font-mono font-bold">
                            +{Math.floor(log.overtimeHours)}:{String(Math.round((log.overtimeHours % 1) * 60)).padStart(2, '0')}
                          </span>
                        )}
                        <span className="font-mono font-bold text-slate-700 dark:text-slate-200 text-[11px]">
                          {formatAmount(log.totalDayPay, currency)}
                        </span>
                        {canWriteAttendance && (
                          <button
                            onClick={() => setEditingLog(log)}
                            className="p-1 text-slate-400 hover:text-sky-600 transition-colors cursor-pointer"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

        </div>
      )}

      {/* ======================================================== */}
      {/* VIEW 3: REPORTS & SETTLEMENT (ADAPTIVE INTELLIGENCE HUB) */}
      {/* ======================================================== */}
      {viewMode === 'logs' && (
        <div className="space-y-5">
          
          {/* Top Command Bar: Unified Search + Time Presets + Collapsible Filter Toggle */}
          <div className="relative z-30 flex flex-col md:flex-row md:items-center justify-between gap-3 no-print">
            
            {/* Left/Start side: Smart Interactive Search Picker + Clear Filter */}
            <div className="relative flex-1 max-w-md">
              <div className="relative">
                <Search className="w-4 h-4 text-sky-500 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={reportSearch}
                  onFocus={() => {
                    setIsSearchPickerOpen(true);
                    setSearchSelectedIndex(0);
                  }}
                  onChange={(e) => {
                    setReportSearch(e.target.value);
                    setIsSearchPickerOpen(true);
                    setSearchSelectedIndex(0);
                  }}
                  onKeyDown={(e) => {
                    if (!isSearchPickerOpen) {
                      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                        setIsSearchPickerOpen(true);
                        e.preventDefault();
                      }
                      return;
                    }
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setSearchSelectedIndex((prev) => 
                        searchPickerItems.length > 0 ? (prev + 1) % searchPickerItems.length : 0
                      );
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setSearchSelectedIndex((prev) => 
                        searchPickerItems.length > 0 ? (prev - 1 + searchPickerItems.length) % searchPickerItems.length : 0
                      );
                    } else if (e.key === 'Enter') {
                      e.preventDefault();
                      if (searchPickerItems.length > 0 && searchPickerItems[searchSelectedIndex]) {
                        const target = searchPickerItems[searchSelectedIndex];
                        if (target.type === 'group') {
                          setSelectedGroupId(target.id);
                          setSelectedWorkerId('all');
                          setReportSearch(target.name);
                        } else {
                          setSelectedWorkerId(target.id);
                          setSelectedGroupId('all');
                          setReportSearch(target.name);
                        }
                        setIsSearchPickerOpen(false);
                      }
                    } else if (e.key === 'Escape') {
                      setIsSearchPickerOpen(false);
                    }
                  }}
                  placeholder={
                    selectedWorkerId !== 'all' && workerMap[selectedWorkerId]
                      ? `👤 ${workerMap[selectedWorkerId].name}`
                      : selectedGroupId !== 'all' && groupMap[selectedGroupId]
                      ? `👥 ${groupMap[selectedGroupId].name}`
                      : copy.searchWorkerOrGroup
                  }
                  className="w-full pr-10 pl-9 py-2.5 text-xs bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl border border-slate-200/90 dark:border-slate-700/80 rounded-2xl text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500 shadow-sm font-medium transition-all"
                />
                {/* Shortcut visual badge when empty */}
                {!reportSearch && selectedWorkerId === 'all' && selectedGroupId === 'all' && (
                  <div className="hidden sm:flex items-center absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
                    <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 rounded border border-slate-200 dark:border-slate-700 shadow-2xs">
                      /
                    </kbd>
                  </div>
                )}
                {(reportSearch || selectedWorkerId !== 'all' || selectedGroupId !== 'all') && (
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    title={copy.clearFiltersTooltip}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-red-500 dark:hover:text-red-400 transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Instant Search Suggestions & Touch Picker Dropdown */}
              {isSearchPickerOpen && (
                <>
                  <div 
                    className="fixed inset-0 z-20" 
                    onClick={() => setIsSearchPickerOpen(false)} 
                  />
                  <div className="absolute top-full mt-2 inset-x-0 z-30 max-h-72 overflow-y-auto rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border border-slate-200/90 dark:border-slate-700/90 shadow-2xl p-2 space-y-1 animate-in fade-in zoom-in-95 duration-150">
                    
                    {/* When searching (user typed something): Render flat streamlined matching items without distracting headers */}
                    {reportSearch.trim() ? (
                      searchPickerItems.length === 0 ? (
                        <div className="py-4 text-center text-slate-400 text-xs">
                          {copy.noResultsFound}
                        </div>
                      ) : (
                        searchPickerItems.map((item, idx) => {
                          const isSelected = idx === searchSelectedIndex;
                          return (
                            <button
                              key={`${item.type}_${item.id}`}
                              type="button"
                              onClick={() => {
                                if (item.type === 'group') {
                                  setSelectedGroupId(item.id);
                                  setSelectedWorkerId('all');
                                } else {
                                  setSelectedWorkerId(item.id);
                                  setSelectedGroupId('all');
                                }
                                setReportSearch(item.name);
                                setIsSearchPickerOpen(false);
                              }}
                              onMouseEnter={() => setSearchSelectedIndex(idx)}
                              className={`w-full text-right px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between transition-colors cursor-pointer ${
                                isSelected
                                  ? (item.type === 'group' ? 'bg-indigo-500 text-white' : 'bg-sky-500 text-white')
                                  : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200'
                              }`}
                            >
                              <span className="flex items-center gap-2">
                                {item.type === 'group' ? (
                                  <Users className={`w-3.5 h-3.5 ${isSelected ? 'text-white' : 'text-indigo-500'}`} />
                                ) : (
                                  <User className={`w-3.5 h-3.5 ${isSelected ? 'text-white' : 'text-sky-500'}`} />
                                )}
                                <span>{item.name}</span>
                                {item.role && (
                                  <span className={`text-[10px] font-normal ${isSelected ? 'text-white/80' : 'text-slate-400'}`}>
                                    ({item.role})
                                  </span>
                                )}
                              </span>

                              <div className="flex items-center gap-1.5 text-[10px]">
                                {item.type === 'group' ? (
                                  <span className={`px-1.5 py-0.5 rounded-md ${isSelected ? 'bg-white/20 text-white' : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400'}`}>
                                    {item.count} {copy.unitWorkers}
                                  </span>
                                ) : item.groupName ? (
                                  <span className={`px-1.5 py-0.5 rounded-md ${isSelected ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'}`}>
                                    {item.groupName}
                                  </span>
                                ) : null}
                              </div>
                            </button>
                          );
                        })
                      )
                    ) : (
                      /* When input is empty: Clean categorized browser (Groups first, then Workers) */
                      <>
                        {/* Groups category */}
                        {groupOptions.length > 0 && (
                          <div className="space-y-1">
                            <div className="px-3 pt-1.5 pb-1 text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                              <Users className="w-3 h-3 text-indigo-400" />
                              <span>{copy.workGroups}</span>
                            </div>
                            {groupOptions.map((g, gIdx) => {
                              const isSelected = gIdx === searchSelectedIndex;
                              return (
                                <button
                                  key={g.id}
                                  type="button"
                                  onClick={() => {
                                    setSelectedGroupId(String(g.id));
                                    setSelectedWorkerId('all');
                                    setReportSearch(g.name);
                                    setIsSearchPickerOpen(false);
                                  }}
                                  onMouseEnter={() => setSearchSelectedIndex(gIdx)}
                                  className={`w-full text-right px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between transition-colors cursor-pointer ${
                                    isSelected
                                      ? 'bg-indigo-500 text-white'
                                      : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                                  }`}
                                >
                                  <span className="flex items-center gap-2">
                                    <Users className={`w-3.5 h-3.5 ${isSelected ? 'text-white' : 'text-indigo-400'}`} />
                                    <span>{g.name}</span>
                                  </span>
                                  <span className="text-[10px] opacity-75">
                                    {workers.filter(w => String(w.groupId) === String(g.id)).length} {copy.unitWorkers}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {/* Workers category */}
                        {workers.length > 0 && (
                          <div className="space-y-1 pt-1 border-t border-slate-100 dark:border-slate-800/80">
                            <div className="px-3 pt-1.5 pb-1 text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                              <User className="w-3 h-3 text-sky-400" />
                              <span>{copy.workshopWorkers}</span>
                            </div>
                            {workers.map((w, wIdx) => {
                              const itemIndex = groupOptions.length + wIdx;
                              const isSelected = itemIndex === searchSelectedIndex;
                              return (
                                <button
                                  key={w.id}
                                  type="button"
                                  onClick={() => {
                                    setSelectedWorkerId(String(w.id));
                                    setSelectedGroupId('all');
                                    setReportSearch(w.name);
                                    setIsSearchPickerOpen(false);
                                  }}
                                  onMouseEnter={() => setSearchSelectedIndex(itemIndex)}
                                  className={`w-full text-right px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between transition-colors cursor-pointer ${
                                    isSelected
                                      ? 'bg-sky-500 text-white'
                                      : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                                  }`}
                                >
                                  <span className="flex items-center gap-2">
                                    <User className={`w-3.5 h-3.5 ${isSelected ? 'text-white' : 'text-sky-400'}`} />
                                    <span>{w.name}</span>
                                    {w.role && <span className={`text-[10px] font-normal ${isSelected ? 'text-white/80' : 'text-slate-400'}`}>({w.role})</span>}
                                  </span>
                                  {w.groupId && groupMap[w.groupId] && (
                                    <span className={`text-[10px] px-1.5 py-0.5 rounded-md ${isSelected ? 'bg-white/20 text-white' : 'bg-slate-200/60 dark:bg-slate-800 text-slate-500'}`}>
                                      {groupMap[w.groupId].name}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </>
                    )}

                  </div>
                </>
              )}
            </div>

            {/* Right/End side: Time Presets Bar & Filter Drawer Toggle Button */}
            <div className="flex items-center gap-2 flex-wrap">
              {/* Presets */}
              <div className="inline-flex items-center gap-1 bg-white/80 dark:bg-slate-900/80 p-1 rounded-2xl border border-slate-200/80 dark:border-slate-700/70 shadow-xs">
                {[
                  { id: 'thisMonth', label: copy.thisMonth },
                  { id: 'lastMonth', label: copy.lastMonth },
                  { id: 'last30Days', label: copy.last30Days },
                  { id: 'allTime', label: copy.allTime }
                ].map((preset) => {
                  const isActive = activeDatePreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyDatePreset(preset.id)}
                      className={`px-2.5 sm:px-3 py-1.5 text-xs font-bold rounded-xl transition-all duration-200 cursor-pointer ${
                        isActive
                          ? 'bg-sky-500 text-white shadow-xs shadow-sky-500/20'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              {/* Filter Collapsible Toggle Button */}
              <button
                type="button"
                onClick={() => setIsFilterDrawerOpen(prev => !prev)}
                className={`p-2.5 rounded-2xl border transition-all duration-200 flex items-center gap-1.5 text-xs font-bold cursor-pointer ${
                  isFilterDrawerOpen || selectedSettlementStatus !== 'all' || selectedType !== 'all' || selectedSectionId !== 'all'
                    ? 'bg-sky-500 text-white border-sky-400 shadow-md shadow-sky-500/25'
                    : 'bg-white/80 dark:bg-slate-900/80 text-slate-700 dark:text-slate-300 border-slate-200/80 dark:border-slate-700/70 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
                title={copy.advancedFiltersTitle}
              >
                <Filter className="w-4 h-4" />
                <span className="hidden sm:inline">{copy.filters}</span>
                {(selectedSettlementStatus !== 'all' || selectedType !== 'all' || selectedSectionId !== 'all') && (
                  <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                )}
                {isFilterDrawerOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>

              {/* Reset / Clear All Filters Button */}
              {(selectedWorkerId !== 'all' || selectedGroupId !== 'all' || selectedSettlementStatus !== 'all' || selectedType !== 'all' || selectedSectionId !== 'all' || reportSearch) && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="px-3 py-2 rounded-2xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/20 text-xs font-bold transition-all flex items-center gap-1 cursor-pointer"
                  title={copy.resetFiltersTooltip}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{copy.resetFilters}</span>
                </button>
              )}
            </div>

          </div>

          {/* Collapsible Filter Drawer (کشوی فیلترهای پیشرفته) */}
          {isFilterDrawerOpen && (
            <div className="relative overflow-hidden rounded-3xl p-4 sm:p-6 backdrop-blur-2xl bg-white/85 dark:bg-slate-900/85 border border-sky-400/30 dark:border-sky-500/30 shadow-xl shadow-slate-200/40 dark:shadow-black/20 space-y-4 no-print animate-in fade-in slide-in-from-top-3 duration-250">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                <span className="text-xs font-bold text-slate-800 dark:text-white flex items-center gap-2">
                  <Filter className="w-4 h-4 text-sky-500" />
                  <span>{copy.advancedFiltersHeader}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setIsFilterDrawerOpen(false)}
                  className="text-xs font-bold text-sky-500 hover:text-sky-600 cursor-pointer"
                >
                  {copy.closeDrawer}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                {/* Settlement Status */}
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    {t('settlementWorkStatus')}
                  </label>
                  <select
                    value={selectedSettlementStatus}
                    onChange={(e) => setSelectedSettlementStatus(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white font-medium"
                  >
                    <option value="all">{t('allWorkStatus')}</option>
                    <option value="current">{t('currentUnsettledWork')}</option>
                    <option value="settled">{t('pastSettledWork')}</option>
                  </select>
                </div>

                {/* Shift Type */}
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    {t('filterByType')}
                  </label>
                  <select
                    value={selectedType}
                    onChange={(e) => setSelectedType(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white font-medium"
                  >
                    <option value="all">{t('allTypes')}</option>
                    <option value="full">{t('normalDays')}</option>
                    <option value="half">{t('halfDays')}</option>
                    <option value="hourly">{t('hourlyOnlyOption')}</option>
                  </select>
                </div>

                {/* Project Section */}
                {projectSections.length > 0 && (
                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      {copy.sectionColumn}
                    </label>
                    <select
                      value={selectedSectionId}
                      onChange={(e) => setSelectedSectionId(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white font-medium"
                    >
                      <option value="all">{copy.allSections}</option>
                      <option value="unassigned">{copy.generalSection}</option>
                      {projectSections.map((sec) => (
                        <option key={sec.id} value={sec.id}>{sec.name}</option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Custom Date Range: From & To */}
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    {t('fromDate')}
                  </label>
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => {
                      setDateFrom(e.target.value);
                      setActiveDatePreset('custom');
                    }}
                    className="w-full px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white font-medium"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    {t('toDate')}
                  </label>
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => {
                      setDateTo(e.target.value);
                      setActiveDatePreset('custom');
                    }}
                    className="w-full px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white font-medium"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Dynamic Adaptive Intelligence Hub (کارت بزرگ و تطبیق‌پذیر کارکرد و هزینه) */}
          <div className="relative overflow-hidden rounded-3xl p-4 sm:p-6 lg:p-7 backdrop-blur-2xl bg-gradient-to-br from-slate-900/95 via-slate-900 to-indigo-950 text-white border border-white/10 shadow-2xl space-y-4 sm:space-y-6">
            <div className="absolute top-0 right-1/4 w-80 h-80 bg-sky-500/15 rounded-full blur-3xl pointer-events-none" />
            <div className="absolute -bottom-10 right-0 w-80 h-80 bg-indigo-500/15 rounded-full blur-3xl pointer-events-none" />

            <div className="relative z-10 space-y-3 sm:space-y-5">
              {/* Top Row: Title Badge + Large Amount */}
              <div className="space-y-1.5 sm:space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs font-bold text-sky-400 min-w-0">
                    <Sparkles className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-sky-400 animate-pulse shrink-0" />
                    <span className="truncate">
                      {selectedWorkerId !== 'all' && workerMap[selectedWorkerId]
                        ? `👤 ${copy.workerStatement} ${workerMap[selectedWorkerId].name}`
                        : selectedGroupId !== 'all' && groupMap[selectedGroupId]
                        ? `👥 ${copy.groupAggregate} ${groupMap[selectedGroupId].name}`
                        : copy.projectIntelligence}
                    </span>
                  </div>
                  <span className="text-[10px] sm:text-xs px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-full bg-sky-500/20 text-sky-300 font-bold border border-sky-500/30 whitespace-nowrap shrink-0">
                    {filteredLogs.length} {language === 'fa' ? 'ثبت' : language === 'ku' ? 'تۆمار' : 'logs'}
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2.5 sm:gap-4 pt-0.5 sm:pt-1">
                  <div>
                    <span className="text-[11px] sm:text-xs text-slate-400 font-medium block">
                      {copy.grossLaborCostLabel}
                    </span>
                    <div className="flex items-baseline gap-2 flex-wrap mt-0.5">
                      <span dir="ltr" className="text-2xl sm:text-4xl font-black text-white tracking-tight font-mono">
                        {formatAmount(aggregatedStats.totalPay, currency)}
                      </span>
                      <span className="text-xs sm:text-base font-bold text-sky-400">
                        {getCurrencySymbol(currency, language)}
                      </span>
                    </div>
                  </div>

                  {/* Direct Action Buttons */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setShowDetailsInHero(prev => !prev)}
                      className={`flex-1 sm:flex-none px-3 sm:px-4 py-2 sm:py-2.5 rounded-2xl font-bold text-[11px] sm:text-xs shadow-lg transition-all flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer active:scale-95 whitespace-nowrap ${
                        showDetailsInHero
                          ? 'bg-white text-slate-900 shadow-white/20'
                          : 'bg-sky-500 hover:bg-sky-400 text-white shadow-sky-500/30'
                      }`}
                    >
                      <TableProperties className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                      <span>{showDetailsInHero ? copy.hideDetailedLogs : copy.showDetailedLogs}</span>
                      {showDetailsInHero ? <ChevronUp className="w-3.5 h-3.5 shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 shrink-0" />}
                    </button>

                    {/* Mobile-only Hero Details Collapse Toggle */}
                    <button
                      type="button"
                      onClick={() => setIsHeroExpandedMobile(prev => !prev)}
                      className="sm:hidden px-3 py-2 rounded-2xl bg-white/10 hover:bg-white/20 text-slate-100 font-bold text-[11px] border border-white/15 transition-all flex items-center justify-center gap-1 cursor-pointer active:scale-95 whitespace-nowrap"
                    >
                      <span>{isHeroExpandedMobile
                        ? (language === 'fa' ? 'بستن آمار' : language === 'ku' ? 'داخستن' : 'Less')
                        : (language === 'fa' ? 'جزئیات آمار' : language === 'ku' ? 'وردەکاری' : 'Details')}
                      </span>
                      {isHeroExpandedMobile ? <ChevronUp className="w-3.5 h-3.5 shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 shrink-0" />}
                    </button>

                    {selectedWorkerId !== 'all' && (
                      <button
                        type="button"
                        onClick={() => openWorkerProfile(selectedWorkerId)}
                        className="px-3 sm:px-4 py-2 sm:py-2.5 rounded-2xl bg-white/10 hover:bg-white/20 text-white font-bold text-[11px] sm:text-xs backdrop-blur-md border border-white/10 transition-all flex items-center gap-1.5 sm:gap-2 cursor-pointer whitespace-nowrap"
                      >
                        <User className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-sky-400 shrink-0" />
                        <span>{copy.viewFullProfile}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Compact Mobile-only Summary Strip (shown when hero is collapsed) */}
                {!isHeroExpandedMobile && (
                  <div className="sm:hidden grid grid-cols-3 gap-1.5 pt-2">
                    <div className="px-2.5 py-1.5 rounded-xl bg-white/5 border border-white/10 text-center">
                      <span className="text-[10px] text-slate-400 block truncate">{t('aggregatedDays')}</span>
                      <span className="text-sm font-black text-white font-mono">{aggregatedStats.days}</span>
                    </div>
                    <div className="px-2.5 py-1.5 rounded-xl bg-white/5 border border-white/10 text-center">
                      <span className="text-[10px] text-slate-400 block truncate">{language === 'fa' ? 'اضافه‌کاری' : language === 'ku' ? 'زیادەکار' : 'OT'}</span>
                      <span className="text-sm font-black text-amber-400 font-mono" dir="ltr">{formatHoursDigital(aggregatedStats.otHours)}</span>
                    </div>
                    <div className="px-2.5 py-1.5 rounded-xl bg-white/5 border border-white/10 text-center">
                      <span className="text-[10px] text-slate-400 block truncate">{language === 'fa' ? 'تسویه‌شده' : language === 'ku' ? 'پاکتاو' : 'Settled'}</span>
                      <span className="text-sm font-black text-emerald-400 font-mono">{aggregatedStats.settledPercent}%</span>
                    </div>
                  </div>
                )}
              </div>

              {/* Middle Row: Settled/Unsettled Liquidity (Right/Col 7) + Shift Distribution (Left/Col 5) */}
              <div className={`${isHeroExpandedMobile ? 'grid' : 'hidden sm:grid'} grid-cols-1 lg:grid-cols-12 gap-3.5 sm:gap-5 items-stretch`}>
                {/* Right: Settled vs Unsettled Box Container */}
                <div className="lg:col-span-7 p-4 sm:p-5 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-xl flex flex-col justify-between space-y-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-300 flex items-center gap-2">
                      <Coins className="w-4 h-4 text-sky-400" />
                      <span>{copy.settlementStatusTitle}</span>
                    </span>
                    <span className="text-[11px] font-bold text-slate-400">
                      {aggregatedStats.settledPercent}% {copy.settledPercentLabel}
                    </span>
                  </div>

                  {/* Settled vs Unsettled Quick Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* Settled Card */}
                    <div 
                      onClick={() => setSelectedSettlementStatus(prev => prev === 'settled' ? 'all' : 'settled')}
                      className={`p-3.5 rounded-2xl border backdrop-blur-md transition-all cursor-pointer group select-none ${
                        selectedSettlementStatus === 'settled'
                          ? 'bg-emerald-500/25 border-emerald-400/80 shadow-md shadow-emerald-500/20'
                          : 'bg-white/5 hover:bg-emerald-500/10 border-white/10 hover:border-emerald-500/30'
                      }`}
                      title={copy.filterSettledTooltip}
                    >
                      <div className="flex items-center justify-between pb-1.5">
                        <span className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4" />
                          <span>{copy.settledAndPaid}</span>
                        </span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 font-bold">
                          {aggregatedStats.settledPercent}%
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-lg font-black text-white font-mono">
                          {formatAmount(aggregatedStats.settledPay, currency)}
                        </span>
                        <span className="text-[10px] text-slate-400 font-medium">
                          {aggregatedStats.settledEntries} {copy.unitRecords}
                        </span>
                      </div>
                    </div>

                    {/* Unsettled Card */}
                    <div 
                      onClick={() => setSelectedSettlementStatus(prev => prev === 'current' ? 'all' : 'current')}
                      className={`p-3.5 rounded-2xl border backdrop-blur-md transition-all cursor-pointer group select-none ${
                        selectedSettlementStatus === 'current'
                          ? 'bg-amber-500/25 border-amber-400/80 shadow-md shadow-amber-500/20'
                          : 'bg-white/5 hover:bg-amber-500/10 border-white/10 hover:border-amber-500/30'
                      }`}
                      title={copy.filterUnsettledTooltip}
                    >
                      <div className="flex items-center justify-between pb-1.5">
                        <span className="text-xs font-bold text-amber-400 flex items-center gap-1.5">
                          <AlertCircle className="w-4 h-4" />
                          <span>{copy.unsettledDue}</span>
                        </span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-md bg-amber-500/20 text-amber-300 font-bold">
                          {aggregatedStats.unsettledPercent}%
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-lg font-black text-amber-300 font-mono">
                          {formatAmount(aggregatedStats.unsettledPay, currency)}
                        </span>
                        <span className="text-[10px] text-slate-400 font-medium">
                          {aggregatedStats.unsettledEntries} {copy.unitRecords}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Visual Settlement Progress Bar */}
                  <div className="space-y-1 pt-1">
                    <div className="w-full h-2 bg-white/10 rounded-full overflow-hidden flex">
                      <div 
                        className="h-full bg-emerald-400 transition-all duration-500"
                        style={{ width: `${aggregatedStats.settledPercent}%` }}
                        title={`${copy.settledPercentLabel}: ${aggregatedStats.settledPercent}%`}
                      />
                      <div 
                        className="h-full bg-amber-400/80 transition-all duration-500"
                        style={{ width: `${aggregatedStats.unsettledPercent}%` }}
                        title={`${copy.unsettledDue}: ${aggregatedStats.unsettledPercent}%`}
                      />
                    </div>
                  </div>
                </div>

                {/* Left: Shift Distribution Widget */}
                <div className="lg:col-span-5 p-4 sm:p-5 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-xl flex flex-col justify-between space-y-3.5">
                  <h4 className="text-xs font-bold text-slate-300 flex items-center justify-between">
                    <span>{copy.shiftDistributionRatio}</span>
                    <Award className="w-4 h-4 text-amber-400" />
                  </h4>

                {/* Workload Breakdown */}
                <div className="space-y-2.5 text-xs">
                  {/* Full Days */}
                  <div>
                    <div className="flex justify-between text-[11px] pb-1">
                      <span className="text-emerald-400 font-bold">{t('normalDays')}</span>
                      <span className="font-mono text-slate-300">
                        {summaryGroupedData.reduce((acc, r) => acc + r.fullDaysCount, 0)} {copy.unitDays}
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
                      <div 
                        className="h-full bg-emerald-400 rounded-full"
                        style={{ width: `${Math.min(100, Math.round((summaryGroupedData.reduce((acc, r) => acc + r.fullDaysCount, 0) / Math.max(1, filteredLogs.length)) * 100))}%` }}
                      />
                    </div>
                  </div>

                  {/* Half Days */}
                  <div>
                    <div className="flex justify-between text-[11px] pb-1">
                      <span className="text-amber-400 font-bold">{t('halfDays')}</span>
                      <span className="font-mono text-slate-300">
                        {summaryGroupedData.reduce((acc, r) => acc + r.halfDaysCount, 0)} {copy.unitDays}
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
                      <div 
                        className="h-full bg-amber-400 rounded-full"
                        style={{ width: `${Math.min(100, Math.round((summaryGroupedData.reduce((acc, r) => acc + r.halfDaysCount, 0) / Math.max(1, filteredLogs.length)) * 100))}%` }}
                      />
                    </div>
                  </div>

                  {/* Hourly Days */}
                  <div>
                    <div className="flex justify-between text-[11px] pb-1">
                      <span className="text-purple-400 font-bold">{t('hourlyOnlyOption')}</span>
                      <span className="font-mono text-slate-300">
                        {summaryGroupedData.reduce((acc, r) => acc + r.hourlyDaysCount, 0)} {copy.unitShifts}
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
                      <div 
                        className="h-full bg-purple-400 rounded-full"
                        style={{ width: `${Math.min(100, Math.round((summaryGroupedData.reduce((acc, r) => acc + r.hourlyDaysCount, 0) / Math.max(1, filteredLogs.length)) * 100))}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>

              {/* Bottom Row: 3 Work & Base Pay Metrics */}
              <div className={`${isHeroExpandedMobile ? 'grid' : 'hidden sm:grid'} grid-cols-3 gap-2 sm:gap-3 pt-1 border-t border-white/10`}>
                <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-md">
                  <span className="text-[11px] text-slate-400 block font-bold">{t('aggregatedDays')}</span>
                  <span className="text-base sm:text-xl font-black text-white">{aggregatedStats.days}</span>
                </div>
                <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-md">
                  <span className="text-[11px] text-slate-400 block font-bold">{t('aggregatedOvertime')}</span>
                  <span className="text-base sm:text-xl font-black text-amber-400 font-mono">
                    {formatHoursDigital(aggregatedStats.otHours)}
                  </span>
                </div>
                <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-md">
                  <span className="text-[11px] text-slate-400 block font-bold">{t('basePay')}</span>
                  <span className="text-xs sm:text-base font-black text-slate-200 font-mono truncate block">
                    {formatAmount(aggregatedStats.basePay, currency)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* SECTION: In-Line Detailed Audit Ledger (باز و بسته شدن با دکمه روی کارت) */}
          {showDetailsInHero ? (
            <div className="space-y-3 animate-in fade-in slide-in-from-top-3 duration-250">
              <div className="flex items-center justify-between px-1">
                <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-2">
                  <TableProperties className="w-4 h-4 text-sky-500" />
                  <span>
                    {selectedWorkerId !== 'all' && workerMap[selectedWorkerId]
                      ? `${copy.logsForWorker} ${workerMap[selectedWorkerId].name}`
                      : selectedGroupId !== 'all' && groupMap[selectedGroupId]
                      ? `${copy.logsForGroup} ${groupMap[selectedGroupId].name}`
                      : copy.detailedAuditLedger}
                  </span>
                </h4>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowDetailsInHero(false)}
                    className="text-xs font-bold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {copy.hideDetailedLogs}
                  </button>
                  {(selectedWorkerId !== 'all' || selectedGroupId !== 'all') && (
                    <button
                      type="button"
                      onClick={clearAllFilters}
                      className="text-xs font-bold text-sky-500 hover:text-sky-600 cursor-pointer"
                    >
                      {copy.showAllWorkers}
                    </button>
                  )}
                </div>
              </div>

              {filteredLogs.length === 0 ? (
                <div className="p-12 text-center text-slate-400 rounded-3xl bg-white/70 dark:bg-slate-900/70 border border-white/60 dark:border-white/10 text-xs">
                  {t('noDataForMonth')}
                </div>
              ) : (
                <>
                  {/* Mobile Grouped Card List (Zero Horizontal Scroll) */}
                  <div className="md:hidden space-y-3">
                    {(() => {
                      const groupedByDate = [];
                      const dateBucket = new Map();
                      filteredLogs.forEach((log) => {
                        const dKey = log.date || 'unknown';
                        if (!dateBucket.has(dKey)) {
                          const entry = { date: dKey, logs: [], totalPay: 0 };
                          dateBucket.set(dKey, entry);
                          groupedByDate.push(entry);
                        }
                        const bucket = dateBucket.get(dKey);
                        bucket.logs.push(log);
                        bucket.totalPay += Number(log.totalDayPay) || 0;
                      });

                      const shortShiftLabel = (type) => {
                        if (type === 'hourly') return language === 'fa' ? 'ساعتی' : language === 'ku' ? 'کاتژمێری' : 'Hourly';
                        if (type === 'half') return language === 'fa' ? 'نیم‌روز' : language === 'ku' ? 'نیوڕۆژ' : 'Half';
                        return language === 'fa' ? 'کامل' : language === 'ku' ? 'تەواو' : 'Full';
                      };

                      const formatShortDayLabel = (isoDate) => {
                        if (!isoDate) return '—';
                        const full = formatDateDisplay(isoDate, language, numberFormat, calendarType);
                        // Extract compact MM/DD portion when YYYY/MM/DD is returned
                        const parts = String(full).split('/');
                        return parts.length === 3 ? `${parts[1]}/${parts[2]}` : full;
                      };

                      return groupedByDate.map((group) => (
                        <div
                          key={group.date}
                          className="rounded-3xl border border-white/60 dark:border-white/10 backdrop-blur-2xl bg-white/80 dark:bg-slate-900/80 shadow-md shadow-slate-200/40 dark:shadow-black/20 overflow-hidden"
                        >
                          {/* Compact Date Group Header */}
                          <div className="px-3.5 py-2 bg-slate-100/80 dark:bg-slate-800/70 border-b border-slate-200/70 dark:border-slate-700/60 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span dir="ltr" className="px-2 py-0.5 rounded-lg bg-sky-500/15 text-sky-700 dark:text-sky-300 font-mono font-black text-[11px] whitespace-nowrap shrink-0">
                                {formatShortDayLabel(group.date)}
                              </span>
                              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                {group.logs.length} {language === 'fa' ? 'نفر' : language === 'ku' ? 'کەس' : 'entries'}
                              </span>
                            </div>
                            <span dir="ltr" className="text-xs font-black font-mono text-slate-800 dark:text-slate-100 whitespace-nowrap">
                              {formatAmount(group.totalPay, currency)}
                            </span>
                          </div>

                          {/* Worker Log Rows */}
                          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                            {group.logs.map((log) => {
                              const worker = workerMap[log.workerId] || { name: 'Unknown', role: '' };
                              const logSettled = isLogSettled(log);
                              const secName = log.sectionId && sectionMap[log.sectionId] ? sectionMap[log.sectionId].name : null;
                              const grpName = worker.groupId && groupMap[worker.groupId] ? groupMap[worker.groupId].name : null;
                              const badgeCls =
                                log.type === 'hourly'
                                  ? 'bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/20'
                                  : log.type === 'half'
                                  ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20'
                                  : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20';

                              return (
                                <div key={log.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2.5">
                                  {/* Start: Worker Info & Compact Meta */}
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      <button
                                        type="button"
                                        onClick={() => openWorkerProfile(log.workerId)}
                                        className="font-bold text-xs text-slate-900 dark:text-white truncate hover:text-sky-600 dark:hover:text-sky-400 cursor-pointer"
                                      >
                                        {worker.name}
                                      </button>
                                      <span className={`px-1.5 py-0.5 rounded-lg text-[10px] font-bold border whitespace-nowrap shrink-0 ${badgeCls}`}>
                                        {shortShiftLabel(log.type)}
                                      </span>
                                      {logSettled && (
                                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                                      )}
                                    </div>
                                    <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-slate-400 flex-wrap">
                                      <span className="truncate">{localizeWorkerRole(worker.role)}</span>
                                      {grpName && (
                                        <span className="px-1.5 py-0.2 rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 font-semibold whitespace-nowrap">
                                          {grpName}
                                        </span>
                                      )}
                                      {secName && (
                                        <span className="px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-semibold whitespace-nowrap">
                                          {secName}
                                        </span>
                                      )}
                                      {log.overtimeHours > 0 && (
                                        <span dir="ltr" className="font-mono font-bold text-amber-600 dark:text-amber-400 whitespace-nowrap">
                                          +{formatHoursDigital(log.overtimeHours)}
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  {/* End: Amount + Actions */}
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <span dir="ltr" className="font-black font-mono text-xs text-slate-900 dark:text-white whitespace-nowrap">
                                      {formatAmount(log.totalDayPay, currency)}
                                    </span>
                                    {logSettled ? (
                                      <button
                                        type="button"
                                        onClick={() => canWriteAttendance && setEditingLog(log)}
                                        className="p-1 text-emerald-600 dark:text-emerald-400 rounded-lg cursor-pointer"
                                        title={copy.settledLockedTitle}
                                      >
                                        <Lock className="w-3.5 h-3.5" />
                                      </button>
                                    ) : canWriteAttendance ? (
                                      <button
                                        type="button"
                                        onClick={() => setEditingLog(log)}
                                        className="p-1 text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 rounded-lg cursor-pointer"
                                        title={t('edit')}
                                      >
                                        <Edit2 className="w-3.5 h-3.5" />
                                      </button>
                                    ) : null}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ));
                    })()}
                  </div>

                  {/* Desktop Full Table */}
                  <div className="hidden md:block relative overflow-hidden rounded-3xl border border-white/60 dark:border-white/10 backdrop-blur-2xl bg-white/75 dark:bg-slate-900/75 shadow-xl shadow-slate-200/50 dark:shadow-black/20 overflow-x-auto">
                    <table className="w-full text-right text-sm">
                      <thead className="bg-slate-100/70 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 font-bold border-b border-slate-200/80 dark:border-slate-800 text-xs">
                        <tr>
                          <th className="px-4 py-3.5 text-start">{t('dateColumn')}</th>
                          <th className="px-4 py-3.5 text-start">{t('workerName')}</th>
                          <th className="px-3 py-3.5 text-center">{t('typeColumn')}</th>
                          <th className="px-3 py-3.5 text-center">{t('overtimeHours')}</th>
                          {projectSections.length > 0 && (
                            <th className="px-3 py-3.5 text-center">{copy.sectionColumn}</th>
                          )}
                          <th className="px-3 py-3.5 text-center">{copy.settlementStatusColumn}</th>
                          <th className="px-4 py-3.5 text-start">{t('notesColumn')}</th>
                          <th className="px-4 py-3.5 text-end font-bold text-sky-600 dark:text-sky-400">{`${t('netPayIQD')} (${getCurrencySymbol(currency, language)})`}</th>
                          <th className="px-4 py-3.5 text-center no-print">{t('actions')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {filteredLogs.map((log) => {
                          const worker = workerMap[log.workerId] || { name: 'Unknown', role: '' };
                          const logSettled = isLogSettled(log);
                          return (
                            <tr key={log.id} className="hover:bg-sky-50/40 dark:hover:bg-slate-800/50 transition-colors">
                              <td className="px-4 py-3.5 font-bold text-slate-900 dark:text-white whitespace-nowrap text-xs font-mono">
                                {formatDateDisplay(log.date, language, numberFormat, calendarType)}
                              </td>
                              <td className="px-4 py-3.5">
                                <div className="font-bold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                                  <span 
                                    onClick={() => openWorkerProfile(log.workerId)}
                                    className="cursor-pointer hover:text-sky-600 dark:hover:text-sky-400 transition-colors font-bold"
                                    title={copy.viewWorkerProfile}
                                  >
                                    {worker.name}
                                  </span>
                                  {worker.groupId && groupMap[worker.groupId] && (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-indigo-200/60 dark:border-indigo-800/60 whitespace-nowrap">
                                      <Users className="w-2.5 h-2.5" />
                                      <span>{groupMap[worker.groupId].name}</span>
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-400 font-medium">{localizeWorkerRole(worker.role)}</div>
                              </td>
                              <td className="px-3 py-3.5 text-center whitespace-nowrap">
                                <span className={`px-2.5 py-1 rounded-xl text-xs font-bold whitespace-nowrap inline-block ${
                                  log.type === 'hourly'
                                    ? 'bg-purple-500/10 text-purple-700 dark:text-purple-300 border border-purple-500/20'
                                    : log.type === 'half'
                                    ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20'
                                    : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20'
                                }`}>
                                  {log.type === 'hourly' ? t('hourlyOnlyOption') : log.type === 'half' ? t('halfDays') : t('normalDays')}
                                </span>
                              </td>
                              <td className="px-3 py-3.5 text-center font-bold text-amber-600 dark:text-amber-400 whitespace-nowrap">
                                {log.overtimeHours > 0 ? (log.type === 'hourly' ? formatHoursAndMinutes(log.overtimeHours, language) : `+${formatHoursAndMinutes(log.overtimeHours, language)}`) : '-'}
                              </td>
                              {projectSections.length > 0 && (
                                <td className="px-3 py-3.5 text-center whitespace-nowrap">
                                  <span className="px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                    {log.sectionId && sectionMap[log.sectionId] ? sectionMap[log.sectionId].name : copy.general}
                                  </span>
                                </td>
                              )}
                              <td className="px-3 py-3.5 text-center whitespace-nowrap">
                                {logSettled ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
                                    <CheckCircle2 className="w-3 h-3 text-slate-500" />
                                    <span>{t('settledStatusBadge')}</span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                                    <Clock className="w-3 h-3 text-sky-500" />
                                    <span>{t('currentStatusBadge')}</span>
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-400 max-w-xs truncate">
                                {log.notes || '-'}
                              </td>
                              <td className="px-4 py-3.5 text-end font-black text-slate-900 dark:text-white whitespace-nowrap font-mono text-sm">
                                {formatAmount(log.totalDayPay, currency)}
                              </td>
                              <td className="px-4 py-3.5 text-center no-print whitespace-nowrap">
                                <div className="flex items-center justify-center gap-1.5">
                                  {logSettled ? (
                                    <button
                                      onClick={() => canWriteAttendance && setEditingLog(log)}
                                      className="p-1.5 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 rounded-xl transition-colors flex items-center gap-1 text-xs font-bold"
                                      title={copy.settledLockedTitle}
                                    >
                                      <Lock className="w-3.5 h-3.5" />
                                      <span className="text-[10px]">{copy.locked}</span>
                                    </button>
                                  ) : canWriteAttendance ? (
                                    <>
                                      <button
                                        onClick={() => setEditingLog(log)}
                                        className="p-1.5 hover:bg-sky-500/10 text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 rounded-xl transition-colors"
                                        title={t('edit')}
                                      >
                                        <Edit2 className="w-4 h-4" />
                                      </button>
                                      <button
                                        onClick={() => handleDeleteLog(log.id)}
                                        className="p-1.5 hover:bg-red-500/10 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded-xl transition-colors"
                                        title={t('delete')}
                                      >
                                        <Trash2 className="w-4 h-4" />
                                      </button>
                                    </>
                                  ) : (
                                    <span className="text-xs text-slate-400">-</span>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          ) : (
            /* SECTION: Clean Overview Cards & List of Workers (هنگامی که شخص خاصی فیلتر نشده است) */
            <div className="space-y-4">
              <div className="flex items-center justify-between px-1 flex-wrap gap-2">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-400">
                  {copy.workerSummariesHeader}
                </span>

                <div className="flex items-center gap-2.5">
                  <span className="text-xs text-slate-400 font-mono">
                    {displayedWorkerSummaries.length} {language === 'fa' ? 'نفر پرسنل' : language === 'ku' ? 'کارمەند' : 'workers'}
                  </span>

                  {/* Layout Mode Switcher (APP_THEME_BUTTON segmented control: Cards vs List) */}
                  <div className="inline-flex items-center p-1 bg-slate-100/80 dark:bg-slate-800/80 rounded-2xl border border-slate-200/60 dark:border-slate-700/60 shadow-inner">
                    <button
                      type="button"
                      onClick={() => handleSetSummaryLayoutMode('grid')}
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl transition-all duration-300 ease-in-out cursor-pointer ${
                        summaryLayoutMode === 'grid'
                          ? 'bg-sky-500 text-white shadow-sm font-bold'
                          : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'
                      }`}
                      title={copy.gridViewTooltip}
                      aria-label={copy.cardsView}
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                      {summaryLayoutMode === 'grid' && (
                        <span className="text-[11px] whitespace-nowrap">{copy.cardsView}</span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetSummaryLayoutMode('list')}
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl transition-all duration-300 ease-in-out cursor-pointer ${
                        summaryLayoutMode === 'list'
                          ? 'bg-sky-500 text-white shadow-sm font-bold'
                          : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'
                      }`}
                      title={copy.listViewTooltip}
                      aria-label={copy.listView}
                    >
                      <List className="w-3.5 h-3.5" />
                      {summaryLayoutMode === 'list' && (
                        <span className="text-[11px] whitespace-nowrap">{copy.listView}</span>
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {displayedWorkerSummaries.length === 0 ? (
                <div className="p-12 text-center text-slate-400 rounded-3xl bg-white/70 dark:bg-slate-900/70 border border-white/60 dark:border-white/10 text-xs">
                  {t('noDataForMonth')}
                </div>
              ) : summaryLayoutMode === 'grid' ? (
                /* 1. Grid (Card) Layout */
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {displayedWorkerSummaries.map((row) => (
                    <div 
                      key={row.workerId}
                      onClick={() => {
                        setSelectedWorkerId(String(row.workerId));
                        setSelectedGroupId('all');
                        setShowDetailsInHero(true);
                      }}
                      className="group relative overflow-hidden rounded-3xl p-5 backdrop-blur-2xl bg-white/75 dark:bg-slate-900/75 border border-white/60 dark:border-white/10 shadow-lg shadow-slate-200/40 dark:shadow-black/20 hover:border-sky-400 hover:shadow-xl hover:scale-[1.01] transition-all duration-200 flex flex-col justify-between space-y-4 cursor-pointer"
                    >
                      {/* Worker Header */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-sky-500/20 to-indigo-500/20 border border-sky-400/30 flex items-center justify-center font-black text-sky-600 dark:text-sky-400 text-sm shadow-xs">
                            {row.worker.name?.charAt(0) || 'W'}
                          </div>
                          <div>
                            <h4 className="font-black text-slate-900 dark:text-white text-sm group-hover:text-sky-500 transition-colors">
                              {row.worker.name}
                            </h4>
                            <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                              {localizeWorkerRole(row.worker.role)}
                            </p>
                          </div>
                        </div>

                        {row.worker.groupId && groupMap[row.worker.groupId] && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-indigo-200/60 dark:border-indigo-800/60">
                            <Users className="w-2.5 h-2.5" />
                            <span>{groupMap[row.worker.groupId].name}</span>
                          </span>
                        )}
                      </div>

                      {/* Shifts Grid Capsule */}
                      <div className="grid grid-cols-3 gap-2 p-3 rounded-2xl bg-slate-50/80 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800/80 text-center text-xs">
                        <div>
                          <span className="text-[10px] text-slate-400 font-bold block">{t('normalDays')}</span>
                          <span className="font-black text-slate-800 dark:text-slate-200">{row.fullDaysCount}</span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 font-bold block">{t('halfDays')}</span>
                          <span className="font-black text-slate-800 dark:text-slate-200">{row.halfDaysCount}</span>
                        </div>
                        <div>
                          <span className="text-[10px] text-amber-500 font-bold block">{t('overtimeHours')}</span>
                          <span className="font-black text-amber-600 dark:text-amber-400 font-mono">
                            {formatHoursDigital(row.overtimeHours)}
                          </span>
                        </div>
                      </div>

                      {/* Footer & Total Pay (Without the view logs button) */}
                      <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between">
                        <div>
                          <span className="text-[10px] font-bold text-slate-400 block">{copy.totalPayLabel}</span>
                          <span className="text-base font-black text-sky-600 dark:text-sky-400 font-mono">
                            {formatCurrency(row.totalPay, currency, language)}
                          </span>
                        </div>

                        <span className="text-[11px] font-bold text-slate-400 group-hover:text-sky-500 transition-colors">
                          {row.fullDaysCount + row.halfDaysCount + row.hourlyDaysCount} {copy.registeredShifts}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                /* 2. Compact 2-Column List Layout (Responsive Desktop 2 Columns) */
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {displayedWorkerSummaries.map((row) => (
                    <div
                      key={row.workerId}
                      onClick={() => {
                        setSelectedWorkerId(String(row.workerId));
                        setSelectedGroupId('all');
                        setShowDetailsInHero(true);
                      }}
                      className="group relative overflow-hidden rounded-2xl px-4 py-3 backdrop-blur-2xl bg-white/80 dark:bg-slate-900/80 border border-white/60 dark:border-white/10 shadow-md shadow-slate-200/40 dark:shadow-black/20 hover:border-sky-400 hover:shadow-lg transition-all duration-200 cursor-pointer flex items-center justify-between gap-3 select-none"
                    >
                      {/* Worker Identity */}
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-sky-500/15 to-indigo-500/15 border border-sky-400/25 flex items-center justify-center font-black text-sky-600 dark:text-sky-400 text-xs flex-shrink-0 shadow-2xs">
                          {row.worker.name?.charAt(0) || 'W'}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-black text-slate-900 dark:text-white text-xs group-hover:text-sky-500 transition-colors truncate">
                              {row.worker.name}
                            </span>
                            {row.worker.groupId && groupMap[row.worker.groupId] && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-md text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-indigo-200/50 dark:border-indigo-800/50">
                                {groupMap[row.worker.groupId].name}
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] text-slate-400 font-medium block truncate">
                            {localizeWorkerRole(row.worker.role)}
                          </span>
                        </div>
                      </div>

                      {/* Shift Breakdown Badges */}
                      <div className="flex items-center gap-1.5 flex-shrink-0 text-[11px]">
                        <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800/80 font-bold text-slate-700 dark:text-slate-300" title={copy.daysCountFullTooltip}>
                          {row.fullDaysCount} {copy.unitDays}
                        </span>
                        {row.halfDaysCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 font-bold text-[10px]" title={copy.daysCountHalfTooltip}>
                            {row.halfDaysCount} {copy.halfDaysBadge}
                          </span>
                        )}
                        {row.overtimeHours > 0 && (
                          <span className="px-1.5 py-0.5 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 font-mono font-bold text-[10px]" title={copy.overtimeTooltip}>
                            +{formatHoursDigital(row.overtimeHours)}
                          </span>
                        )}
                      </div>

                      {/* Total Pay */}
                      <div className="text-end flex-shrink-0 min-w-[5.5rem]">
                        <span className="font-mono font-black text-sky-600 dark:text-sky-400 text-xs sm:text-sm block">
                          {formatCurrency(row.totalPay, currency, language)}
                        </span>
                        <span className="text-[10px] text-slate-400 font-medium">
                          {row.fullDaysCount + row.halfDaysCount + row.hourlyDaysCount} {copy.unitShifts}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

        </div>
      )}

      {/* ======================================================== */}
      {/* QUICK DATE INSPECTION MODAL (From Grid click)            */}
      {/* ======================================================== */}
      <LiquidGlassModal
        isOpen={Boolean(inspectedDateStr)}
        onClose={() => setInspectedDateStr(null)}
        dir={direction}
        size="sm"
        accent="sky"
        zIndexClass="z-[100]"
        icon={CalendarDays}
        title={inspectedDateStr || ''}
        subtitle={`${inspectedDateLogs.length} ${copy.unitWorkers} • ${formatCurrency(inspectedTotalPay, currency, language)}`}
        closeLabel={copy.cancel}
        closeOnEscape={!editingLog}
        closeOnBackdrop={!editingLog}
        bodyClassName="p-4 sm:p-5 space-y-2.5 overflow-x-hidden custom-scrollbar"
        footer={
          <div className="flex items-center justify-between gap-2.5">
            {canWriteAttendance ? (
              <button
                type="button"
                onClick={() => {
                  const targetDate = inspectedDateStr;
                  setInspectedDateStr(null);
                  if (onOpenLoggingModal) {
                    onOpenLoggingModal(targetDate);
                  }
                }}
                className="flex items-center gap-1.5 px-4 py-2.5 bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-600 hover:to-blue-700 text-white text-xs font-black rounded-2xl shadow-lg shadow-sky-500/25 transition-all active:scale-95 cursor-pointer"
              >
                <PlusCircle className="w-4 h-4" />
                <span>{t('quickAddLogThisDate')}</span>
              </button>
            ) : (
              <div />
            )}

            <button
              type="button"
              onClick={() => setInspectedDateStr(null)}
              className="px-4 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-white/60 dark:hover:bg-white/10 rounded-2xl transition-colors cursor-pointer"
            >
              {copy.cancel}
            </button>
          </div>
        }
      >
        {inspectedDateLogs.length === 0 ? (
          <div className="py-10 text-center ks-glass-card text-slate-500 dark:text-slate-400 text-sm font-medium">
            {t('noDataForMonth')}
          </div>
        ) : (
          inspectedDateLogs.map((log) => {
            const worker = workerMap[log.workerId] || { name: 'Unknown', role: '' };
            return (
              <div
                key={log.id}
                className="p-3.5 ks-glass-card flex items-center justify-between gap-3 overflow-hidden"
              >
                <div className="min-w-0 flex-1">
                  <span
                    onClick={() => openWorkerProfile(log.workerId)}
                    className="font-black text-sm text-slate-900 dark:text-white block truncate cursor-pointer hover:text-sky-600 dark:hover:text-sky-400 hover:underline transition-colors"
                    title={copy.viewWorkerProfile}
                  >
                    {worker.name}
                  </span>
                  <div className="flex items-center flex-wrap gap-1.5 text-xs text-slate-600 dark:text-slate-300 mt-1">
                    <span className={`px-2 py-0.5 rounded-lg text-[11px] font-bold ${
                      log.type === 'hourly'
                        ? 'bg-purple-500/15 text-purple-700 dark:text-purple-300'
                        : log.type === 'half'
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    }`}>
                      {log.type === 'hourly' ? t('hourlyOnlyOption') : log.type === 'half' ? t('halfDays') : t('normalDays')}
                    </span>
                    {log.overtimeHours > 0 && (
                      <span className="text-amber-600 dark:text-amber-400 font-bold font-mono text-[11px]">
                        {log.type === 'hourly' ? '' : '+'}{formatHoursAndMinutes(log.overtimeHours, language)}
                      </span>
                    )}
                  </div>
                  {log.notes && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 italic mt-1 break-words leading-relaxed">
                      "{log.notes}"
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="font-black font-mono text-slate-900 dark:text-white text-sm whitespace-nowrap" dir="ltr">
                    {formatCurrency(log.totalDayPay, currency, language)}
                  </span>
                  {isLogSettled(log) ? (
                    <button
                      type="button"
                      onClick={() => canWriteAttendance && setEditingLog(log)}
                      className="p-1.5 text-emerald-600 dark:text-emerald-400 rounded-xl hover:bg-emerald-500/15 transition-colors flex items-center gap-1 text-xs font-semibold cursor-pointer"
                      title={copy.settledLockedTitle}
                    >
                      <Lock className="w-4 h-4" />
                      <span className="text-[10px]">{copy.locked}</span>
                    </button>
                  ) : canWriteAttendance ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setEditingLog(log)}
                        className="p-1.5 text-slate-500 hover:text-sky-600 dark:text-slate-400 dark:hover:text-sky-400 rounded-xl hover:bg-sky-500/15 transition-colors cursor-pointer"
                        title={t('edit')}
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteLog(log.id)}
                        className="p-1.5 text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 rounded-xl hover:bg-rose-500/15 transition-colors cursor-pointer"
                        title={t('delete')}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  ) : null}
                </div>
              </div>
            );
          })
        )}
      </LiquidGlassModal>

      {/* Dedicated Edit Record Modal */}
      {canWriteAttendance && (
        <EditRecordModal
          log={editingLog}
          isOpen={!!editingLog}
          onClose={() => setEditingLog(null)}
        />
      )}

      {/* Attendance Recycle Bin Modal */}
      {canWriteAttendance && (
        <AttendanceRecycleBinModal
          isOpen={isRecycleBinOpen}
          onClose={() => setIsRecycleBinOpen(false)}
          workers={workers}
        />
      )}

      {/* Full Personnel & Workers Management Modal */}
      {canManageWorkers && (
        <WorkersModal
          isOpen={isWorkersModalOpen}
          onClose={() => setIsWorkersModalOpen(false)}
        />
      )}

      {/* Unified KarSync Print Preview Modal (Attendance Report) */}
      <PrintPreviewModal
        isOpen={isPrintOpen}
        onClose={() => setIsPrintOpen(false)}
        title={language === 'fa' ? 'گزارش کارکرد پرسنل' : language === 'ku' ? 'ڕاپۆرتی کارکردی کارمەندان' : 'Attendance Report'}
        defaultPaperSize="A4"
        defaultOrientation="landscape"
        renderDocument={(effectivePrefs) => {
          const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
          const dateStr = nowStr.slice(0, 10).replace(/-/g, '/');
          const currencyUnit = getCurrencySymbol(currency, language);
          const workerLookup = new Map((workers || []).map((w) => [String(w.id), w]));

          let totalFull = 0;
          let totalHalf = 0;
          let totalOt = 0;
          let grandTotal = 0;
          const byWorker = new Map();

          (filteredLogs || []).forEach((log) => {
            const wid = String(log.workerId || '');
            const w = workerLookup.get(wid);
            if (!byWorker.has(wid)) {
              byWorker.set(wid, {
                id: wid,
                name: w?.name || '—',
                role: w?.role || '—',
                fullDays: 0,
                halfDays: 0,
                otHours: 0,
                totalPay: 0
              });
            }
            const agg = byWorker.get(wid);
            if (log.type === 'half') {
              agg.halfDays += 1;
              totalHalf += 1;
            } else if (log.type === 'hourly') {
              // hourly only
            } else {
              agg.fullDays += 1;
              totalFull += 1;
            }
            const ot = Number(log.overtimeHours) || 0;
            const pay = Number(log.totalDayPay) || 0;
            agg.otHours += ot;
            agg.totalPay += pay;
            totalOt += ot;
            grandTotal += pay;
          });

          const isSummaryMode = reportFormat === 'summary';
          const shiftTypeLabel = (type) => {
            if (type === 'half') return language === 'fa' ? 'نیم‌روز' : language === 'ku' ? 'نیو‌ڕۆژ' : 'Half Day';
            if (type === 'hourly') return language === 'fa' ? 'ساعتی' : language === 'ku' ? 'کاتژمێری' : 'Hourly';
            return language === 'fa' ? 'کامل' : language === 'ku' ? 'تەواو' : 'Full Day';
          };

          const summaryRows = Array.from(byWorker.values()).map((r, idx) => ({
            id: r.id || idx,
            idx: String(idx + 1),
            name: r.name,
            role: r.role,
            fullDays: String(r.fullDays),
            halfDays: String(r.halfDays),
            otHours: formatHoursDigital(r.otHours),
            totalPay: formatAmount(r.totalPay, currency),
            tone: 'accent'
          }));

          const detailRows = (filteredLogs || []).map((log, idx) => {
            const w = workerLookup.get(String(log.workerId || ''));
            return {
              id: log.id || idx,
              idx: String(idx + 1),
              date: log.date ? formatDateDisplay(log.date, calendarType, numberFormat) : '—',
              name: w?.name || '—',
              type: shiftTypeLabel(log.type),
              otHours: Number(log.overtimeHours) > 0 ? formatHoursDigital(Number(log.overtimeHours)) : '—',
              totalPay: formatAmount(Number(log.totalDayPay) || 0, currency),
              tone: 'accent'
            };
          });

          const uniqueWorkerCount = byWorker.size;
          const workerMetaLabel = uniqueWorkerCount === 1
            ? Array.from(byWorker.values())[0]?.name
            : (language === 'fa' ? `${uniqueWorkerCount} نفر` : language === 'ku' ? `${uniqueWorkerCount} کەس` : `${uniqueWorkerCount} workers`);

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
                  title={
                    isSummaryMode
                      ? (language === 'fa' ? 'گزارش و بیلان جامع کارکرد پرسنل' : language === 'ku' ? 'ڕاپۆرت و بیلانی گشتی کارکرد' : 'Attendance Summary Report')
                      : (language === 'fa' ? 'ریز گزارش کارکرد روزانه پرسنل' : language === 'ku' ? 'وردەکاری کارکردی ڕۆژانە' : 'Detailed Attendance Report')
                  }
                  dateText={dateStr}
                  qrValue={`KARSYNC-ATT-${currentProject?.id || ''}-${dateStr}`}
                  showLogo={effectivePrefs.showLogo}
                  showQr={effectivePrefs.showQr}
                  colorMode={effectivePrefs.colorMode}
                  paperSize={effectivePrefs.paperSize}
                />
                <PrintMetaGrid
                  columns={3}
                  items={[
                    { key: 'workers', label: language === 'fa' ? 'پرسنل' : language === 'ku' ? 'کارمەند' : 'Personnel', value: workerMetaLabel },
                    { key: 'records', label: language === 'fa' ? 'تعداد رکورد' : language === 'ku' ? 'ژمارەی تۆمار' : 'Records', value: String((filteredLogs || []).length), mono: true },
                    { key: 'mode', label: language === 'fa' ? 'نوع گزارش' : language === 'ku' ? 'جۆری ڕاپۆرت' : 'Format', value: isSummaryMode ? (language === 'fa' ? 'خلاصه پرسنل' : language === 'ku' ? 'پوختە' : 'Summary') : (language === 'fa' ? 'ریز روزانه' : language === 'ku' ? 'وردەکاری' : 'Detailed') }
                  ]}
                />
                <PrintSummaryStrip
                  colorMode={effectivePrefs.colorMode}
                  items={[
                    { key: 'full', label: language === 'fa' ? 'روز کامل' : language === 'ku' ? 'ڕۆژی تەواو' : 'Full Days', value: String(totalFull), tone: 'accent' },
                    { key: 'half', label: language === 'fa' ? 'نیم‌روز' : language === 'ku' ? 'نیو‌ڕۆژ' : 'Half Days', value: String(totalHalf) },
                    { key: 'ot', label: language === 'fa' ? 'اضافه‌کاری' : language === 'ku' ? 'زیادەکار' : 'Overtime', value: formatHoursDigital(totalOt) },
                    { key: 'pay', label: language === 'fa' ? 'مجموع دستمزد' : language === 'ku' ? 'کۆی گشتی کرێ' : 'Total Wages', value: formatAmount(grandTotal, currency), unit: currencyUnit, tone: 'inflow' }
                  ]}
                />
                {isSummaryMode ? (
                  <PrintTable
                    colorMode={effectivePrefs.colorMode}
                    compact={effectivePrefs.paperSize === 'A5'}
                    columns={[
                      { key: 'idx', label: '#', width: '36px', align: 'center', mono: true },
                      { key: 'name', label: language === 'fa' ? 'نام پرسنل' : language === 'ku' ? 'ناوی کارمەند' : 'Worker' },
                      { key: 'role', label: language === 'fa' ? 'سمت / رسته' : language === 'ku' ? 'پۆست' : 'Role', width: '115px' },
                      { key: 'fullDays', label: language === 'fa' ? 'کامل' : language === 'ku' ? 'تەواو' : 'Full', width: '60px', align: 'center', mono: true },
                      { key: 'halfDays', label: language === 'fa' ? 'نیم‌روز' : language === 'ku' ? 'نیو‌ڕۆژ' : 'Half', width: '60px', align: 'center', mono: true },
                      { key: 'otHours', label: language === 'fa' ? 'اضافه‌کاری' : language === 'ku' ? 'زیادەکار' : 'OT', width: '75px', align: 'center', mono: true },
                      { key: 'totalPay', label: language === 'fa' ? 'جمع دستمزد' : language === 'ku' ? 'کۆی کرێ' : 'Total Pay', width: '125px', align: 'end', mono: true }
                    ]}
                    rows={summaryRows}
                  />
                ) : (
                  <PrintTable
                    colorMode={effectivePrefs.colorMode}
                    compact={effectivePrefs.paperSize === 'A5'}
                    columns={[
                      { key: 'idx', label: '#', width: '36px', align: 'center', mono: true },
                      { key: 'date', label: language === 'fa' ? 'تاریخ' : language === 'ku' ? 'بەروار' : 'Date', width: '95px', mono: true },
                      { key: 'name', label: language === 'fa' ? 'نام پرسنل' : language === 'ku' ? 'ناوی کارمەند' : 'Worker' },
                      { key: 'type', label: language === 'fa' ? 'نوع شیفت' : language === 'ku' ? 'جۆری شیفت' : 'Shift', width: '85px', align: 'center' },
                      { key: 'otHours', label: language === 'fa' ? 'اضافه‌کاری' : language === 'ku' ? 'زیادەکار' : 'OT', width: '75px', align: 'center', mono: true },
                      { key: 'totalPay', label: language === 'fa' ? 'مبلغ روز' : language === 'ku' ? 'کرێی ڕۆژ' : 'Day Pay', width: '120px', align: 'end', mono: true }
                    ]}
                    rows={detailRows}
                  />
                )}
              </div>
              <div>
                <PrintSignatures
                  language={language}
                  preset="report"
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

    </div>
  );
}
