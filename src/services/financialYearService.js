import { db, generateFinancialYearId } from '../db/db';
import {
  pushAllFinancialYearsToCloud,
  pushAllTreasuryIncomesToCloud,
  pushAllExpensesToCloud,
  pushPaymentsLive,
  pushAllAccountTransfersToCloud
} from './realtimeSync';
import { logAuditAction } from './auditLogger';
import { promoteVoucherToPermanent } from './voucherNumberService';
import { calculateProfitAndLoss } from './profitAndLossService';
import { calculateWorkerFinancials } from '../utils/settlementCalculations';
import { roundCurrency } from '../utils/formatters';

export const WORKSPACE_FY_SCOPE = '__workspace__';
export const SELECTED_FY_STORAGE_KEY = 'karsync_selected_financial_year_id';

let ensureDefaultFyPromise = null;
let cleanupDuplicatesPromise = null;

function getActiveLanguage() {
  try {
    const lang = localStorage.getItem('workshop_lang') || localStorage.getItem('karsync_language');
    if (lang === 'ku' || lang === 'en') return lang;
  } catch (_) {}
  return 'fa';
}

function getPreferredCalendar() {
  try {
    const cal = localStorage.getItem('karsync_calendar_type');
    if (cal === 'jalali' || cal === 'gregorian') return cal;
    return getActiveLanguage() === 'fa' ? 'jalali' : 'gregorian';
  } catch (_) {
    return 'gregorian';
  }
}

function localized(fa, ku, en) {
  const lang = getActiveLanguage();
  if (lang === 'ku') return ku;
  if (lang === 'en') return en;
  return fa;
}

/**
 * Standard Astronomical Jalali to Gregorian converter
 */
export function jalaliToGregorian(jy, jm, jd) {
  jy = Number(jy);
  jm = Number(jm);
  jd = Number(jd);
  let gy = jy <= 979 ? 621 : 1600;
  jy -= jy <= 979 ? 0 : 979;
  let days =
    365 * jy +
    Math.floor(jy / 33) * 8 +
    Math.floor(((jy % 33) + 3) / 4) +
    78 +
    jd +
    (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  gy += 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * Math.floor(--days / 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let gd = days + 1;
  const sal_a = [
    0,
    31,
    (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0 ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31
  ];
  let gm = 0;
  for (gm = 0; gm < 13 && gd > sal_a[gm]; gm++) gd -= sal_a[gm];
  return {
    gy,
    gm,
    gd,
    dateString: `${gy}-${String(gm).padStart(2, '0')}-${String(gd).padStart(2, '0')}`
  };
}

/**
 * Standard Astronomical Gregorian to Jalali converter
 */
export function gregorianToJalali(gy, gm, gd) {
  gy = Number(gy);
  gm = Number(gm);
  gd = Number(gd);
  const g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  let jy = gy <= 1600 ? 0 : 979;
  gy -= gy <= 1600 ? 621 : 1600;
  let gy2 = gm > 2 ? gy + 1 : gy;
  let days =
    365 * gy +
    Math.floor((gy2 + 3) / 4) -
    Math.floor((gy2 + 99) / 100) +
    Math.floor((gy2 + 399) / 400) -
    80 +
    gd +
    g_d_m[gm - 1];
  jy += 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    jy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let jm = days < 186 ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30);
  let jd = 1 + (days < 186 ? days % 31 : (days - 186) % 30);
  return {
    jy,
    jm,
    jd,
    dateString: `${jy}/${String(jm).padStart(2, '0')}/${String(jd).padStart(2, '0')}`
  };
}

/**
 * Formats an ISO YYYY-MM-DD date string for display in either gregorian or jalali calendar.
 */
export function formatIsoDateForCalendar(isoDate, calendarType = 'gregorian') {
  if (!isoDate || typeof isoDate !== 'string') return '';
  const clean = isoDate.slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return clean;
  if (calendarType === 'jalali') {
    const j = gregorianToJalali(parts[0], parts[1], parts[2]);
    return j.dateString;
  }
  return `${parts[0]}/${parts[1]}/${parts[2]}`;
}

/**
 * Returns localized display title for a financial year record.
 */
export function getFinancialYearDisplayTitle(fy, language = getActiveLanguage()) {
  if (!fy) return '';
  if (language === 'ku') return fy.title_ku || fy.title || fy.code || '';
  if (language === 'en') return fy.title_en || fy.title || fy.code || '';
  return fy.title || fy.title_en || fy.code || '';
}

/**
 * Generates standard quick preset for a full 12-month financial year.
 */
export function getPresetFinancialYear(year, calendarType = 'gregorian') {
  const y = Number(year);
  if (calendarType === 'jalali') {
    const isLeap = [1, 5, 9, 13, 17, 22, 26, 30].includes(y % 33);
    const lastDay = isLeap ? 30 : 29;
    const startG = jalaliToGregorian(y, 1, 1);
    const endG = jalaliToGregorian(y, 12, lastDay);
    return {
      code: String(y),
      title: `سال مالی ${y}`,
      title_ku: `ساڵی دارایی ${y}`,
      title_en: `Fiscal Year ${y}`,
      calendarType: 'jalali',
      startDate: startG.dateString,
      endDate: endG.dateString,
      startDisplay: `${y}/01/01`,
      endDisplay: `${y}/12/${lastDay}`
    };
  }
  return {
    code: String(y),
    title: `سال مالی ${y}`,
    title_ku: `ساڵی دارایی ${y}`,
    title_en: `Fiscal Year ${y}`,
    calendarType: 'gregorian',
    startDate: `${y}-01-01`,
    endDate: `${y}-12-31`,
    startDisplay: `${y}/01/01`,
    endDisplay: `${y}/12/31`
  };
}

/**
 * Adds N days to an ISO YYYY-MM-DD date string safely in UTC.
 */
function addDaysIso(isoDate, days) {
  const [y, m, d] = String(isoDate).slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

/**
 * Builds the next consecutive fiscal year preset immediately following `existingYear`.
 */
export function buildNextConsecutivePreset(existingYear) {
  if (!existingYear) {
    const cal = getPreferredCalendar();
    const now = new Date();
    const num = cal === 'jalali' ? gregorianToJalali(now.getFullYear(), now.getMonth() + 1, now.getDate()).jy : now.getFullYear();
    return getPresetFinancialYear(num, cal);
  }

  const cal = existingYear.calendarType || 'gregorian';
  // Detect standard full calendar year vs custom range
  const isStandardStart =
    (cal === 'gregorian' && existingYear.startDate?.endsWith('-01-01') && existingYear.endDate?.endsWith('-12-31')) ||
    (cal === 'jalali' && existingYear.startDisplay?.endsWith('/01/01') && (existingYear.endDisplay?.endsWith('/12/29') || existingYear.endDisplay?.endsWith('/12/30')));

  if (isStandardStart) {
    const match = String(existingYear.code || existingYear.startDisplay || existingYear.startDate || '').match(/(\d{4})/);
    const currentNum = match ? Number(match[1]) : new Date().getFullYear();
    return getPresetFinancialYear(currentNum + 1, cal);
  }

  // Custom period: start the day after existingYear.endDate with the same duration
  const [sy, sm, sd] = existingYear.startDate.slice(0, 10).split('-').map(Number);
  const [ey, em, ed] = existingYear.endDate.slice(0, 10).split('-').map(Number);
  const durationDays = Math.max(
    1,
    Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / (1000 * 60 * 60 * 24))
  );
  const nextStart = addDaysIso(existingYear.endDate, 1);
  const nextEnd = addDaysIso(nextStart, durationDays);
  const startDisp = formatIsoDateForCalendar(nextStart, cal);
  const endDisp = formatIsoDateForCalendar(nextEnd, cal);
  const codeMatch = startDisp.match(/(\d{4})/);
  const code = codeMatch ? codeMatch[1] : nextStart.slice(0, 4);

  return {
    code,
    title: `دوره مالی ${code}`,
    title_ku: `خولی دارایی ${code}`,
    title_en: `Fiscal Period ${code}`,
    calendarType: cal,
    startDate: nextStart,
    endDate: nextEnd,
    startDisplay: startDisp,
    endDisplay: endDisp
  };
}

function getShortYearCode(fy) {
  const code = String(fy?.code || fy?.startDate?.slice(0, 4) || new Date().getFullYear());
  return code.length >= 4 ? code.slice(-2) : code;
}

/**
 * Pure deterministic deduplication of financial year records.
 * Keeps closed years, snapshot-bearing years, default years, and earliest records first,
 * dropping duplicate/overlapping open records and ensuring a single active default.
 */
export function deduplicateFinancialYears(years = []) {
  const active = (Array.isArray(years) ? years : []).filter((y) => y && y.id && !y.deletedAt);
  if (active.length <= 1) {
    return active.sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''));
  }

  const prioritySorted = [...active].sort((a, b) => {
    const aClosed = a.status === 'closed' ? 1 : 0;
    const bClosed = b.status === 'closed' ? 1 : 0;
    if (aClosed !== bClosed) return bClosed - aClosed;

    const aHasSnap = a.closingSnapshot || a.openingSnapshot ? 1 : 0;
    const bHasSnap = b.closingSnapshot || b.openingSnapshot ? 1 : 0;
    if (aHasSnap !== bHasSnap) return bHasSnap - aHasSnap;

    const aDef = a.isDefault ? 1 : 0;
    const bDef = b.isDefault ? 1 : 0;
    if (aDef !== bDef) return bDef - aDef;

    return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
  });

  const kept = [];
  const seenKeys = new Set();

  for (const fy of prioritySorted) {
    const s = String(fy.startDate || '').slice(0, 10);
    const e = String(fy.endDate || '').slice(0, 10);
    const exactKey = s && e ? `${s}_${e}` : `${fy.code || ''}_${fy.calendarType || ''}`;

    const isExactDup = seenKeys.has(exactKey);
    const overlapsKept =
      s &&
      e &&
      kept.some((k) => {
        const ks = String(k.startDate || '').slice(0, 10);
        const ke = String(k.endDate || '').slice(0, 10);
        return ks && ke && !(e < ks || s > ke);
      });

    if ((isExactDup || overlapsKept) && fy.status !== 'closed') {
      continue;
    }

    seenKeys.add(exactKey);
    kept.push(fy);
  }

  // Ensure at most one default year in the returned list
  let defaultAssigned = false;
  const normalized = kept.map((fy) => {
    if (fy.isDefault && fy.status !== 'closed' && !defaultAssigned) {
      defaultAssigned = true;
      return fy;
    }
    if (fy.isDefault && (defaultAssigned || fy.status === 'closed')) {
      return { ...fy, isDefault: false };
    }
    return fy;
  });

  if (!defaultAssigned && normalized.length > 0) {
    const targetIdx = normalized.findIndex((y) => y.status !== 'closed');
    const idx = targetIdx >= 0 ? targetIdx : 0;
    normalized[idx] = { ...normalized[idx], isDefault: true };
  }

  return normalized.sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''));
}

