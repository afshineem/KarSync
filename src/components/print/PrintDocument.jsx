import React from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { SIGNATURE_PRESETS, getPaperDimensionsMm } from './printPreferences';
import { KarSyncLogo } from '../ui/KarSyncLogo';

/**
 * KarSync Unified Print Document Building Blocks
 * Ink-friendly Editorial layout with optional pure Grayscale mode.
 */

const PRINT_LABELS = {
  fa: {
    docNumber: 'شماره سند',
    printDate: 'تاریخ چاپ',
    issuer: 'صادرکننده',
    systemFooter: 'سامانه جامع مدیریت کارگاه و حسابداری KarSync',
    printedAt: 'زمان صدور',
    pageHint: 'صفحه {n}',
    signaturePlace: 'مهر و امضاء'
  },
  ku: {
    docNumber: 'ژمارەی بەڵگە',
    printDate: 'بەرواری چاپ',
    issuer: 'دەرکەر',
    systemFooter: 'سیستەمی گشتگیری بەڕێوەبردنی کارگە و حیسابداری KarSync',
    printedAt: 'کاتی دەرکردن',
    pageHint: 'لاپەڕەی {n}',
    signaturePlace: 'مۆر و واژۆ'
  },
  en: {
    docNumber: 'Document No.',
    printDate: 'Print Date',
    issuer: 'Issued By',
    systemFooter: 'KarSync Workshop & Accounting Management System',
    printedAt: 'Issued At',
    pageHint: 'Page {n}',
    signaturePlace: 'Stamp & Signature'
  }
};

function getPrintCopy(language = 'fa') {
  return PRINT_LABELS[language] || PRINT_LABELS.fa;
}

export function PrintDocument({
  language = 'fa',
  dir,
  paperSize = 'A4',
  orientation = 'portrait',
  colorMode = 'editorial',
  className = '',
  children
}) {
  const resolvedDir = dir || (language === 'en' ? 'ltr' : 'rtl');
  const isGrayscale = colorMode === 'grayscale';
  const isCompact = paperSize === 'A5';
  const dims = getPaperDimensionsMm(paperSize, orientation);

  return (
    <article
      dir={resolvedDir}
      data-paper-size={paperSize}
      data-orientation={orientation}
      data-color-mode={colorMode}
      style={{
        width: '100%',
        maxWidth: `${dims.width}mm`,
        minHeight: 'auto'
      }}
      className={`ks-print-sheet bg-white text-slate-900 mx-auto flex flex-col justify-between ${
        isGrayscale ? 'ks-print-grayscale' : 'ks-print-editorial'
      } ${isCompact ? 'p-4 text-[11px]' : 'p-6 sm:p-7 text-xs'} ${className}`}
    >
      {children}
    </article>
  );
}

