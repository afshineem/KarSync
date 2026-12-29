import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Printer, FileText, RectangleHorizontal, RectangleVertical, Palette, Contrast, Image, QrCode, PenTool, AlignJustify } from 'lucide-react';
import { LiquidGlassModal } from '../ui/LiquidGlassModal';
import { useLanguage } from '../../i18n/LanguageContext';
import {
  loadPrintPreferences,
  applyDynamicPageRule,
  getPaperDimensionsMm
} from './printPreferences';

const PREVIEW_COPY = {
  fa: {
    title: 'پیش‌نمایش و تنظیمات چاپ',
    subtitle: 'می‌توانید پیش از چاپ، سایز کاغذ، جهت و حالت رنگی را فقط برای همین سند تغییر دهید',
    paperLabel: 'سایز کاغذ',
    portrait: 'عمودی',
    landscape: 'افقی',
    editorial: 'کم‌جوهر رنگی',
    grayscale: 'سیاه‌وسفید',
    logo: 'لوگو',
    qr: 'QR',
    signatures: 'امضاها',
    footer: 'پاورقی',
    printNow: 'چاپ / ذخیره PDF',
    cancel: 'بستن',
    hint: 'پیش‌فرض‌ها از بخش «تنظیمات چاپ» خوانده شده‌اند'
  },
  ku: {
    title: 'پێشبینی و ڕێکخستنی چاپ',
    subtitle: 'دەتوانیت پێش چاپکردن قەبارەی کاغەز، ئاراستە و شێوازی ڕەنگ تەنها بۆ ئەم بەڵگەیە بگۆڕیت',
    paperLabel: 'قەبارەی کاغەز',
    portrait: 'ستوونی',
    landscape: 'ئاسۆیی',
    editorial: 'ڕەنگی کەم‌مەرەکەب',
    grayscale: 'ڕەش و سپی',
    logo: 'لۆگۆ',
    qr: 'QR',
    signatures: 'واژۆکان',
    footer: 'ژێرپەڕە',
    printNow: 'چاپکردن / پاشەکەوتی PDF',
    cancel: 'داخستن',
    hint: 'ڕێکخستنە بنەڕەتییەکان لە بەشی «ڕێکخستنی چاپ» خوێندراونەتەوە'
  },
  en: {
    title: 'Print Preview & Options',
    subtitle: 'Adjust paper size, orientation, or color mode for this print job only',
    paperLabel: 'Paper',
    portrait: 'Portrait',
    landscape: 'Landscape',
    editorial: 'Ink-Friendly',
    grayscale: 'Grayscale',
    logo: 'Logo',
    qr: 'QR',
    signatures: 'Signatures',
    footer: 'Footer',
    printNow: 'Print / Save PDF',
    cancel: 'Close',
    hint: 'Defaults loaded from Print Settings'
  }
};