/**
 * Self-healing cleanup: removes duplicate/overlapping open financial years from Dexie
 * and pushes the cleaned canonical list to Supabase if any change was needed.
 */
export async function cleanupDuplicateFinancialYears() {
  if (!db.financialYears) return [];
  if (cleanupDuplicatesPromise) return cleanupDuplicatesPromise;

  cleanupDuplicatesPromise = (async () => {
    try {
      const all = await db.financialYears.toArray();
      const active = all.filter((y) => y && y.id && !y.deletedAt);
      if (active.length === 0) return [];

      const deduped = deduplicateFinancialYears(active);
      const keptMap = new Map(deduped.map((y) => [y.id, y]));
      const idsToDelete = active.filter((y) => !keptMap.has(y.id)).map((y) => y.id);

      let defaultChanged = false;
      const updatesToApply = [];
      for (const orig of active) {
        const next = keptMap.get(orig.id);
        if (next && Boolean(orig.isDefault) !== Boolean(next.isDefault)) {
          defaultChanged = true;
          updatesToApply.push(next);
        }
      }

      if (idsToDelete.length > 0 || defaultChanged) {
        const now = new Date().toISOString();
        await db.transaction('rw', db.financialYears, async () => {
          for (const delId of idsToDelete) {
            await db.financialYears.delete(delId);
          }
          for (const upd of updatesToApply) {
            await db.financialYears.update(upd.id, { isDefault: Boolean(upd.isDefault), updatedAt: now });
          }
        });

        // If selected FY in localStorage pointed to a deleted duplicate, redirect to canonical year
        try {
          const selectedId = localStorage.getItem(SELECTED_FY_STORAGE_KEY);
          if (selectedId && idsToDelete.includes(selectedId)) {
            const fallback = deduped.find((y) => y.isDefault && y.status !== 'closed') || deduped[0];
            if (fallback) {
              localStorage.setItem(SELECTED_FY_STORAGE_KEY, fallback.id);
            }
          }
        } catch (_) {}

        await pushAllFinancialYearsToCloud();
      }

      return deduped;
    } finally {
      cleanupDuplicatesPromise = null;
    }
  })();

  return cleanupDuplicatesPromise;
}

/**
 * Fetch all workspace-wide financial years (Pure read-only safe for useLiveQuery)
 */
export async function getFinancialYears() {
  if (!db.financialYears) return [];
  const all = await db.financialYears.toArray();
  return deduplicateFinancialYears(all);
}

/**
 * Get the active default financial year for the workspace
 */
export async function getActiveFinancialYear() {
  const list = await getFinancialYears();
  if (list.length === 0) return null;
  const defaultOpen = list.find((y) => y.isDefault && y.status !== 'closed');
  if (defaultOpen) return defaultOpen;
  const openYear = list.find((y) => y.status !== 'closed');
  if (openYear) return openYear;
  const anyDefault = list.find((y) => y.isDefault);
  return anyDefault || list[0];
}

/**
 * Find the fiscal year covering a given ISO date string (YYYY-MM-DD)
 */
export async function findFinancialYearForDate(dateStr) {
  if (!dateStr) return null;
  const clean = String(dateStr).slice(0, 10);
  const list = await getFinancialYears();
  return list.find((y) => y.startDate && y.endDate && clean >= y.startDate && clean <= y.endDate) || null;
}

/**
 * Seed a SINGLE initial financial year if none exist (Concurrency-safe; also cleans any legacy duplicates).
 */
export async function ensureDefaultFinancialYears(preferredCalendar = null) {
  if (!db.financialYears) return [];
  if (ensureDefaultFyPromise) return ensureDefaultFyPromise;

  ensureDefaultFyPromise = (async () => {
    try {
      const cleaned = await cleanupDuplicateFinancialYears();
      if (cleaned.length > 0) return cleaned;

      const cal = preferredCalendar === 'jalali' || preferredCalendar === 'gregorian' ? preferredCalendar : getPreferredCalendar();
      const now = new Date();
      const currentGYear = now.getFullYear();
      const currentJ = gregorianToJalali(currentGYear, now.getMonth() + 1, now.getDate());
      const preset = getPresetFinancialYear(cal === 'jalali' ? currentJ.jy : currentGYear, cal);
      const nowIso = now.toISOString();

      const initialRecord = {
        id: generateFinancialYearId(),
        workspaceId: WORKSPACE_FY_SCOPE,
        projectId: WORKSPACE_FY_SCOPE,
        code: preset.code,
        title: preset.title,
        title_ku: preset.title_ku,
        title_en: preset.title_en,
        calendarType: cal,
        startDate: preset.startDate,
        endDate: preset.endDate,
        startDisplay: preset.startDisplay,
        endDisplay: preset.endDisplay,
        status: 'open',
        isDefault: true,
        previousYearId: null,
        description:
          cal === 'jalali'
            ? 'سال مالی جاری فضای کاری (تقویم هجری شمسی)'
            : 'سال مالی جاری فضای کاری (تقویم میلادی)',
        deletedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso
      };

      let created = false;
      await db.transaction('rw', db.financialYears, async () => {
        const currentAll = (await db.financialYears.toArray()).filter((y) => !y.deletedAt);
        if (currentAll.length === 0) {
          await db.financialYears.put(initialRecord);
          created = true;
        }
      });

      if (created) {
        pushAllFinancialYearsToCloud().catch(() => {});
        return [initialRecord];
      }
      return await getFinancialYears();
    } finally {
      ensureDefaultFyPromise = null;
    }
  })();

  return ensureDefaultFyPromise;
}

/**
 * Validates that [startDate, endDate] does NOT overlap with any other fiscal year
 */
export async function validateNonOverlappingRange(startDate, endDate, excludeId = null) {
  const s = String(startDate || '').slice(0, 10);
  const e = String(endDate || '').slice(0, 10);
  if (!s || !e) {
    throw new Error(
      localized(
        'تاریخ شروع و پایان سال مالی الزامی است.',
        'بەرواری دەستپێک و کۆتایی ساڵی دارایی پێویستە.',
        'Start date and end date are required.'
      )
    );
  }
  if (e < s) {
    throw new Error(
      localized(
        'تاریخ پایان سال مالی نمی‌تواند قبل از تاریخ شروع باشد.',
        'بەرواری کۆتایی ناتوانێت پێش بەرواری دەستپێک بێت.',
        'End date cannot be earlier than start date.'
      )
    );
  }

  const list = await getFinancialYears();
  for (const fy of list) {
    if (excludeId && fy.id === excludeId) continue;
    if (!fy.startDate || !fy.endDate) continue;
    const overlaps = !(e < fy.startDate || s > fy.endDate);
    if (overlaps) {
      const conflictTitle = getFinancialYearDisplayTitle(fy);
      throw new Error(
        localized(
          `بازه تاریخی انتخاب‌شده با «${conflictTitle}» (${fy.startDisplay} تا ${fy.endDisplay}) همپوشانی دارد. سال‌های مالی نباید همپوشانی داشته باشند.`,
          `ماوەی هەڵبژێردراو لەگەڵ «${conflictTitle}» (${fy.startDisplay} تا ${fy.endDisplay}) تێکەڵ دەبێت. ساڵە داراییەکان نابێت تێکەڵ بن.`,
          `Selected date range overlaps with "${conflictTitle}" (${fy.startDisplay} to ${fy.endDisplay}). Fiscal years cannot overlap.`
        )
      );
    }
  }
  return true;
}

