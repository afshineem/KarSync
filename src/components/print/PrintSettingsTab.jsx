import React, { useState, useEffect, useRef } from 'react';
import {
  Printer,
  FileText,
  RectangleVertical,
  RectangleHorizontal,
  Palette,
  Contrast,
  Image,
  QrCode,
  PenTool,
  AlignJustify,
  RotateCcw,
  CheckCircle2,
  Eye
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import { useProject } from '../../context/ProjectContext';
import { useAuth } from '../../context/AuthContext';
import {
  loadPrintPreferences,
  savePrintPreferences,
  resetPrintPreferences,
  PRINT_PREFS_EVENT
} from './printPreferences';
import { USER_PREFS_EVENT } from '../../services/userPreferencesSync';
import {
  PrintDocument,
  PrintHeader,
  PrintMetaGrid,
  PrintSummaryStrip,
  PrintTable,
  PrintSignatures,
  PrintFooter
} from './PrintDocument';
import { PrintPreviewModal } from './PrintPreviewModal';

const SETTINGS_COPY = {
  fa: {
    heading: 'تنظیمات یکپارچه چاپ و خروجی PDF',
    subheading: 'این تنظیمات به‌صورت پیش‌فرض روی تمام فیش‌ها، اسناد و گزارش‌های چاپی کارسینک اعمال می‌شوند و هنگام هر چاپ نیز قابل تغییر موقت هستند.',
    savedToast: 'تنظیمات چاپ ذخیره شد',
    resetBtn: 'بازنشانی پیش‌فرض',
    previewBtn: 'تست پیش‌نمایش و چاپ نمونه',
    paperSection: 'سایز پیش‌فرض کاغذ',
    a4Title: 'کاغذ A4 استاندارد',
    a4Desc: '210×297 میلی‌متر • مناسب اسناد رسمی، گزارش‌ها و قراردادها',
    a5Title: 'کاغذ A5 فشرده',
    a5Desc: '148×210 میلی‌متر • مناسب فیش پرداخت، مساعده و رسید چک',
    orientationSection: 'جهت پیش‌فرض صفحه',
    portrait: 'عمودی (Portrait)',
    landscape: 'افقی (Landscape)',
    colorSection: 'پالت رنگی چاپ',
    editorialTitle: 'کم‌جوهر حرفه‌ای (پیشنهادی)',
    editorialDesc: 'پس‌زمینه کاملاً سفید، خطوط نازک و رنگ محدود فقط برای ارقام ورودی/خروجی و نوار نازک سربرگ',
    grayscaleTitle: 'سیاه‌وسفید کامل (Grayscale)',
    grayscaleDesc: '۱۰۰٪ خاکستری و مشکی بدون هیچ رنگ اضافه — ایده‌آل برای پرینترهای لیزری اداری',
    elementsSection: 'اجزای نمایشی فرم چاپی',
    showLogo: 'نمایش لوگو در سربرگ',
    showLogoDesc: 'درج آیکون و برند کارسینک در ابتدای سربرگ',
    showQr: 'نمایش QR Code',
    showQrDesc: 'کد دو‌بعدی تایید اصالت سند در سربرگ',
    showSignatures: 'نمایش کادر امضاها',
    showSignaturesDesc: 'باکس امضای تهیه‌کننده، تاییدکننده و تحویل‌گیرنده',
    showFooter: 'نمایش نوار پاورقی',
    showFooterDesc: 'نام سامانه، زمان صدور و شماره صفحه در پایین برگ',
    livePreviewTitle: 'پیش‌نمایش زنده ساختار چاپی',
    sampleTitle: 'سند حسابداری نمونه',
    sampleSubtitle: 'پیش‌نمایش الگوی یکپارچه چاپ کارسینک',
    sampleCounterparty: 'طرف‌حساب / پرسنل',
    sampleCounterpartyVal: 'کارگاه مرکزی',
    sampleAccount: 'حساب / صندوق',
    sampleAccountVal: 'صندوق نقدی کارگاه',
    sampleStatus: 'وضعیت سند',
    sampleStatusVal: 'تایید نهایی',
    sampleInflow: 'جمع ورودی',
    sampleOutflow: 'جمع خروجی',
    sampleBalance: 'مانده نهایی',
    colDesc: 'شرح عملیات',
    colDate: 'تاریخ',
    colAmount: 'مبلغ',
    sampleRow1: 'شارژ تنخواه کارگاه از محل مدیریت',
    sampleRow2: 'تسویه دستمزد و کسر مساعده پرسنل',
    currencyUnit: 'د.ع'
  },
  ku: {
    heading: 'ڕێکخستنی یەکگرتووی چاپ و دەرکردنی PDF',
    subheading: 'ئەم ڕێکخستنانە بە شێوەی بنەڕەتی لەسەر هەموو پسوولە، بەڵگەنامە و ڕاپۆرتەکانی چاپ جێبەجێ دەکرێن.',
    savedToast: 'ڕێکخستنەکانی چاپ پاشەکەوت کران',
    resetBtn: 'گەڕاندنەوە بۆ بنەڕەت',
    previewBtn: 'تاقیکردنەوەی پێشبینی و چاپ',
    paperSection: 'قەبارەی بنەڕەتی کاغەز',
    a4Title: 'کاغەزی A4ی ستاندارد',
    a4Desc: '210×297 ملم • گونجاو بۆ بەڵگەنامەی فەرمی و ڕاپۆرتەکان',
    a5Title: 'کاغەزی A5ی بچووک',
    a5Desc: '148×210 ملم • گونجاو بۆ پسوولەی پارەدان و چەک',
    orientationSection: 'ئاراستەی بنەڕەتی لاپەڕە',
    portrait: 'ستوونی (Portrait)',
    landscape: 'ئاسۆیی (Landscape)',
    colorSection: 'ڕەنگی چاپکردن',
    editorialTitle: 'ڕەنگی کەم‌مەرەکەب (پێشنیارکراو)',
    editorialDesc: 'پاشبنەمای سپی، هێڵی باریک و ڕەنگی کەم تەنها بۆ هاتوو/خەرجی و هێڵی سەری پەڕە',
    grayscaleTitle: 'ڕەش و سپی تەواو (Grayscale)',
    grayscaleDesc: '١٠٠٪ ڕەش و خۆڵەمێشی بەبێ هیچ ڕەنگێک — گونجاو بۆ پرینتەری لەیزەری',
    elementsSection: 'بەشەکانی سەر لاپەڕەی چاپ',
    showLogo: 'پیشاندانی لۆگۆ لە سەرپەڕە',
    showLogoDesc: 'دانانی لۆگۆی کارسینک لە سەرەتای سەرپەڕە',
    showQr: 'پیشاندانی QR Code',
    showQrDesc: 'کۆدی QR بۆ دڵنیابوونەوە لە بەڵگەنامە',
    showSignatures: 'پیشاندانی خانەی واژۆکان',
    showSignaturesDesc: 'خانەی واژۆی ئامادەکار، پەسەندکار و وەرگر',
    showFooter: 'پیشاندانی ژێرپەڕە',
    showFooterDesc: 'ناوی سیستەم، کاتی دەرکردن و ژمارەی لاپەڕە',
    livePreviewTitle: 'پێشبینی ڕاستەوخۆی چاپی یەکگرتوو',
    sampleTitle: 'بەڵگەی حیسابداری نموونە',
    sampleSubtitle: 'پێشبینی شێوازی یەکگرتووی چاپی کارسینک',
    sampleCounterparty: 'لایەنی حیساب / کارمەند',
    sampleCounterpartyVal: 'کارگەی ناوەندی',
    sampleAccount: 'حیساب / خەزێنە',
    sampleAccountVal: 'خەزێنەی نەقدی کارگە',
    sampleStatus: 'دۆخی بەڵگە',
    sampleStatusVal: 'پەسەندکراو',
    sampleInflow: 'کۆی هاتوو',
    sampleOutflow: 'کۆی خەرجی',
    sampleBalance: 'باڵانسی کۆتایی',
    colDesc: 'وردەکاری',
    colDate: 'بەروار',
    colAmount: 'بڕی پارە',
    sampleRow1: 'پڕکردنەوەی خەزێنەی کارگە',
    sampleRow2: 'تەسویەی مووچە و داشکاندنی پێشینە',
    currencyUnit: 'د.ع'
  },
  en: {
    heading: 'Unified Print & PDF Settings',
    subheading: 'These defaults apply across all KarSync vouchers, receipts, contracts, and reports, and can be overridden per print job.',
    savedToast: 'Print settings saved',
    resetBtn: 'Reset Defaults',
    previewBtn: 'Test Sample Print Preview',
    paperSection: 'Default Paper Size',
    a4Title: 'Standard A4 Paper',
    a4Desc: '210×297 mm • Best for official reports, vouchers, and contracts',
    a5Title: 'Compact A5 Paper',
    a5Desc: '148×210 mm • Best for payment slips, advances, and cheque receipts',
    orientationSection: 'Default Orientation',
    portrait: 'Portrait',
    landscape: 'Landscape',
    colorSection: 'Print Color Profile',
    editorialTitle: 'Ink-Friendly Editorial (Recommended)',
    editorialDesc: 'Pure white background, hairline borders, minimal accent color reserved for inflow/outflow figures',
    grayscaleTitle: 'Full Grayscale (Black & White)',
    grayscaleDesc: '100% monochrome output — ideal for office laser printers',
    elementsSection: 'Document Elements',
    showLogo: 'Show Brand Logo',
    showLogoDesc: 'Include the KarSync mark in the document header',
    showQr: 'Show Verification QR',
    showQrDesc: 'Include a compact verification QR code in the header',
    showSignatures: 'Show Signature Boxes',
    showSignaturesDesc: 'Display role-based stamp & signature blocks',
    showFooter: 'Show Page Footer',
    showFooterDesc: 'Display system branding, issue time, and page counter',
    livePreviewTitle: 'Live Print Layout Preview',
    sampleTitle: 'Sample Accounting Voucher',
    sampleSubtitle: 'KarSync Unified Print System Preview',
    sampleCounterparty: 'Counterparty / Staff',
    sampleCounterpartyVal: 'Central Workshop',
    sampleAccount: 'Account / Cashbox',
    sampleAccountVal: 'Workshop Cash Box',
    sampleStatus: 'Status',
    sampleStatusVal: 'Approved',
    sampleInflow: 'Total Inflow',
    sampleOutflow: 'Total Outflow',
    sampleBalance: 'Net Balance',
    colDesc: 'Description',
    colDate: 'Date',
    colAmount: 'Amount',
    sampleRow1: 'Workshop petty cash replenishment',
    sampleRow2: 'Payroll settlement and advance deduction',
    currencyUnit: 'IQD'
  }
};

function ScaledPreviewCanvas({ paperSize, orientation, children }) {
  const hostRef = useRef(null);
  const contentRef = useRef(null);
  const [scale, setScale] = useState(0.5);
  const [heightPx, setHeightPx] = useState(380);

  // Virtual sheet width matching real screen proportions of printed documents
  const baseWidth =
    paperSize === 'A5'
      ? orientation === 'landscape'
        ? 760
        : 560
      : orientation === 'landscape'
      ? 960
      : 740;

  useEffect(() => {
    const updateScale = () => {
      const host = hostRef.current;
      const content = contentRef.current;
      if (!host || !content) return;
      const availableW = Math.max(host.clientWidth - 4, 180);
      const nextScale = Math.min(availableW / baseWidth, 1);
      setScale(nextScale);
      setHeightPx(Math.ceil(content.scrollHeight * nextScale));
    };

    updateScale();
    const ro = new ResizeObserver(updateScale);
    if (hostRef.current) ro.observe(hostRef.current);
    if (contentRef.current) ro.observe(contentRef.current);
    return () => ro.disconnect();
  }, [baseWidth, paperSize, orientation, children]);

  return (
    <div
      ref={hostRef}
      className="w-full flex justify-center overflow-hidden"
      style={{ height: `${heightPx}px` }}
    >
      <div
        className="origin-top shrink-0"
        style={{
          width: `${baseWidth}px`,
          transform: `scale(${scale})`
        }}
      >
        <div
          ref={contentRef}
          className="w-full bg-white shadow-lg ring-1 ring-slate-300/80 rounded-sm overflow-hidden"
        >
          {children}
        </div>
      </div>
    </div>
  );
}

export function PrintSettingsTab() {
  const { language, direction } = useLanguage();
  const { currentProject } = useProject();
  const { user } = useAuth();
  const c = SETTINGS_COPY[language] || SETTINGS_COPY.fa;

  const [prefs, setPrefs] = useState(() => loadPrintPreferences());
  const [savedNotice, setSavedNotice] = useState(false);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);

  useEffect(() => {
    const sync = (e) => {
      if (e.detail) setPrefs(e.detail);
    };
    const syncCloud = (e) => {
      if (e.detail?.printPrefs && typeof e.detail.printPrefs === 'object') {
        setPrefs(e.detail.printPrefs);
      }
    };
    window.addEventListener(PRINT_PREFS_EVENT, sync);
    window.addEventListener(USER_PREFS_EVENT, syncCloud);
    return () => {
      window.removeEventListener(PRINT_PREFS_EVENT, sync);
      window.removeEventListener(USER_PREFS_EVENT, syncCloud);
    };
  }, []);

  const updateField = (key, value) => {
    const next = savePrintPreferences({ ...prefs, [key]: value });
    setPrefs(next);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  };

  const handleReset = () => {
    const next = resetPrintPreferences();
    setPrefs(next);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  };

  const renderSampleDocument = (effectivePrefs) => (
    <PrintDocument
      language={language}
      dir={direction}
      paperSize={effectivePrefs.paperSize}
      orientation={effectivePrefs.orientation}
      colorMode={effectivePrefs.colorMode}
    >
      <div>
        <PrintHeader
          language={language}
          companyName="KarSync"
          projectName={currentProject?.name || c.sampleCounterpartyVal}
          title={c.sampleTitle}
          subtitle={c.sampleSubtitle}
          docNumber="2612009"
          dateText="2026/12/29"
          issuerName={user?.name || 'Admin'}
          qrValue="KARSYNC-SAMPLE-2612009"
          showLogo={effectivePrefs.showLogo}
          showQr={effectivePrefs.showQr}
          colorMode={effectivePrefs.colorMode}
          paperSize={effectivePrefs.paperSize}
        />

        <PrintMetaGrid
          columns={3}
          items={[
            { key: 'cp', label: c.sampleCounterparty, value: c.sampleCounterpartyVal },
            { key: 'acc', label: c.sampleAccount, value: c.sampleAccountVal },
            { key: 'st', label: c.sampleStatus, value: c.sampleStatusVal }
          ]}
        />

        <PrintSummaryStrip
          colorMode={effectivePrefs.colorMode}
          items={[
            { key: 'in', label: c.sampleInflow, value: '+ 1,500,000', unit: c.currencyUnit, tone: 'inflow' },
            { key: 'out', label: c.sampleOutflow, value: '- 310,000', unit: c.currencyUnit, tone: 'outflow' },
            { key: 'bal', label: c.sampleBalance, value: '1,190,000', unit: c.currencyUnit, tone: 'accent' }
          ]}
        />

        <PrintTable
          colorMode={effectivePrefs.colorMode}
          compact={effectivePrefs.paperSize === 'A5'}
          columns={[
            { key: 'date', label: c.colDate, width: '90px', mono: true },
            { key: 'desc', label: c.colDesc },
            { key: 'amount', label: c.colAmount, width: '125px', align: 'end', mono: true, toneKey: 'tone' }
          ]}
          rows={[
            { id: '1', date: '2026/12/28', desc: c.sampleRow1, amount: '+ 1,500,000', tone: 'inflow' },
            { id: '2', date: '2026/12/29', desc: c.sampleRow2, amount: '- 310,000', tone: 'outflow' }
          ]}
        />
      </div>

      <div>
        <PrintSignatures
          language={language}
          preset="voucher"
          showSignatures={effectivePrefs.showSignatures}
        />
        <PrintFooter
          language={language}
          printedAtText="2026/12/29 10:30"
          showFooter={effectivePrefs.showFooter}
        />
      </div>
    </PrintDocument>
  );

  return (
    <div className="space-y-5 w-full animate-in fade-in duration-150">
      {/* Header Card */}
      <div className="ks-glass-card p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-sky-500 to-blue-600 text-white flex items-center justify-center shadow-lg shadow-sky-500/25 shrink-0">
            <Printer className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
                {c.heading}
              </h3>
              {savedNotice && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-400/30">
                  <CheckCircle2 className="w-3 h-3" />
                  {c.savedToast}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
              {c.subheading}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-center shrink-0">
          <button
            type="button"
            onClick={handleReset}
            className="px-3 py-2 rounded-xl text-xs font-bold ks-glass-subpanel text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 flex items-center gap-1.5 transition-all cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{c.resetBtn}</span>
          </button>
          <button
            type="button"
            onClick={() => setIsPreviewOpen(true)}
            className="px-3.5 py-2 rounded-xl text-xs font-black bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-600 hover:to-blue-700 text-white shadow-md shadow-sky-500/25 flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{c.previewBtn}</span>
          </button>
        </div>
      </div>

      {/* 12-col Desktop Grid: Controls (7 cols) + Live Preview (5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Controls Column */}
        <div className="lg:col-span-6 space-y-4">
          {/* Paper Size */}
          <div className="ks-glass-card p-4 space-y-3">
            <div className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-2">
              <FileText className="w-4 h-4 text-sky-500" />
              <span>{c.paperSection}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {[
                { id: 'A4', title: c.a4Title, desc: c.a4Desc },
                { id: 'A5', title: c.a5Title, desc: c.a5Desc }
              ].map((opt) => {
                const active = prefs.paperSize === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateField('paperSize', opt.id)}
                    className={`p-3 rounded-2xl border text-start transition-all cursor-pointer ${
                      active
                        ? 'bg-sky-500/10 border-sky-500/60 ring-1 ring-sky-400/40'
                        : 'bg-white/60 dark:bg-slate-900/50 border-slate-200/80 dark:border-slate-700/70 hover:border-sky-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-black text-slate-900 dark:text-white">
                        {opt.title}
                      </span>
                      <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold ${
                        active ? 'bg-sky-500 text-white' : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}>
                        {opt.id}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                      {opt.desc}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Orientation */}
          <div className="ks-glass-card p-4 space-y-3">
            <div className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-2">
              <RectangleVertical className="w-4 h-4 text-sky-500" />
              <span>{c.orientationSection}</span>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { id: 'portrait', label: c.portrait, Icon: RectangleVertical },
                { id: 'landscape', label: c.landscape, Icon: RectangleHorizontal }
              ].map(({ id, label, Icon }) => {
                const active = prefs.orientation === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => updateField('orientation', id)}
                    className={`px-3 py-2.5 rounded-2xl border text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                      active
                        ? 'bg-sky-500/10 border-sky-500/60 text-sky-700 dark:text-sky-300 ring-1 ring-sky-400/40'
                        : 'bg-white/60 dark:bg-slate-900/50 border-slate-200/80 dark:border-slate-700/70 text-slate-600 dark:text-slate-300 hover:border-sky-300'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Color Mode: Ink-Friendly Editorial vs Full Grayscale */}
          <div className="ks-glass-card p-4 space-y-3">
            <div className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-2">
              <Palette className="w-4 h-4 text-sky-500" />
              <span>{c.colorSection}</span>
            </div>
            <div className="grid grid-cols-1 gap-2.5">
              {[
                { id: 'editorial', title: c.editorialTitle, desc: c.editorialDesc, Icon: Palette },
                { id: 'grayscale', title: c.grayscaleTitle, desc: c.grayscaleDesc, Icon: Contrast }
              ].map(({ id, title, desc, Icon }) => {
                const active = prefs.colorMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => updateField('colorMode', id)}
                    className={`p-3 rounded-2xl border text-start transition-all cursor-pointer flex items-start gap-3 ${
                      active
                        ? 'bg-sky-500/10 border-sky-500/60 ring-1 ring-sky-400/40'
                        : 'bg-white/60 dark:bg-slate-900/50 border-slate-200/80 dark:border-slate-700/70 hover:border-sky-300'
                    }`}
                  >
                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      active
                        ? id === 'grayscale'
                          ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-950'
                          : 'bg-sky-500 text-white'
                        : 'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}>
                      <Icon className="w-4.5 h-4.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black text-slate-900 dark:text-white">
                          {title}
                        </span>
                        {id === 'editorial' ? (
                          <span className="inline-flex items-center gap-1 shrink-0" aria-hidden="true">
                            <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
                            <span className="w-2.5 h-2.5 rounded-full bg-rose-600" />
                            <span className="w-2.5 h-2.5 rounded-full bg-sky-700" />
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 shrink-0" aria-hidden="true">
                            <span className="w-2.5 h-2.5 rounded-full bg-slate-900" />
                            <span className="w-2.5 h-2.5 rounded-full bg-slate-500" />
                            <span className="w-2.5 h-2.5 rounded-full bg-slate-300" />
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                        {desc}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Element Visibility Toggles */}
          <div className="ks-glass-card p-4 space-y-2.5">
            <div className="text-xs font-black text-slate-900 dark:text-white mb-1">
              {c.elementsSection}
            </div>
            {[
              { key: 'showLogo', label: c.showLogo, desc: c.showLogoDesc, Icon: Image },
              { key: 'showQr', label: c.showQr, desc: c.showQrDesc, Icon: QrCode },
              { key: 'showSignatures', label: c.showSignatures, desc: c.showSignaturesDesc, Icon: PenTool },
              { key: 'showFooter', label: c.showFooter, desc: c.showFooterDesc, Icon: AlignJustify }
            ].map(({ key, label, desc, Icon }) => {
              const checked = Boolean(prefs[key]);
              return (
                <label
                  key={key}
                  className="flex items-center justify-between gap-3 p-2.5 rounded-2xl bg-white/55 dark:bg-slate-900/45 border border-slate-200/70 dark:border-slate-700/60 cursor-pointer hover:bg-white/80 dark:hover:bg-slate-800/60 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-slate-200/60 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {label}
                      </div>
                      <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                        {desc}
                      </div>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => updateField(key, e.target.checked)}
                    className="w-4 h-4 accent-sky-600 rounded cursor-pointer shrink-0"
                  />
                </label>
              );
            })}
          </div>
        </div>

        {/* Live Miniature Preview Column */}
        <div className="lg:col-span-6">
          <div className="ks-glass-card p-4 space-y-3 lg:sticky lg:top-4 flex flex-col">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                <Eye className="w-4 h-4 text-sky-500" />
                <span>{c.livePreviewTitle}</span>
              </span>
              <span className="px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold bg-slate-200/70 dark:bg-white/10 text-slate-700 dark:text-slate-300">
                {prefs.paperSize} • {prefs.orientation === 'landscape' ? 'L' : 'P'} • {prefs.colorMode === 'grayscale' ? 'B&W' : 'CLR'}
              </span>
            </div>

            <div className="rounded-2xl bg-slate-200/70 dark:bg-slate-950/70 p-3 sm:p-4 border border-slate-300/60 dark:border-slate-800 flex items-start justify-center overflow-hidden">
              <ScaledPreviewCanvas
                paperSize={prefs.paperSize}
                orientation={prefs.orientation}
              >
                {renderSampleDocument(prefs)}
              </ScaledPreviewCanvas>
            </div>
          </div>
        </div>
      </div>

      {/* Live Full Print Preview Modal */}
      <PrintPreviewModal
        isOpen={isPreviewOpen}
        onClose={() => setIsPreviewOpen(false)}
        title={c.sampleTitle}
        renderDocument={renderSampleDocument}
      />
    </div>
  );
}

export default PrintSettingsTab;