export function PrintPreviewModal({
  isOpen,
  onClose,
  title,
  initialOverrides = null,
  /**
   * Render function receiving the active effective print prefs:
   * (effectivePrefs) => <PrintDocument {...effectivePrefs}>...</PrintDocument>
   */
  renderDocument
}) {
  const { language, direction } = useLanguage();
  const c = PREVIEW_COPY[language] || PREVIEW_COPY.fa;

  const [prefs, setPrefs] = useState(() => ({
    ...loadPrintPreferences(),
    ...(initialOverrides || {})
  }));
  const [isPrinting, setIsPrinting] = useState(false);

  // Refresh defaults every time modal opens
  useEffect(() => {
    if (!isOpen) return;
    setPrefs({
      ...loadPrintPreferences(),
      ...(initialOverrides || {})
    });
  }, [isOpen, initialOverrides]);

  const updatePref = useCallback((key, value) => {
    setPrefs((prev) => ({ ...prev, [key]: value }));
  }, []);

  const handleTriggerPrint = useCallback(() => {
    setIsPrinting(true);
    const cleanupPageRule = applyDynamicPageRule(prefs.paperSize, prefs.orientation);
    document.body.classList.add('is-printing-karsync');

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      document.body.classList.remove('is-printing-karsync');
      cleanupPageRule();
      setIsPrinting(false);
    };

    const onAfterPrint = () => {
      window.removeEventListener('afterprint', onAfterPrint);
      cleanup();
    };
    window.addEventListener('afterprint', onAfterPrint);

    // Wait 2 animation frames so the print portal paints completely before print dialog opens
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        try {
          window.print();
        } finally {
          // Fallback cleanup in case browser doesn't fire afterprint reliably
          window.setTimeout(() => {
            window.removeEventListener('afterprint', onAfterPrint);
            cleanup();
          }, 1500);
        }
      });
    });
  }, [prefs.paperSize, prefs.orientation]);

  if (!isOpen) return null;

  const dims = getPaperDimensionsMm(prefs.paperSize, prefs.orientation);
  const documentNode = typeof renderDocument === 'function' ? renderDocument(prefs) : null;

  const toolbarContent = (
    <div className="px-4 sm:px-6 py-2.5 border-t border-white/50 dark:border-white/10 bg-white/30 dark:bg-slate-950/35 flex flex-wrap items-center gap-2">
      {/* Paper Size: A4 / A5 */}
      <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-200/70 dark:bg-white/[0.08] border border-white/70 dark:border-white/10">
        {['A4', 'A5'].map((size) => {
          const active = prefs.paperSize === size;
          return (
            <button
              key={size}
              type="button"
              onClick={() => updatePref('paperSize', size)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold transition-all cursor-pointer flex items-center gap-1 ${
                active
                  ? 'bg-white dark:bg-slate-800 text-sky-600 dark:text-sky-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <FileText className="w-3 h-3" />
              <span>{size}</span>
            </button>
          );
        })}
      </div>

      {/* Orientation: Portrait / Landscape */}
      <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-200/70 dark:bg-white/[0.08] border border-white/70 dark:border-white/10">
        {[
          { id: 'portrait', label: c.portrait, Icon: RectangleVertical },
          { id: 'landscape', label: c.landscape, Icon: RectangleHorizontal }
        ].map(({ id, label, Icon }) => {
          const active = prefs.orientation === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => updatePref('orientation', id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1 ${
                active
                  ? 'bg-white dark:bg-slate-800 text-sky-600 dark:text-sky-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* Color Mode: Editorial / Grayscale */}
      <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-200/70 dark:bg-white/[0.08] border border-white/70 dark:border-white/10">
        {[
          { id: 'editorial', label: c.editorial, Icon: Palette },
          { id: 'grayscale', label: c.grayscale, Icon: Contrast }
        ].map(({ id, label, Icon }) => {
          const active = prefs.colorMode === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => updatePref('colorMode', id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1 ${
                active
                  ? 'bg-white dark:bg-slate-800 text-sky-600 dark:text-sky-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="whitespace-nowrap">{label}</span>
            </button>
          );
        })}
      </div>

      {/* Visibility Toggles */}
      <div className="flex flex-wrap items-center gap-1.5 ms-auto">
        {[
          { key: 'showLogo', label: c.logo, Icon: Image },
          { key: 'showQr', label: c.qr, Icon: QrCode },
          { key: 'showSignatures', label: c.signatures, Icon: PenTool },
          { key: 'showFooter', label: c.footer, Icon: AlignJustify }
        ].map(({ key, label, Icon }) => {
          const on = Boolean(prefs[key]);
          return (
            <button
              key={key}
              type="button"
              onClick={() => updatePref(key, !on)}
              className={`px-2 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer flex items-center gap-1 ${
                on
                  ? 'bg-sky-500/15 border-sky-400/40 text-sky-700 dark:text-sky-300'
                  : 'bg-white/40 dark:bg-white/[0.04] border-slate-200/70 dark:border-white/10 text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-3 h-3" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );

  const footerContent = (
    <div className="flex flex-wrap items-center justify-between gap-2 w-full">
      <div className="text-[11px] text-slate-600 dark:text-slate-300/80 flex items-center gap-2">
        <span className="font-mono font-bold px-2 py-0.5 rounded-lg bg-slate-200/60 dark:bg-white/10 text-slate-700 dark:text-slate-200">
          {prefs.paperSize} • {prefs.orientation === 'landscape' ? c.landscape : c.portrait}
        </span>
        <span className="hidden sm:inline">{c.hint}</span>
      </div>

      <div className="flex items-center gap-2 ms-auto">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 rounded-xl text-xs font-bold bg-white/70 hover:bg-white dark:bg-white/10 dark:hover:bg-white/15 border border-white/80 dark:border-white/15 text-slate-700 dark:text-slate-200 transition-all cursor-pointer"
        >
          {c.cancel}
        </button>
        <button
          type="button"
          onClick={handleTriggerPrint}
          className="px-4 py-2 rounded-xl text-xs font-black bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-600 hover:to-blue-700 text-white shadow-md shadow-sky-500/25 flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
        >
          <Printer className="w-4 h-4" />
          <span>{c.printNow}</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <LiquidGlassModal
        isOpen={isOpen}
        onClose={onClose}
        dir={direction}
        size="xl"
        accent="sky"
        zIndexClass="z-[120]"
        icon={Printer}
        title={title || c.title}
        subtitle={c.subtitle}
        headerBelow={toolbarContent}
        footer={footerContent}
        shellClassName="h-[92dvh] sm:h-[90dvh]"
        bodyClassName="overflow-auto bg-slate-200/65 dark:bg-slate-950/65 p-3 sm:p-6"
      >
        {/* Scaled white paper preview */}
        <div
          className="mx-auto shadow-xl shadow-slate-900/15 ring-1 ring-slate-300/80 dark:ring-slate-700 bg-white rounded-sm overflow-hidden transition-all duration-200"
          style={{
            width: '100%',
            maxWidth: `${dims.width}mm`
          }}
        >
          {documentNode}
        </div>
      </LiquidGlassModal>

      {/* Isolated print-only portal rendered directly inside body while printing */}
      {isPrinting && createPortal(
        <div id="karsync-print-portal" className="karsync-print-portal">
          {documentNode}
        </div>,
        document.body
      )}
    </>
  );
}