/**
 * Create a new Workspace-wide Financial Year (with non-overlap guard & automatic carry-over link if preceded by a closed year)
 */
export async function createFinancialYear(data = {}) {
  if (!db.financialYears) throw new Error('Financial years store not available');

  const {
    title,
    title_ku,
    title_en,
    code,
    calendarType = getPreferredCalendar(),
    startDate,
    endDate,
    startDisplay,
    endDisplay,
    description = '',
    isDefault = false,
    previousYearId = null,
    openingSnapshot = null,
    openingVoucherNo = null
  } = data;

  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) {
    throw new Error(
      localized('عنوان سال مالی الزامی است.', 'ناونیشانی ساڵی دارایی پێویستە.', 'Fiscal year title is required.')
    );
  }

  const cleanStart = String(startDate || '').slice(0, 10);
  const cleanEnd = String(endDate || '').slice(0, 10);
  await validateNonOverlappingRange(cleanStart, cleanEnd);

  const existingYears = await getFinancialYears();
  const now = new Date().toISOString();
  const id = generateFinancialYearId();

  // Find immediate chronological predecessor if not explicitly supplied
  let resolvedPrevId = previousYearId;
  let resolvedOpeningSnapshot = openingSnapshot;
  let resolvedOpeningVoucherNo = openingVoucherNo;

  const earlierYears = existingYears
    .filter((y) => y.endDate && y.endDate < cleanStart)
    .sort((a, b) => (b.endDate || '').localeCompare(a.endDate || ''));
  const immediatePrev = earlierYears[0] || null;

  if (!resolvedPrevId && immediatePrev) {
    resolvedPrevId = immediatePrev.id;
  }

  const derivedCode =
    String(code || '').trim() ||
    (String(startDisplay || cleanStart).match(/(\d{4})/)?.[1] || cleanStart.slice(0, 4));

  // If preceded by an already-closed year with a closingSnapshot, inherit opening balances & carry-overs automatically
  if (!resolvedOpeningSnapshot && immediatePrev?.status === 'closed' && immediatePrev?.closingSnapshot) {
    const cs = immediatePrev.closingSnapshot;
    const accOpeningMap = {};
    Object.entries(cs.accountClosingBalances || {}).forEach(([accId, info]) => {
      accOpeningMap[accId] = roundCurrency(Number(info?.balance ?? info) || 0);
    });
    resolvedOpeningSnapshot = {
      sourceYearId: immediatePrev.id,
      sourceYearTitle: immediatePrev.title,
      carriedAt: now,
      currency: cs.currency || 'IQD',
      accountOpeningBalances: accOpeningMap,
      accountOpeningDetails: cs.accountClosingBalances || {},
      retainedEarningsOpening: roundCurrency(Number(cs.retainedEarningsAfter) || 0),
      unsettledPayrollOpening: cs.unsettledPayrollCarryOver || null,
      unpaidExpensesOpening: cs.unpaidExpensesCarryOver || null,
      openLoansOpening: cs.openLoansCarryOver || {
        count: Number(cs.openLoansCount) || 0,
        totalRemaining: Number(cs.openLoansRemaining) || 0,
        items: Array.isArray(cs.openLoansItems) ? cs.openLoansItems : []
      },
      openChequesOpening: cs.openChequesCarryOver || {
        count: Number(cs.openChequesCount) || 0,
        totalAmount: Number(cs.openChequesAmount) || 0,
        items: Array.isArray(cs.openChequesItems) ? cs.openChequesItems : []
      },
      needsRecalc: false
    };
    const shortCode = derivedCode.length >= 4 ? derivedCode.slice(-2) : derivedCode;
    resolvedOpeningVoucherNo = `OP-${shortCode}-001`;
  }

  const shouldBeDefault = Boolean(isDefault) || existingYears.length === 0;
  if (shouldBeDefault) {
    for (const y of existingYears) {
      if (y.isDefault) {
        await db.financialYears.update(y.id, { isDefault: false, updatedAt: now });
      }
    }
  }

  const record = {
    id,
    workspaceId: WORKSPACE_FY_SCOPE,
    projectId: WORKSPACE_FY_SCOPE,
    code: derivedCode,
    title: cleanTitle,
    title_ku: String(title_ku || cleanTitle).trim(),
    title_en: String(title_en || cleanTitle).trim(),
    calendarType,
    startDate: cleanStart,
    endDate: cleanEnd,
    startDisplay: startDisplay || formatIsoDateForCalendar(cleanStart, calendarType),
    endDisplay: endDisplay || formatIsoDateForCalendar(cleanEnd, calendarType),
    status: 'open',
    isDefault: shouldBeDefault,
    previousYearId: resolvedPrevId || null,
    openingVoucherNo: resolvedOpeningVoucherNo || null,
    openingSnapshot: resolvedOpeningSnapshot || null,
    description: String(description || '').trim(),
    deletedAt: null,
    createdAt: now,
    updatedAt: now
  };

  await db.financialYears.put(record);
  await pushAllFinancialYearsToCloud();

  logAuditAction({
    action: 'CREATE_FINANCIAL_YEAR',
    entityType: 'financial_year',
    entityId: id,
    details: { title: record.title, startDate: cleanStart, endDate: cleanEnd, calendarType }
  }).catch(() => {});

  return record;
}

/**
 * Update an existing Financial Year (closed years cannot have their dates modified)
 */
export async function updateFinancialYear(id, updates = {}) {
  if (!db.financialYears) throw new Error('Financial years store not available');
  const existing = await db.financialYears.get(id);
  if (!existing) {
    throw new Error(localized('سال مالی یافت نشد.', 'ساڵی دارایی نەدۆزرایەوە.', 'Financial year not found.'));
  }

  const nextStart = updates.startDate ? String(updates.startDate).slice(0, 10) : existing.startDate;
  const nextEnd = updates.endDate ? String(updates.endDate).slice(0, 10) : existing.endDate;

  if (existing.status === 'closed' && (nextStart !== existing.startDate || nextEnd !== existing.endDate)) {
    throw new Error(
      localized(
        'امکان تغییر بازه تاریخی سال مالی بسته‌شده وجود ندارد.',
        'ناتوانرێت بەرواری ساڵی دارایی داخراو بگۆڕدرێت.',
        'Cannot modify date range of a closed financial year.'
      )
    );
  }

  if (nextStart !== existing.startDate || nextEnd !== existing.endDate) {
    await validateNonOverlappingRange(nextStart, nextEnd, id);
  }

  const now = new Date().toISOString();
  const safeUpdates = {
    ...updates,
    startDate: nextStart,
    endDate: nextEnd,
    workspaceId: WORKSPACE_FY_SCOPE,
    projectId: WORKSPACE_FY_SCOPE,
    updatedAt: now
  };

  if (updates.isDefault) {
    const all = await getFinancialYears();
    for (const y of all) {
      if (y.isDefault && y.id !== id) {
        await db.financialYears.update(y.id, { isDefault: false, updatedAt: now });
      }
    }
  }

  await db.financialYears.update(id, safeUpdates);
  await pushAllFinancialYearsToCloud();

  return { ...existing, ...safeUpdates };
}

/**
 * Set an active default financial year
 */
export async function setActiveFinancialYear(id) {
  if (!db.financialYears) throw new Error('Financial years store not available');
  const now = new Date().toISOString();
  const allYears = await getFinancialYears();

  for (const y of allYears) {
    const isTarget = y.id === id;
    if (Boolean(y.isDefault) !== isTarget) {
      await db.financialYears.update(y.id, { isDefault: isTarget, updatedAt: now });
    }
  }

  try {
    localStorage.setItem(SELECTED_FY_STORAGE_KEY, id);
  } catch (_) {}

  await pushAllFinancialYearsToCloud();
  return true;
}

/**
 * Returns true if a payment record is a standalone General Ledger accounting voucher.
 * Internal payroll-deduction loan repayment breakdown rows are netted inside the parent
 * settlement voucher and are intentionally hidden from the General Ledger.
 */
function isLedgerPaymentVoucher(p) {
  if (!p || p.deletedAt || p.status === 'deleted') return false;
  if (p.type === 'loan_repayment' && p.source !== 'direct_cash') return false;
  const isAdvance = p.type === 'advance' || p.type === 'Advance_Payment';
  const isBonus = p.type === 'bonus' || p.type === 'eid';
  const isLoan = p.type === 'loan' || p.type === 'loan_disbursement';
  const isDirectLoanRepayment = p.type === 'loan_repayment' && p.source === 'direct_cash';
  const isContractPayment = p.type === 'contract_settlement_payment';
  const isSettlement =
    p.type === 'settlement' ||
    p.type === 'Settlement' ||
    p.status === 'settled' ||
    p.settlement_status === 'settled' ||
    Boolean(p.isSettled);
  return isAdvance || isBonus || isLoan || isDirectLoanRepayment || isContractPayment || isSettlement;
}