export function PrintHeader({
  language = 'fa',
  companyName = 'KarSync',
  projectName = '',
  title = '',
  subtitle = '',
  docNumber = '',
  dateText = '',
  issuerName = '',
  qrValue = '',
  showLogo = true,
  showQr = true,
  colorMode = 'editorial',
  paperSize = 'A4',
  compact = false
}) {
  const c = getPrintCopy(language);
  const isGrayscale = colorMode === 'grayscale';
  const isA5 = paperSize === 'A5' || compact;

  const brandBlock = (
    <div className="flex items-center gap-2.5 min-w-0">
      {showLogo && (
        <div className="shrink-0 flex items-center justify-center">
          <KarSyncLogo
            size={isA5 ? 34 : 42}
            variant={isGrayscale ? 'mono' : 'color'}
          />
        </div>
      )}
      <div className="min-w-0">
        {companyName === 'KarSync' ? (
          <div
            dir="ltr"
            className={`font-black leading-tight truncate text-start ${
              isA5 ? 'text-sm' : 'text-base'
            }`}
          >
            <span className="text-[#0F1E36]">Kar</span>
            <span className={isGrayscale ? 'text-slate-600' : 'text-[#0D9488]'}>Sync</span>
          </div>
        ) : (
          <div
            className={`font-black text-slate-900 leading-tight truncate ${
              isA5 ? 'text-xs' : 'text-sm'
            }`}
          >
            {companyName || 'KarSync'}
          </div>
        )}
        {projectName && (
          <div className="text-[10.5px] text-slate-600 mt-0.5 truncate">
            {projectName}
          </div>
        )}
      </div>
    </div>
  );

  const metaBlock = (
    <div className="flex items-start justify-end gap-2.5 min-w-0">
      <div className="text-[10px] leading-relaxed text-slate-700 space-y-0.5 text-end">
        {docNumber && (
          <div className="whitespace-nowrap">
            <span className="text-slate-500">{c.docNumber}: </span>
            <span dir="ltr" className="font-mono font-bold text-slate-950">
              {docNumber}
            </span>
          </div>
        )}
        {dateText && (
          <div className="whitespace-nowrap">
            <span className="text-slate-500">{c.printDate}: </span>
            <span dir="ltr" className="font-mono font-semibold text-slate-900">
              {dateText}
            </span>
          </div>
        )}
        {issuerName && (
          <div className="truncate max-w-[140px]">
            <span className="text-slate-500">{c.issuer}: </span>
            <span className="font-semibold text-slate-900">{issuerName}</span>
          </div>
        )}
      </div>

      {showQr && qrValue && (
        <div className="p-1 rounded-lg border border-slate-200 bg-white shrink-0">
          <QRCodeSVG
            value={String(qrValue)}
            size={isA5 ? 36 : 46}
            level="M"
            fgColor="#0f172a"
            bgColor="#ffffff"
          />
        </div>
      )}
    </div>
  );

  const titleBlock = (
    <div className="text-center px-2 min-w-0">
      <h1
        className={`font-black text-slate-950 tracking-tight leading-snug ${
          isA5 ? 'text-sm' : 'text-base'
        }`}
      >
        {title}
      </h1>
      {subtitle && (
        <p className="text-[10.5px] text-slate-600 mt-0.5 leading-snug">
          {subtitle}
        </p>
      )}
    </div>
  );

  return (
    <header className="ks-print-header mb-4 pb-3 border-b border-slate-300">
      {/* Thin Ink-Friendly Accent Rule */}
      <div
        className={`h-[2.5px] w-full mb-3 rounded-full ${
          isGrayscale
            ? 'bg-slate-900'
            : 'bg-gradient-to-l from-slate-900 via-sky-700 to-slate-400'
        }`}
      />

      {isA5 ? (
        <div className="space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">{brandBlock}</div>
            <div className="shrink-0">{metaBlock}</div>
          </div>
          {(title || subtitle) && (
            <div className="pt-2 border-t border-dashed border-slate-200">
              {titleBlock}
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          {/* Start: Brand Logo + Organization / Project */}
          <div className="min-w-0 sm:flex-1">{brandBlock}</div>

          {/* Center: Official Form / Document Title */}
          <div className="sm:flex-[1.35] min-w-0">{titleBlock}</div>

          {/* End: Document Metadata + Optional QR */}
          <div className="sm:flex-1 min-w-0">{metaBlock}</div>
        </div>
      )}
    </header>
  );
}

export function PrintMetaGrid({ items = [], columns = 3 }) {
  const valid = items.filter((it) => it && (it.label || it.value !== undefined));
  if (valid.length === 0) return null;

  const colCls =
    columns === 2
      ? 'grid-cols-2'
      : columns === 4
      ? 'grid-cols-2 sm:grid-cols-4'
      : 'grid-cols-2 sm:grid-cols-3';

  return (
    <section
      className={`ks-print-keep-together grid ${colCls} gap-x-4 gap-y-2 mb-4 p-3 rounded-xl border border-slate-200 bg-slate-50/50`}
    >
      {valid.map((item, i) => (
        <div key={item.key || i} className="min-w-0">
          <div className="text-[9.5px] font-semibold text-slate-500 leading-tight">
            {item.label}
          </div>
          <div
            dir={item.dir || 'auto'}
            className={`text-[11px] font-bold text-slate-900 mt-0.5 truncate ${
              item.mono ? 'font-mono' : ''
            }`}
          >
            {item.value ?? '—'}
          </div>
        </div>
      ))}
    </section>
  );
}

export function PrintSummaryStrip({ items = [], colorMode = 'editorial' }) {
  if (!items || items.length === 0) return null;
  const isGrayscale = colorMode === 'grayscale';

  return (
    <section
      className="ks-print-keep-together grid gap-2 mb-4"
      style={{ gridTemplateColumns: `repeat(${Math.min(items.length, 4)}, minmax(0, 1fr))` }}
    >
      {items.map((item, idx) => {
        let valueCls = 'text-slate-950';
        if (!isGrayscale) {
          if (item.tone === 'inflow') valueCls = 'text-emerald-700';
          else if (item.tone === 'outflow') valueCls = 'text-rose-700';
          else if (item.tone === 'accent') valueCls = 'text-sky-800';
        }
        return (
          <div
            key={item.key || idx}
            className="px-3 py-2 rounded-xl border border-slate-300 bg-white"
          >
            <div className="text-[9.5px] font-semibold text-slate-500 truncate">
              {item.label}
            </div>
            <div className={`text-xs font-black mt-0.5 flex items-baseline gap-1 ${valueCls}`}>
              <span dir="ltr" className="font-mono whitespace-nowrap">
                {item.value}
              </span>
              {item.unit && (
                <span className="text-[9.5px] font-sans font-semibold text-slate-500">
                  {item.unit}
                </span>
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
}

export function PrintTable({
  columns = [],
  rows = [],
  colorMode = 'editorial',
  compact = false,
  emptyText = '—'
}) {
  const isGrayscale = colorMode === 'grayscale';
  const padCls = compact ? 'px-2 py-1.5 text-[10px]' : 'px-2.5 py-2 text-[10.5px]';

  return (
    <div className="w-full mb-4">
      <table className="ks-print-table w-full border-collapse border border-slate-300 text-slate-900">
        <thead>
          <tr className="bg-slate-100 border-b border-slate-400">
            {columns.map((col, idx) => (
              <th
                key={col.key || idx}
                style={{ width: col.width }}
                className={`${padCls} font-bold text-slate-800 border-e border-slate-300 last:border-e-0 whitespace-nowrap ${
                  col.align === 'end'
                    ? 'text-end'
                    : col.align === 'center'
                    ? 'text-center'
                    : 'text-start'
                }`}
              >
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={columns.length || 1}
                className="px-3 py-5 text-center text-slate-500 text-xs"
              >
                {emptyText}
              </td>
            </tr>
          ) : (
            rows.map((row, rIdx) => (
              <tr
                key={row.id || rIdx}
                className={`border-b border-slate-200 ${
                  rIdx % 2 === 1 ? 'bg-slate-50/60' : 'bg-white'
                }`}
              >
                {columns.map((col, cIdx) => {
                  const rawCell = row[col.key];
                  let toneCls = '';
                  if (!isGrayscale && col.toneKey && row[col.toneKey]) {
                    const t = row[col.toneKey];
                    if (t === 'inflow') toneCls = 'text-emerald-700 font-bold';
                    else if (t === 'outflow') toneCls = 'text-rose-700 font-bold';
                  } else if (!isGrayscale && col.tone) {
                    if (col.tone === 'inflow') toneCls = 'text-emerald-700 font-bold';
                    else if (col.tone === 'outflow') toneCls = 'text-rose-700 font-bold';
                  }
                  return (
                    <td
                      key={col.key || cIdx}
                      dir={col.dir || (col.mono ? 'ltr' : 'auto')}
                      className={`${padCls} border-e border-slate-200 last:border-e-0 ${
                        col.mono ? 'font-mono' : ''
                      } ${
                        col.align === 'end'
                          ? 'text-end'
                          : col.align === 'center'
                          ? 'text-center'
                          : 'text-start'
                      } ${toneCls}`}
                    >
                      {rawCell ?? '—'}
                    </td>
                  );
                })}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

export function PrintSignatures({
  language = 'fa',
  preset = 'voucher',
  roles = null,
  showSignatures = true
}) {
  if (!showSignatures) return null;
  const c = getPrintCopy(language);
  const presetObj = SIGNATURE_PRESETS[preset] || SIGNATURE_PRESETS.voucher;
  const labels = Array.isArray(roles) && roles.length > 0
    ? roles
    : presetObj[language] || presetObj.fa;

  return (
    <section
      className="ks-print-keep-together mt-6 pt-3 grid gap-3"
      style={{ gridTemplateColumns: `repeat(${labels.length}, minmax(0, 1fr))` }}
    >
      {labels.map((roleLabel, idx) => (
        <div
          key={idx}
          className="border border-slate-300 rounded-xl px-3 pt-2.5 pb-8 text-center bg-white flex flex-col justify-between"
        >
          <div className="text-[10px] font-bold text-slate-800">
            {roleLabel}
          </div>
          <div className="mt-5 pt-1 border-t border-dashed border-slate-300 text-[9px] text-slate-400">
            {c.signaturePlace}
          </div>
        </div>
      ))}
    </section>
  );
}

export function PrintFooter({
  language = 'fa',
  printedAtText = '',
  showFooter = true,
  extraNote = ''
}) {
  if (!showFooter) return null;
  const c = getPrintCopy(language);

  return (
    <footer className="ks-print-footer ks-print-keep-together mt-5 pt-2 border-t border-slate-300 flex items-center justify-between gap-2 text-[9.5px] text-slate-500">
      <div className="truncate font-medium">
        {c.systemFooter}
        {extraNote ? ` • ${extraNote}` : ''}
      </div>
      <div className="flex items-center gap-3 shrink-0 font-mono" dir="ltr">
        {printedAtText && (
          <span>
            {printedAtText}
          </span>
        )}
        <span className="ks-print-page-counter" />
      </div>
    </footer>
  );
}
