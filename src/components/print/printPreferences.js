/**
 * KarSync Unified Print Preferences & Dynamic @page Engine
 * Single source of truth for user-configurable default print settings.
 */

import { saveUserPreferencePatch } from '../../services/userPreferencesSync';

export const PRINT_PREFS_KEY = 'karsync_print_preferences';
export const PRINT_PREFS_EVENT = 'karsync-print-prefs-updated';

export const DEFAULT_PRINT_PREFS = {
  /** 'A4' | 'A5' */
  paperSize: 'A4',
  /** 'portrait' | 'landscape' */
  orientation: 'portrait',
  /** 'editorial' (ink-friendly minimal color for inflow/outflow & accent bar) | 'grayscale' (pure B&W) */
  colorMode: 'editorial',
  showLogo: true,
  showQr: true,
  showSignatures: true,
  showFooter: true
};

/**
 * Dynamic signature box presets per form/document type.
 */
export const SIGNATURE_PRESETS = {
  voucher: {
    fa: ['تهیه‌کننده / حسابدار', 'تاییدکننده / مدیریت', 'تحویل‌گیرنده'],
    ku: ['ئامادەکار / حیسابدار', 'پەسەندکار / بەڕێوەبەر', 'وەرگر'],
    en: ['Prepared By', 'Approved By', 'Received By']
  },
  receipt: {
    fa: ['پرداخت‌کننده', 'تحویل‌گیرنده'],
    ku: ['پارەدەر', 'وەرگر'],
    en: ['Paid By', 'Received By']
  },
  cheque: {
    fa: ['صادرکننده', 'تایید مدیریت', 'تحویل‌گیرنده چک'],
    ku: ['دەرکەر', 'پەسەندکردنی بەڕێوەبەر', 'وەرگری چەک'],
    en: ['Issued By', 'Authorized By', 'Cheque Recipient']
  },
  contract: {
    fa: ['کارفرما / نماینده', 'پیمانکار / استادکار', 'شاهد / ناظر'],
    ku: ['خاوەنکار / نوێنەر', 'بەڵێندەر / وەستاکار', 'شایەت / سەرپەرشتیار'],
    en: ['Client / Owner', 'Contractor', 'Witness / Supervisor']
  },
  report: {
    fa: ['تهیه‌کننده گزارش', 'بررسی و تایید مدیریت'],
    ku: ['ئامادەکاری ڕاپۆرت', 'پێداچوونەوە و پەسەندکردن'],
    en: ['Prepared By', 'Reviewed & Approved By']
  }
};

export function normalizePrintPreferences(raw = {}) {
  const paperSize = raw.paperSize === 'A5' ? 'A5' : 'A4';
  const orientation = raw.orientation === 'landscape' ? 'landscape' : 'portrait';
  const colorMode = raw.colorMode === 'grayscale' ? 'grayscale' : 'editorial';

  return {
    paperSize,
    orientation,
    colorMode,
    showLogo: raw.showLogo !== false,
    showQr: raw.showQr !== false,
    showSignatures: raw.showSignatures !== false,
    showFooter: raw.showFooter !== false
  };
}

export function loadPrintPreferences() {
  if (typeof window === 'undefined') return { ...DEFAULT_PRINT_PREFS };
  try {
    const raw = window.localStorage.getItem(PRINT_PREFS_KEY);
    if (!raw) return { ...DEFAULT_PRINT_PREFS };
    return normalizePrintPreferences(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_PRINT_PREFS };
  }
}

export function savePrintPreferences(nextPrefs) {
  const normalized = normalizePrintPreferences(nextPrefs);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PRINT_PREFS_KEY, JSON.stringify(normalized));
      window.dispatchEvent(
        new CustomEvent(PRINT_PREFS_EVENT, { detail: normalized })
      );
      saveUserPreferencePatch({ printPrefs: normalized });
    } catch {
      // Ignore storage quota errors
    }
  }
  return normalized;
}

export function resetPrintPreferences() {
  return savePrintPreferences({ ...DEFAULT_PRINT_PREFS });
}

/**
 * Returns exact physical dimensions in millimeters for preview scaling.
 */
export function getPaperDimensionsMm(paperSize = 'A4', orientation = 'portrait') {
  const isA5 = paperSize === 'A5';
  const w = isA5 ? 148 : 210;
  const h = isA5 ? 210 : 297;
  return orientation === 'landscape' ? { width: h, height: w } : { width: w, height: h };
}

/**
 * Injects/removes a temporary <style id="karsync-dynamic-page-style"> defining @page size & margins
 * right before invoking window.print() so Chrome/Safari respect the user's A4/A5 & orientation choice.
 */
const PAGE_STYLE_ID = 'karsync-dynamic-page-style';

export function applyDynamicPageRule(paperSize = 'A4', orientation = 'portrait') {
  if (typeof document === 'undefined') return () => {};
  const existing = document.getElementById(PAGE_STYLE_ID);
  if (existing) existing.remove();

  const marginMm = paperSize === 'A5' ? '8mm' : '12mm';
  const styleEl = document.createElement('style');
  styleEl.id = PAGE_STYLE_ID;
  styleEl.media = 'print';
  styleEl.textContent = `
    @page {
      size: ${paperSize === 'A5' ? 'A5' : 'A4'} ${orientation === 'landscape' ? 'landscape' : 'portrait'};
      margin: ${marginMm};
    }
  `;
  document.head.appendChild(styleEl);

  return () => {
    const el = document.getElementById(PAGE_STYLE_ID);
    if (el) el.remove();
  };
}