/**
 * Helper to build an Opening Snapshot payload from a completed pre-close audit.
 */
function buildOpeningPayloadFromAudit(sourceYear, audit, nowIso, needsRecalc = false) {
  const openingBalancesMap = {};
  Object.entries(audit.accountClosingBalances || {}).forEach(([accId, info]) => {
    openingBalancesMap[accId] = roundCurrency(Number(info?.balance ?? info) || 0, audit.currency);
  });

  return {
    sourceYearId: sourceYear.id,
    sourceYearTitle: sourceYear.title,
    carriedAt: nowIso,
    currency: audit.currency,
    accountOpeningBalances: openingBalancesMap,
    accountOpeningDetails: audit.accountClosingBalances || {},
    retainedEarningsOpening: audit.retainedEarningsAfter,
    unsettledPayrollOpening: audit.unsettledPayrollCarryOver,
    unpaidExpensesOpening: audit.unpaidExpensesCarryOver,
    openLoansOpening: audit.openLoansCarryOver,
    openChequesOpening: audit.openChequesCarryOver,
    needsRecalc
  };
}

/**
 * Computes exact account balances across all workspace accounts up to a date boundary
 * (or within a specific fiscal year), plus pre-close audit metrics (drafts, cheques, loans,
 * unsettled worker payroll carry-over, unpaid expenses, and P&L).
 */
export async function getPreCloseAuditSummary(yearId) {
  if (!db.financialYears) throw new Error('Financial years store not available');
  const fy = await db.financialYears.get(yearId);
  if (!fy) {
    throw new Error(localized('سال مالی یافت نشد.', 'ساڵی دارایی نەدۆزرایەوە.', 'Financial year not found.'));
  }

  const [
    allAccounts,
    allIncomes,
    allExpenses,
    allPayments,
    allTransfers,
    allLoans,
    allCheques,
    allLogs,
    allWorkers,
    allProjects,
    allYears
  ] = await Promise.all([
    db.financialAccounts ? db.financialAccounts.toArray() : [],
    db.treasuryIncomes ? db.treasuryIncomes.toArray() : [],
    db.expenses ? db.expenses.toArray() : [],
    db.payments ? db.payments.toArray() : [],
    db.accountTransfers ? db.accountTransfers.toArray() : [],
    db.loans ? db.loans.toArray() : [],
    db.cheques ? db.cheques.toArray() : [],
    db.attendanceLogs ? db.attendanceLogs.toArray() : [],
    db.workers ? db.workers.toArray() : [],
    db.projects ? db.projects.toArray() : [],
    getFinancialYears()
  ]);

  const startDate = fy.startDate;
  const endDate = fy.endDate;
  const inPeriod = (d) => {
    if (!d) return false;
    const clean = String(d).slice(0, 10);
    return clean >= startDate && clean <= endDate;
  };
  const beforePeriod = (d) => {
    if (!d) return false;
    return String(d).slice(0, 10) < startDate;
  };
  const upToEndOfPeriod = (d) => {
    if (!d) return false;
    return String(d).slice(0, 10) <= endDate;
  };
  const isDraftDoc = (doc) =>
    doc &&
    !doc.deletedAt &&
    doc.status !== 'deleted' &&
    doc.status !== 'approved' &&
    doc.approval_status !== 'approved';

  const accounts = allAccounts.filter((a) => !a.deletedAt && a.status !== 'deleted' && a.isActive !== false);
  const incomes = allIncomes.filter((i) => !i.deletedAt && i.status !== 'deleted');
  const expenses = allExpenses.filter((e) => !e.deletedAt && e.status !== 'deleted');
  const paidExpenses = expenses.filter((e) => e.paymentStatus === 'paid' || !e.paymentStatus);
  const payments = allPayments.filter((p) => !p.deletedAt && p.status !== 'deleted');
  const ledgerPayments = payments.filter(isLedgerPaymentVoucher);
  const transfers = allTransfers.filter((t) => !t.deletedAt && t.status !== 'deleted');
  const loans = allLoans.filter((l) => !l.deletedAt && l.status !== 'deleted');
  const cheques = allCheques.filter((c) => !c.deletedAt && c.status !== 'deleted');
  const logs = allLogs.filter((l) => !l.deletedAt);
  const workers = allWorkers.filter((w) => !w.deletedAt);

  const defaultProject = allProjects.find((p) => !p.deletedAt);
  const currency = defaultProject?.base_currency || defaultProject?.currency || 'IQD';

  // 1. Period slices
  const periodIncomes = incomes.filter((i) => inPeriod(i.date || i.createdAt));
  const periodExpenses = expenses.filter((e) => inPeriod(e.expenseDate || e.date || e.createdAt));
  const periodPaidExpenses = paidExpenses.filter((e) => inPeriod(e.expenseDate || e.date || e.createdAt));
  const periodPayments = ledgerPayments.filter((p) => inPeriod(p.date || p.createdAt));
  const periodTransfers = transfers.filter((t) => inPeriod(t.date || t.createdAt));
  const periodLogs = logs.filter((l) => inPeriod(l.date));

  // 2. Draft document audit inside this fiscal year (Strictly matches General Ledger vouchers!)
  // Note: `db.loans` is a loan contract register (status: active/settled), NOT a ledger voucher table.
  // Its actual accounting disbursement voucher is audited in `periodPayments` (type: 'loan').
  // Internal `payroll_deduction` loan repayment sub-records are excluded via `isLedgerPaymentVoucher`.
  const draftIncomes = periodIncomes.filter(isDraftDoc);
  const draftExpenses = periodExpenses.filter(isDraftDoc);
  const draftPayments = periodPayments.filter(isDraftDoc);
  const draftTransfers = periodTransfers.filter(isDraftDoc);
  const draftCount =
    draftIncomes.length +
    draftExpenses.length +
    draftPayments.length +
    draftTransfers.length;

  const draftItems = [
    ...draftIncomes.map((d) => ({
      id: d.id,
      tableName: 'treasuryIncomes',
      voucherNumber: d.voucherNumber || '—',
      date: String(d.date || d.createdAt || '').slice(0, 10),
      title: d.title || localized('واریزی / تنخواه', 'داهات / تەنخواه', 'Treasury Income'),
      amount: Number(d.amount) || 0
    })),
    ...draftExpenses.map((d) => ({
      id: d.id,
      tableName: 'expenses',
      voucherNumber: d.voucherNumber || '—',
      date: String(d.expenseDate || d.date || d.createdAt || '').slice(0, 10),
      title: d.title || localized('هزینه کارگاه', 'خەرجی کارگە', 'Workshop Expense'),
      amount: Number(d.amount ?? d.totalAmount) || 0
    })),
    ...draftPayments.map((d) => ({
      id: d.id,
      tableName: 'payments',
      voucherNumber: d.voucherNumber || '—',
      date: String(d.date || d.createdAt || '').slice(0, 10),
      title: d.workerName || d.notes || localized('پرداختی پرسنل', 'پارەدانی کارمەند', 'Personnel Payment'),
      amount: Number(d.amount) || 0
    })),
    ...draftTransfers.map((d) => ({
      id: d.id,
      tableName: 'accountTransfers',
      voucherNumber: d.voucherNumber || '—',
      date: String(d.date || d.createdAt || '').slice(0, 10),
      title: `${d.fromAccountName || ''} → ${d.toAccountName || ''}`.trim() || localized('انتقال وجه', 'گواستنەوە', 'Account Transfer'),
      amount: Number(d.amount) || 0
    }))
  ].sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  // 3. Account balances calculation (Opening + Period Inflow - Period Outflow)
  // Fully aligned with `useAccounting.js` fallback logic (bank vs cash default account).
  const defaultCash = accounts.find((a) => a.type === 'cash' && a.isDefault) || accounts.find((a) => a.type === 'cash') || null;
  const defaultBank = accounts.find((a) => a.type === 'bank' && a.isDefault) || accounts.find((a) => a.type === 'bank') || null;
  const defaultAccount = accounts.find((a) => a.isDefault) || accounts[0] || null;
  const defaultCashId = defaultCash?.id ? String(defaultCash.id) : null;
  const defaultBankId = defaultBank?.id ? String(defaultBank.id) : null;
  const defaultAccId = defaultAccount?.id ? String(defaultAccount.id) : null;
  const snapshotOpenings = fy.openingSnapshot?.accountOpeningBalances || null;

  const accountMap = new Map();
  accounts.forEach((acc) => {
    const key = String(acc.id);
    const hasSnap = snapshotOpenings && Object.prototype.hasOwnProperty.call(snapshotOpenings, acc.id);
    accountMap.set(key, {
      accountId: acc.id,
      name: acc.name,
      type: acc.type || 'cash',
      projectId: acc.projectId,
      isGlobal: Boolean(acc.isGlobal),
      openingBalance: hasSnap ? Number(snapshotOpenings[acc.id]) || 0 : Number(acc.initialBalance) || 0,
      hasSnapshotOpening: Boolean(hasSnap),
      priorNet: 0,
      periodInflow: 0,
      periodOutflow: 0,
      balance: 0
    });
  });

  const resolveAcc = (accId, preferredType = null) => {
    if (accId && accountMap.has(String(accId))) return accountMap.get(String(accId));
    if (preferredType === 'bank' && defaultBankId && accountMap.has(defaultBankId)) return accountMap.get(defaultBankId);
    if (preferredType === 'cash' && defaultCashId && accountMap.has(defaultCashId)) return accountMap.get(defaultCashId);
    if (defaultAccId && accountMap.has(defaultAccId)) return accountMap.get(defaultAccId);
    return null;
  };

  const applyTxToAccount = (accId, amount, isInflow, dateVal, preferredType = null) => {
    const entry = resolveAcc(accId, preferredType);
    if (!entry) return;
    const amt = Number(amount) || 0;
    if (amt <= 0) return;
    if (beforePeriod(dateVal)) {
      if (!entry.hasSnapshotOpening) {
        entry.priorNet += isInflow ? amt : -amt;
      }
    } else if (inPeriod(dateVal)) {
      if (isInflow) entry.periodInflow += amt;
      else entry.periodOutflow += amt;
    }
  };

  incomes.forEach((inc) =>
    applyTxToAccount(inc.accountId, inc.amount, true, inc.date || inc.createdAt, inc.accountType === 'bank' ? 'bank' : 'cash')
  );
  ledgerPayments.forEach((p) => {
    const pref = p.paymentMethod === 'bank' || p.accountType === 'bank' ? 'bank' : 'cash';
    if (p.type === 'loan_repayment') {
      if (p.source === 'direct_cash') {
        applyTxToAccount(p.accountId, p.amount, true, p.date || p.createdAt, pref);
      }
      return;
    }
    applyTxToAccount(p.accountId, p.amount, false, p.date || p.createdAt, pref);
  });
  paidExpenses.forEach((e) => {
    const amt = Number(e.amount ?? e.totalAmount) || 0;
    const pref = e.paymentMethod === 'bank' || e.accountType === 'bank' ? 'bank' : 'cash';
    applyTxToAccount(e.accountId, amt, false, e.expenseDate || e.date || e.createdAt, pref);
  });
  transfers.forEach((t) => {
    const amt = Number(t.amount) || 0;
    const dt = t.date || t.createdAt;
    if (t.fromAccountId) applyTxToAccount(t.fromAccountId, amt, false, dt, t.fromAccountType || null);
    if (t.toAccountId) applyTxToAccount(t.toAccountId, amt, true, dt, t.toAccountType || null);
  });

  const accountClosingBalances = {};
  let totalCashAndBank = 0;
  const accountRows = [];

  accountMap.forEach((entry) => {
    const effectiveOpening = roundCurrency(entry.openingBalance + entry.priorNet, currency);
    const closingBal = roundCurrency(effectiveOpening + entry.periodInflow - entry.periodOutflow, currency);
    entry.openingBalance = effectiveOpening;
    entry.balance = closingBal;
    totalCashAndBank += closingBal;
    accountClosingBalances[entry.accountId] = {
      accountId: entry.accountId,
      name: entry.name,
      type: entry.type,
      openingBalance: effectiveOpening,
      periodInflow: roundCurrency(entry.periodInflow, currency),
      periodOutflow: roundCurrency(entry.periodOutflow, currency),
      balance: closingBal
    };
    accountRows.push(accountClosingBalances[entry.accountId]);
  });

  // 4. Period Profit & Loss calculation
  const pnl = calculateProfitAndLoss({
    incomes: periodIncomes,
    expenses: periodPaidExpenses,
    payments: periodPayments,
    attendanceLogs: periodLogs,
    workers,
    currency,
    basis: 'realized'
  });

  const totalIncome = roundCurrency(Number(pnl?.revenue?.total) || 0, currency);
  const totalExpense = roundCurrency(
    (Number(pnl?.directCosts?.total) || 0) +
      (Number(pnl?.overhead?.total) || 0) +
      (Number(pnl?.deductions?.total) || 0),
    currency
  );
  const rawNetProfit = pnl?.netProfit !== undefined && pnl?.netProfit !== null && !Number.isNaN(Number(pnl.netProfit))
    ? Number(pnl.netProfit)
    : totalIncome - totalExpense;
  const netProfitLoss = roundCurrency(rawNetProfit, currency);

  // Retained Earnings continuity from previous year
  const prevYear = fy.previousYearId
    ? allYears.find((y) => y.id === fy.previousYearId)
    : allYears
        .filter((y) => y.endDate && y.endDate < startDate)
        .sort((a, b) => (b.endDate || '').localeCompare(a.endDate || ''))[0] || null;

  const rawRetainedBefore =
    fy.openingSnapshot?.retainedEarningsOpening ??
    prevYear?.closingSnapshot?.retainedEarningsAfter ??
    0;
  const retainedEarningsBefore = roundCurrency(Number(rawRetainedBefore) || 0, currency);
  const retainedEarningsAfter = roundCurrency(retainedEarningsBefore + netProfitLoss, currency);

  // 5. Unsettled Work Logs & Personnel Payroll Carry-Over as of `endDate`
  // Point-in-time accurate: if a log was settled by a payment dated AFTER `endDate` (in the next fiscal year),
  // it was still unsettled at the end of THIS fiscal year and belongs in the carry-over opening balance.
  const postPeriodPaymentIds = new Set(
    payments
      .filter((p) => {
        const dt = String(p.date || p.createdAt || '').slice(0, 10);
        return dt && dt > endDate;
      })
      .map((p) => String(p.id))
  );

  const logsAsOfEnd = logs
    .filter((l) => upToEndOfPeriod(l.date))
    .map((l) =>
      l.settlementReceiptId && postPeriodPaymentIds.has(String(l.settlementReceiptId))
        ? { ...l, isSettled: false, settlementReceiptId: null }
        : l
    );

  const paymentsAsOfEnd = payments
    .filter((p) => upToEndOfPeriod(p.date || p.createdAt))
    .map((p) =>
      p.settlementReceiptId && postPeriodPaymentIds.has(String(p.settlementReceiptId))
        ? { ...p, isSettled: false, settlementReceiptId: null }
        : p
    );

  const loansAsOfEnd = loans.filter((l) => upToEndOfPeriod(l.date || l.createdAt));

  const unsettledWorkerItems = [];
  let totalUnsettledLogsCount = 0;
  let totalUnsettledEffectiveDays = 0;
  let totalUnsettledGrossWages = 0;
  let totalUnsettledOpenAdvances = 0;
  let totalUnsettledNetPayable = 0;
  let totalUnsettledNetReceivable = 0;

  workers.forEach((worker) => {
    const fin = calculateWorkerFinancials(worker, logsAsOfEnd, paymentsAsOfEnd, currency, loansAsOfEnd);
    if (!fin) return;

    const logsCount = fin.unsettledLogs.length;
    const grossWages = roundCurrency(Number(fin.unsettledGross) || 0, currency);
    const openAdvances = roundCurrency(Number(fin.unsettledAdvances) || 0, currency);
    const netDue = roundCurrency(Number(fin.netBalanceDue) || 0, currency);

    if (logsCount === 0 && openAdvances === 0 && Math.abs(netDue) < 0.001) {
      return;
    }

    const sortedUnsettled = [...fin.unsettledLogs].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const firstLogDate = sortedUnsettled[0]?.date || null;
    const lastLogDate = sortedUnsettled[sortedUnsettled.length - 1]?.date || null;

    totalUnsettledLogsCount += logsCount;
    totalUnsettledEffectiveDays += Number(fin.effectiveDays) || 0;
    totalUnsettledGrossWages += grossWages;
    totalUnsettledOpenAdvances += openAdvances;
    if (netDue > 0) totalUnsettledNetPayable += netDue;
    else if (netDue < 0) totalUnsettledNetReceivable += Math.abs(netDue);

    unsettledWorkerItems.push({
      workerId: worker.id,
      workerName: worker.name || '',
      role: worker.role || '',
      projectId: worker.projectId || null,
      logsCount,
      effectiveDays: Number(fin.effectiveDays) || 0,
      otHours: Number(fin.otHours) || 0,
      grossWages,
      openAdvances,
      netDue,
      firstLogDate,
      lastLogDate
    });
  });

  unsettledWorkerItems.sort((a, b) => {
    const diff = Math.abs(b.netDue) - Math.abs(a.netDue);
    if (Math.abs(diff) > 0.001) return diff;
    return b.logsCount - a.logsCount;
  });

  const unsettledPayrollCarryOver = {
    workersCount: unsettledWorkerItems.length,
    totalLogsCount: totalUnsettledLogsCount,
    totalEffectiveDays: Math.round(totalUnsettledEffectiveDays * 100) / 100,
    totalGrossWages: roundCurrency(totalUnsettledGrossWages, currency),
    totalOpenAdvances: roundCurrency(totalUnsettledOpenAdvances, currency),
    totalNetPayable: roundCurrency(totalUnsettledNetPayable, currency),
    totalNetReceivable: roundCurrency(totalUnsettledNetReceivable, currency),
    netBalance: roundCurrency(totalUnsettledGrossWages - totalUnsettledOpenAdvances, currency),
    asOfDate: endDate,
    items: unsettledWorkerItems
  };

  // 6. Unpaid / Partially Paid Workshop Expenses & Contract Settlements Carry-Over
  const unpaidExpensesItems = [];
  let unpaidExpensesRemaining = 0;
  expenses.forEach((e) => {
    const dt = String(e.expenseDate || e.date || e.createdAt || '').slice(0, 10);
    if (!upToEndOfPeriod(dt)) return;
    if (e.paymentStatus !== 'unpaid' && e.paymentStatus !== 'partial') return;
    const totalAmt = Number(e.amount ?? e.totalAmount) || 0;
    const paidAmt = Number(e.paidAmount) || 0;
    const rem = roundCurrency(
      e.remainingAmount !== undefined && e.remainingAmount !== null
        ? Number(e.remainingAmount) || 0
        : Math.max(0, totalAmt - paidAmt),
      currency
    );
    if (rem <= 0.001) return;
    unpaidExpensesRemaining += rem;
    unpaidExpensesItems.push({
      id: e.id,
      title: e.title || '',
      vendorName: e.counterpartyName || e.vendorName || e.personName || '',
      date: dt,
      totalAmount: roundCurrency(totalAmt, currency),
      paidAmount: roundCurrency(paidAmt, currency),
      remainingAmount: rem,
      isContractSettlement: Boolean(e.isContractSettlement || e.contractId)
    });
  });

  const unpaidExpensesCarryOver = {
    count: unpaidExpensesItems.length,
    totalRemaining: roundCurrency(unpaidExpensesRemaining, currency),
    items: unpaidExpensesItems
  };

  // 7. Open Cheques & Open Staff Loans summary (Fixed remainingBalance lookup!)
  const todayIso = new Date().toISOString().slice(0, 10);
  const openCheques = cheques.filter((c) => {
    const st = String(c.status || '').toLowerCase();
    return st !== 'cleared' && st !== 'cashed' && st !== 'cancelled' && st !== 'void' && st !== 'returned';
  });
  const overdueCheques = openCheques.filter(
    (c) => c.dueDate && String(c.dueDate).slice(0, 10) <= endDate && String(c.dueDate).slice(0, 10) < todayIso
  );
  const openChequesAmount = roundCurrency(openCheques.reduce((s, c) => s + (Number(c.amount) || 0), 0), currency);
  const openChequesItems = openCheques.map((c) => ({
    id: c.id,
    chequeNumber: c.chequeNumber || c.serialNumber || '',
    type: c.type || 'outward',
    amount: roundCurrency(Number(c.amount) || 0, currency),
    dueDate: c.dueDate ? String(c.dueDate).slice(0, 10) : null,
    counterpartyName: c.counterpartyName || c.payeeName || c.drawerName || '',
    status: c.status || 'issued'
  }));
  const openChequesCarryOver = {
    count: openCheques.length,
    overdueCount: overdueCheques.length,
    totalAmount: openChequesAmount,
    items: openChequesItems
  };

  const getLoanRemaining = (l) =>
    Number(l.remainingBalance ?? l.remainingAmount ?? l.totalRepayable ?? l.principalAmount ?? l.amount) || 0;

  const openLoans = loans.filter((l) => {
    const st = String(l.status || '').toLowerCase();
    const rem = getLoanRemaining(l);
    return st !== 'settled' && st !== 'paid' && st !== 'cancelled' && rem > 0.001;
  });
  const openLoansRemaining = roundCurrency(
    openLoans.reduce((s, l) => s + getLoanRemaining(l), 0),
    currency
  );
  const openLoansItems = openLoans.map((l) => ({
    id: l.id,
    workerId: l.workerId || null,
    workerName: l.workerName || '',
    principalAmount: roundCurrency(Number(l.principalAmount ?? l.amount) || 0, currency),
    remainingBalance: roundCurrency(getLoanRemaining(l), currency),
    monthlyInstallment: roundCurrency(Number(l.monthlyInstallment) || 0, currency),
    remainingMonths: Number(l.remainingMonths) || 0,
    date: String(l.date || l.createdAt || '').slice(0, 10)
  }));
  const openLoansCarryOver = {
    count: openLoans.length,
    totalRemaining: openLoansRemaining,
    items: openLoansItems
  };

  const totalPeriodTransactions =
    periodIncomes.length +
    periodExpenses.length +
    periodPayments.length +
    periodTransfers.length;

  return {
    financialYear: fy,
    currency,
    totalPeriodTransactions,
    draftCount,
    draftItems,
    draftBreakdown: {
      incomes: draftIncomes.length,
      expenses: draftExpenses.length,
      payments: draftPayments.length,
      transfers: draftTransfers.length
    },
    accountRows,
    accountClosingBalances,
    totalCashAndBank: roundCurrency(totalCashAndBank, currency),
    totalIncome,
    totalExpense,
    netProfitLoss,
    retainedEarningsBefore,
    retainedEarningsAfter,
    unsettledPayrollCarryOver,
    unpaidExpensesCarryOver,
    openChequesCount: openCheques.length,
    overdueChequesCount: overdueCheques.length,
    openChequesAmount,
    openChequesCarryOver,
    openLoansCount: openLoans.length,
    openLoansRemaining,
    openLoansCarryOver
  };
}

/**
 * Bulk-approves all real draft accounting vouchers inside a given Fiscal Year's date range.
 * Promotes each draft voucher number (T-YYMMNNN -> YYMMNNN) cleanly and syncs to cloud.
 * Never mutates `db.loans` lifecycle status (`active`/`settled`) and handles internal
 * payroll-deduction loan repayment sub-records silently.
 */
export async function approveAllDraftsInFinancialYear(yearId, currentUser = null) {
  const fy = await db.financialYears.get(yearId);
  if (!fy) throw new Error('Financial year not found');

  const now = new Date().toISOString();
  const approverName = currentUser?.full_name || currentUser?.name || currentUser?.username || 'Admin';
  const approverId = currentUser?.id || currentUser?.userId || 'admin';
  const inPeriod = (d) => {
    if (!d) return false;
    const clean = String(d).slice(0, 10);
    return clean >= fy.startDate && clean <= fy.endDate;
  };
  const isDraft = (doc) =>
    doc &&
    !doc.deletedAt &&
    doc.status !== 'deleted' &&
    doc.status !== 'approved' &&
    doc.approval_status !== 'approved';

  let approvedCount = 0;
  let incomesChanged = false;
  let expensesChanged = false;
  let paymentsChanged = false;
  let transfersChanged = false;

  const promoteTable = async (table, dateField = 'date', filterFn = null) => {
    if (!table) return false;
    const rows = (await table.toArray()).filter(
      (r) => isDraft(r) && inPeriod(r[dateField] || r.createdAt) && (!filterFn || filterFn(r))
    );
    let touched = false;
    for (const row of rows) {
      const docDate = row[dateField] || row.createdAt || now.slice(0, 10);
      const permanentVoucher = await promoteVoucherToPermanent(row.voucherNumber, docDate);
      await table.update(row.id, {
        status: 'approved',
        approval_status: 'approved',
        voucherNumber: permanentVoucher,
        approvedAt: now,
        approvedBy: approverName,
        approvedById: approverId,
        approved_at: now,
        approved_by: approverId,
        approved_by_name: approverName,
        financialYearId: row.financialYearId || fy.id,
        updatedAt: now
      });
      approvedCount++;
      touched = true;
    }
    return touched;
  };

  incomesChanged = await promoteTable(db.treasuryIncomes, 'date');
  expensesChanged = await promoteTable(db.expenses, 'expenseDate');
  paymentsChanged = await promoteTable(db.payments, 'date', isLedgerPaymentVoucher);
  transfersChanged = await promoteTable(db.accountTransfers, 'date');

  // Silently align internal payroll-deduction loan repayment sub-records inside the period
  // so they stay consistent with their approved parent settlement vouchers without burning voucher numbers.
  if (db.payments) {
    const internalSubRows = (await db.payments.toArray()).filter(
      (p) =>
        isDraft(p) &&
        p.type === 'loan_repayment' &&
        p.source !== 'direct_cash' &&
        inPeriod(p.date || p.createdAt)
    );
    for (const sub of internalSubRows) {
      await db.payments.update(sub.id, {
        status: 'approved',
        approval_status: 'approved',
        approvedAt: now,
        approvedBy: approverName,
        approvedById: approverId,
        financialYearId: sub.financialYearId || fy.id,
        updatedAt: now
      });
      paymentsChanged = true;
    }
  }

  // Push all modified tables to cloud so realtime sync never reverts them back to draft
  const pushJobs = [];
  if (incomesChanged) pushJobs.push(pushAllTreasuryIncomesToCloud());
  if (expensesChanged) pushJobs.push(pushAllExpensesToCloud());
  if (paymentsChanged) pushJobs.push(pushPaymentsLive());
  if (transfersChanged) pushJobs.push(pushAllAccountTransfersToCloud());
  if (pushJobs.length > 0) {
    await Promise.allSettled(pushJobs);
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('karsync:accounting-sync'));
    if (incomesChanged) window.dispatchEvent(new CustomEvent('workshop-incomes-sync'));
    if (expensesChanged) window.dispatchEvent(new CustomEvent('workshop-expenses-sync'));
    if (paymentsChanged) window.dispatchEvent(new CustomEvent('workshop-payments-sync'));
    if (transfersChanged) window.dispatchEvent(new CustomEvent('workshop-transfers-sync'));
  }

  logAuditAction({
    action: 'BULK_APPROVE_FY_DRAFTS',
    entityType: 'financial_year',
    entityId: fy.id,
    details: { title: fy.title, approvedCount, approvedBy: approverName }
  }).catch(() => {});

  return { approvedCount };
}

/**
 * Close a Financial Year permanently, generate Closing Snapshot (CL-...),
 * and carry forward Opening Balances (OP-...) — including cash/bank accounts,
 * retained earnings, unsettled worker payroll logs, unpaid invoices, open loans,
 * and open cheques — to the next consecutive Financial Year.
 */
export async function closeFinancialYear(id, options = {}) {
  if (!db.financialYears) throw new Error('Financial years store not available');
  // Ensure no duplicate open years exist before closing
  await cleanupDuplicateFinancialYears();

  const existing = await db.financialYears.get(id);
  if (!existing) {
    throw new Error(localized('سال مالی یافت نشد.', 'ساڵی دارایی نەدۆزرایەوە.', 'Financial year not found.'));
  }

  if (existing.status === 'closed') {
    throw new Error(
      localized('این سال مالی قبلاً بسته شده است.', 'ئەم ساڵە داراییە پێشتر داخراوە.', 'This financial year is already closed.')
    );
  }

  const {
    closingNotes = '',
    closedBy = 'مدیر مالی',
    initializeNextYear = true,
    allowDraftOverride = false
  } = options;

  const audit = await getPreCloseAuditSummary(id);
  if (audit.draftCount > 0 && !allowDraftOverride) {
    throw new Error(
      localized(
        `پیش از بستن سال مالی باید ${audit.draftCount} سند موقت تاییدنشده تعیین تکلیف شوند.`,
        `پێش داخستنی ساڵی دارایی پێویستە ${audit.draftCount} بەڵگەی کاتی پەسەند بکرێن.`,
        `${audit.draftCount} unapproved draft voucher(s) must be approved before closing this financial year.`
      )
    );
  }

  const now = new Date().toISOString();
  const shortCode = getShortYearCode(existing);
  const closingVoucherNo = `CL-${shortCode}-001`;

  const closingSnapshot = {
    generatedAt: now,
    currency: audit.currency,
    accountClosingBalances: audit.accountClosingBalances,
    totalCashAndBank: audit.totalCashAndBank,
    totalIncome: audit.totalIncome,
    totalExpense: audit.totalExpense,
    netProfitLoss: audit.netProfitLoss,
    retainedEarningsBefore: audit.retainedEarningsBefore,
    retainedEarningsAfter: audit.retainedEarningsAfter,
    unsettledPayrollCarryOver: audit.unsettledPayrollCarryOver,
    unpaidExpensesCarryOver: audit.unpaidExpensesCarryOver,
    openChequesCount: audit.openChequesCount,
    openChequesAmount: audit.openChequesAmount,
    openChequesCarryOver: audit.openChequesCarryOver,
    openLoansCount: audit.openLoansCount,
    openLoansRemaining: audit.openLoansRemaining,
    openLoansCarryOver: audit.openLoansCarryOver
  };

  await db.financialYears.update(id, {
    status: 'closed',
    closedAt: now,
    closedBy,
    closingNotes: String(closingNotes || '').trim(),
    closingVoucherNo,
    closingSnapshot,
    isDefault: false,
    updatedAt: now
  });

  // Check if a consecutive next fiscal year already exists
  const allYears = await getFinancialYears();
  const existingNextYear =
    allYears
      .filter((y) => y.id !== id && y.startDate && y.startDate > existing.endDate)
      .sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''))[0] || null;

  let nextYearRecord = null;
  const openingPayload = buildOpeningPayloadFromAudit(existing, audit, now, false);

  if (existingNextYear) {
    const nextShort = getShortYearCode(existingNextYear);
    const openingVoucherNo = existingNextYear.openingVoucherNo || `OP-${nextShort}-001`;
    // Clear any other default flags before activating next year
    if (existingNextYear.status !== 'closed') {
      for (const y of allYears) {
        if (y.isDefault && y.id !== existingNextYear.id) {
          await db.financialYears.update(y.id, { isDefault: false, updatedAt: now });
        }
      }
    }
    await db.financialYears.update(existingNextYear.id, {
      previousYearId: id,
      openingVoucherNo,
      openingSnapshot: openingPayload,
      isDefault: existingNextYear.status !== 'closed',
      updatedAt: now
    });
    nextYearRecord = await db.financialYears.get(existingNextYear.id);
    if (nextYearRecord?.isDefault) {
      try {
        localStorage.setItem(SELECTED_FY_STORAGE_KEY, nextYearRecord.id);
      } catch (_) {}
    }
  } else if (initializeNextYear) {
    const preset = buildNextConsecutivePreset(existing);
    const nextShort = preset.code.length >= 4 ? preset.code.slice(-2) : preset.code;
    nextYearRecord = await createFinancialYear({
      code: preset.code,
      title: preset.title,
      title_ku: preset.title_ku,
      title_en: preset.title_en,
      calendarType: preset.calendarType,
      startDate: preset.startDate,
      endDate: preset.endDate,
      startDisplay: preset.startDisplay,
      endDisplay: preset.endDisplay,
      previousYearId: id,
      openingVoucherNo: `OP-${nextShort}-001`,
      openingSnapshot: openingPayload,
      description: localized(
        `سال مالی جدید با انتقال خودکار مانده افتتاحیه، نقدینگی و کارکردهای تسویه‌نشده از ${existing.title}`,
        `ساڵی دارایی نوێ بە گواستنەوەی خۆکاری باڵانسی سەرەتایی و کارکردە پاکتاونەکراوەکان لە ${existing.title}`,
        `New fiscal year initialized with carried-forward opening balances and unsettled payroll from ${existing.title}`
      ),
      isDefault: true
    });
    try {
      localStorage.setItem(SELECTED_FY_STORAGE_KEY, nextYearRecord.id);
    } catch (_) {}
  }

  await pushAllFinancialYearsToCloud();

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('workshop-financial-years-sync'));
    window.dispatchEvent(new CustomEvent('karsync:accounting-sync'));
    if (nextYearRecord?.id) {
      window.dispatchEvent(new CustomEvent('karsync:fy-selection-changed', { detail: { id: nextYearRecord.id } }));
    }
  }

  logAuditAction({
    action: 'CLOSE_FINANCIAL_YEAR',
    entityType: 'financial_year',
    entityId: id,
    details: {
      title: existing.title,
      closingVoucherNo,
      netProfitLoss: audit.netProfitLoss,
      totalCashAndBank: audit.totalCashAndBank,
      unsettledWorkersCarried: audit.unsettledPayrollCarryOver.workersCount,
      unsettledNetPayableCarried: audit.unsettledPayrollCarryOver.totalNetPayable,
      nextYearId: nextYearRecord?.id || null,
      closedBy,
      closingNotes
    }
  }).catch(() => {});

  return { closedYearId: id, closingVoucherNo, closingSnapshot, nextYear: nextYearRecord };
}

/**
 * Reopen a previously closed Financial Year (Admin-only controlled action with mandatory reason & Audit Log).
 * Automatically flags any successor year whose opening balances were inherited from this year (`needsRecalc: true`).
 */
export async function reopenFinancialYear(id, options = {}) {
  if (!db.financialYears) throw new Error('Financial years store not available');
  const existing = await db.financialYears.get(id);
  if (!existing) {
    throw new Error(localized('سال مالی یافت نشد.', 'ساڵی دارایی نەدۆزرایەوە.', 'Financial year not found.'));
  }

  const { reason = '', reopenedBy = 'Admin', isAdmin = true } = options;
  if (!isAdmin) {
    throw new Error(
      localized(
        'فقط مدیر اصلی سیستم (Admin) مجاز به بازگشایی سال مالی بسته‌شده است.',
        'تەنها بەڕێوەبەری سەرەکی (Admin) دەتوانێت ساڵی دارایی داخراو بکاتەوە.',
        'Only a workspace Administrator can reopen a closed financial year.'
      )
    );
  }

  const cleanReason = String(reason || '').trim();
  if (!cleanReason) {
    throw new Error(
      localized(
        'ثبت دلیل بازگشایی سال مالی جهت ذخیره در تاریخچه حسابرسی الزامی است.',
        'تۆمارکردنی هۆکاری کردنەوەی ساڵی دارایی پێویستە.',
        'A reason is required to reopen a closed financial year for audit compliance.'
      )
    );
  }

  const now = new Date().toISOString();
  const prevHistory = Array.isArray(existing.reopenHistory) ? existing.reopenHistory : [];
  const nextHistory = [
    ...prevHistory,
    { reopenedAt: now, reopenedBy, reason: cleanReason }
  ];

  await db.financialYears.update(id, {
    status: 'open',
    reopenedAt: now,
    reopenedBy,
    reopenNotes: cleanReason,
    reopenHistory: nextHistory,
    updatedAt: now
  });

  // Flag any successor year that inherited openingSnapshot from this reopened year
  const allYears = await getFinancialYears();
  for (const y of allYears) {
    if (y.openingSnapshot?.sourceYearId === id || y.previousYearId === id) {
      if (y.openingSnapshot) {
        await db.financialYears.update(y.id, {
          openingSnapshot: {
            ...y.openingSnapshot,
            needsRecalc: true
          },
          updatedAt: now
        });
      }
    }
  }

  await pushAllFinancialYearsToCloud();

  logAuditAction({
    action: 'REOPEN_FINANCIAL_YEAR',
    entityType: 'financial_year',
    entityId: id,
    details: { title: existing.title, reopenedBy, reason: cleanReason }
  }).catch(() => {});

  return { id, status: 'open' };
}

/**
 * Recalculates and refreshes openingSnapshot for a fiscal year whose predecessor was reopened/modified.
 */
export async function recalculateOpeningSnapshot(yearId) {
  if (!db.financialYears) throw new Error('Financial years store not available');
  const fy = await db.financialYears.get(yearId);
  if (!fy) throw new Error('Financial year not found');

  const allYears = await getFinancialYears();
  const prevYear = fy.previousYearId
    ? allYears.find((y) => y.id === fy.previousYearId)
    : allYears
        .filter((y) => y.endDate && y.endDate < fy.startDate)
        .sort((a, b) => (b.endDate || '').localeCompare(a.endDate || ''))[0] || null;

  if (!prevYear) return fy;

  const audit = await getPreCloseAuditSummary(prevYear.id);
  const now = new Date().toISOString();
  const shortCode = getShortYearCode(fy);
  const updatedSnapshot = buildOpeningPayloadFromAudit(prevYear, audit, now, prevYear.status !== 'closed');

  await db.financialYears.update(yearId, {
    openingVoucherNo: fy.openingVoucherNo || `OP-${shortCode}-001`,
    openingSnapshot: updatedSnapshot,
    updatedAt: now
  });

  await pushAllFinancialYearsToCloud();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('workshop-financial-years-sync'));
    window.dispatchEvent(new CustomEvent('karsync:accounting-sync'));
  }
  return await db.financialYears.get(yearId);
}

/**
 * Delete an open Financial Year (blocked if closed)
 */
export async function deleteFinancialYear(id) {
  if (!db.financialYears) throw new Error('Financial years store not available');
  const existing = await db.financialYears.get(id);
  if (!existing) return true;

  if (existing.status === 'closed') {
    throw new Error(
      localized(
        'امکان حذف سال مالی بسته‌شده به جهت حفظ یکپارچگی حسابرسی وجود ندارد.',
        'ناتوانرێت ساڵی دارایی داخراو بسڕدرێتەوە بۆ پاراستنی وردبینی.',
        'Closed financial years cannot be deleted for audit and accounting integrity.'
      )
    );
  }

  await db.financialYears.delete(id);

  // Ensure another open year becomes default if needed
  const remaining = await getFinancialYears();
  if (existing.isDefault && remaining.length > 0) {
    const fallback = remaining.find((y) => y.status !== 'closed') || remaining[0];
    await db.financialYears.update(fallback.id, { isDefault: true, updatedAt: new Date().toISOString() });
  }

  await pushAllFinancialYearsToCloud();

  logAuditAction({
    action: 'DELETE_FINANCIAL_YEAR',
    entityType: 'financial_year',
    entityId: id,
    details: { title: existing.title }
  }).catch(() => {});

  return true;
}

/**
 * Guard check: Verify if a given transaction date falls inside a CLOSED financial year
 */
export async function isDateInClosedFinancialYear(dateStr) {
  if (!dateStr || !db.financialYears) return { isClosed: false };
  const clean = String(dateStr).slice(0, 10);
  const all = await getFinancialYears();
  const closedYears = all.filter((y) => y.status === 'closed');

  for (const y of closedYears) {
    if (y.startDate && y.endDate && clean >= y.startDate && clean <= y.endDate) {
      const displayTitle = getFinancialYearDisplayTitle(y);
      return {
        isClosed: true,
        financialYear: y,
        reason: localized(
          `تاریخ ${clean} در محدوده سال مالی بسته‌شده «${displayTitle}» (${y.startDisplay} تا ${y.endDisplay}) قرار دارد و ثبت، ویرایش یا حذف سند در آن قفل شده است.`,
          `بەرواری ${clean} لە ناو ساڵی دارایی داخراوی «${displayTitle}» (${y.startDisplay} تا ${y.endDisplay}) دایە و تۆمارکردن یان دەستکاریکردن قفڵ کراوە.`,
          `Date ${clean} falls inside closed fiscal year "${displayTitle}" (${y.startDisplay} to ${y.endDisplay}). Creating, editing, or deleting entries is locked.`
        )
      };
    }
  }

  return { isClosed: false };
}

/**
 * Full accounting date policy check:
 * - Closed FY date => blocked (`allowed: false`, `isClosed: true`)
 * - Open FY date => allowed (`allowed: true`, `matchedYear`)
 * - Outside all defined FYs => allowed with soft warning (`allowed: true`, `isOutOfRange: true`)
 */
export async function checkAccountingDatePolicy(dateStr) {
  if (!dateStr || !db.financialYears) {
    return { allowed: true, isClosed: false, isOutOfRange: false, matchedYear: null, warning: null, reason: null };
  }

  const clean = String(dateStr).slice(0, 10);
  const closedCheck = await isDateInClosedFinancialYear(clean);
  if (closedCheck.isClosed) {
    return {
      allowed: false,
      isClosed: true,
      isOutOfRange: false,
      matchedYear: closedCheck.financialYear,
      closedYear: closedCheck.financialYear,
      warning: null,
      reason: closedCheck.reason
    };
  }

  const all = await getFinancialYears();
  if (all.length === 0) {
    return { allowed: true, isClosed: false, isOutOfRange: false, matchedYear: null, warning: null, reason: null };
  }

  const matched = all.find((y) => y.startDate && y.endDate && clean >= y.startDate && clean <= y.endDate) || null;
  if (matched) {
    return {
      allowed: true,
      isClosed: false,
      isOutOfRange: false,
      matchedYear: matched,
      warning: null,
      reason: null
    };
  }

  return {
    allowed: true,
    isClosed: false,
    isOutOfRange: true,
    matchedYear: null,
    warning: localized(
      `تاریخ انتخاب‌شده (${clean}) خارج از بازه سال‌های مالی تعریف‌شده است. سند ثبت می‌شود اما برای مشاهده در گزارش سال مالی، سال متناظر را تعریف کنید.`,
      `بەرواری هەڵبژێردراو (${clean}) لە دەرەوەی ساڵە داراییە پێناسەکراوەکانە. بەڵگەکە تۆمار دەکرێت.`,
      `Selected date (${clean}) is outside defined fiscal years. The record will be saved, and will appear in All Time or once a matching fiscal year is defined.`
    ),
    reason: null
  };
}

/**
 * Strict write-guard helper to call before creating, updating, deleting, or approving accounting documents.
 * Validates BOTH `dateStr` (target date) and `existingDateStr` (original date if editing/deleting).
 * Throws an Error with `code = 'FISCAL_YEAR_CLOSED'` if either date is inside a closed financial year.
 */
export async function assertDateWritableForAccounting(dateStr, existingDateStr = null) {
  if (existingDateStr) {
    const existingCheck = await isDateInClosedFinancialYear(existingDateStr);
    if (existingCheck.isClosed) {
      const err = new Error(existingCheck.reason);
      err.code = 'FISCAL_YEAR_CLOSED';
      err.financialYear = existingCheck.financialYear;
      throw err;
    }
  }

  const targetCheck = await checkAccountingDatePolicy(dateStr);
  if (!targetCheck.allowed) {
    const err = new Error(targetCheck.reason);
    err.code = 'FISCAL_YEAR_CLOSED';
    err.financialYear = targetCheck.closedYear;
    throw err;
  }

  return {
    financialYearId: targetCheck.matchedYear?.id || null,
    isOutOfRange: targetCheck.isOutOfRange,
    warning: targetCheck.warning
  };
}
