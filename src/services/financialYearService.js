import { db, generateFinancialYearId } from '../db/db';
import { pushAllFinancialYearsToCloud } from './realtimeSync';
import { logAuditAction } from './auditLogger';
import { promoteVoucherToPermanent } from './voucherNumberService';
import { calculateProfitAndLoss } from './profitAndLossService';
import { roundCurrency } from '../utils/formatters';

export const WORKSPACE_FY_SCOPE = '__workspace__';
export const SELECTED_FY_STORAGE_KEY = 'karsync_selected_financial_year_id';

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
 * Fetch all workspace-wide financial years (Pure read-only safe for useLiveQuery)
 */
export async function getFinancialYears() {
  if (!db.financialYears) return [];
  const all = await db.financialYears.toArray();
  const active = all.filter((y) => !y.deletedAt);
  return active.sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''));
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
 * Seed a SINGLE initial financial year if none exist (Matches user's preferred calendar; never creates overlapping pairs!)
 */
export async function ensureDefaultFinancialYears(preferredCalendar = null) {
  if (!db.financialYears) return [];
  const existing = await getFinancialYears();
  if (existing.length > 0) return existing;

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

  await db.financialYears.put(initialRecord);
  pushAllFinancialYearsToCloud().catch(() => {});
  return [initialRecord];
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

  // If preceded by an already-closed year with a closingSnapshot, inherit opening balances automatically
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
      accountOpeningBalances: accOpeningMap,
      retainedEarningsOpening: roundCurrency(Number(cs.retainedEarningsAfter) || 0),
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
 * Computes exact account balances across all workspace accounts up to a date boundary
 * (or within a specific fiscal year), plus pre-close audit metrics (drafts, cheques, loans, P&L).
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
  const isDraftDoc = (doc) => doc && doc.status !== 'approved' && doc.approval_status !== 'approved';

  const accounts = allAccounts.filter((a) => !a.deletedAt && a.isActive !== false);
  const incomes = allIncomes.filter((i) => !i.deletedAt);
  const expenses = allExpenses.filter((e) => !e.deletedAt);
  const payments = allPayments.filter((p) => !p.deletedAt);
  const transfers = allTransfers.filter((t) => !t.deletedAt);
  const loans = allLoans.filter((l) => !l.deletedAt);
  const cheques = allCheques.filter((c) => !c.deletedAt);
  const logs = allLogs.filter((l) => !l.deletedAt);

  // 1. Period slices
  const periodIncomes = incomes.filter((i) => inPeriod(i.date || i.createdAt));
  const periodExpenses = expenses.filter((e) => inPeriod(e.expenseDate || e.date || e.createdAt));
  const periodPayments = payments.filter((p) => inPeriod(p.date || p.createdAt));
  const periodTransfers = transfers.filter((t) => inPeriod(t.date || t.createdAt));
  const periodLoans = loans.filter((l) => inPeriod(l.date || l.createdAt));
  const periodLogs = logs.filter((l) => inPeriod(l.date));

  // 2. Draft document audit inside this fiscal year
  const draftIncomes = periodIncomes.filter(isDraftDoc);
  const draftExpenses = periodExpenses.filter(isDraftDoc);
  const draftPayments = periodPayments.filter(isDraftDoc);
  const draftTransfers = periodTransfers.filter(isDraftDoc);
  const draftLoans = periodLoans.filter(isDraftDoc);
  const draftCount =
    draftIncomes.length +
    draftExpenses.length +
    draftPayments.length +
    draftTransfers.length +
    draftLoans.length;

  // 3. Account balances calculation (Opening + Period Inflow - Period Outflow)
  const defaultAccount = accounts.find((a) => a.isDefault) || accounts[0] || null;
  const defaultAccId = defaultAccount?.id || null;
  const snapshotOpenings = fy.openingSnapshot?.accountOpeningBalances || null;

  const accountMap = new Map();
  accounts.forEach((acc) => {
    const hasSnap = snapshotOpenings && Object.prototype.hasOwnProperty.call(snapshotOpenings, acc.id);
    accountMap.set(acc.id, {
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

  const resolveAcc = (accId) => {
    if (accId && accountMap.has(accId)) return accountMap.get(accId);
    if (defaultAccId && accountMap.has(defaultAccId)) return accountMap.get(defaultAccId);
    return null;
  };

  const applyTxToAccount = (accId, amount, isInflow, dateVal) => {
    const entry = resolveAcc(accId);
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

  incomes.forEach((inc) => applyTxToAccount(inc.accountId, inc.amount, true, inc.date || inc.createdAt));
  payments.forEach((p) => {
    if (p.type === 'loan_repayment') {
      if (p.source === 'direct_cash') {
        applyTxToAccount(p.accountId, p.amount, true, p.date || p.createdAt);
      }
      return;
    }
    applyTxToAccount(p.accountId, p.amount, false, p.date || p.createdAt);
  });
  expenses.forEach((e) => {
    const amt = Number(e.amount ?? e.totalAmount) || 0;
    applyTxToAccount(e.accountId, amt, false, e.expenseDate || e.date || e.createdAt);
  });
  transfers.forEach((t) => {
    const amt = Number(t.amount) || 0;
    const dt = t.date || t.createdAt;
    if (t.fromAccountId) applyTxToAccount(t.fromAccountId, amt, false, dt);
    if (t.toAccountId) applyTxToAccount(t.toAccountId, amt, true, dt);
  });

  const accountClosingBalances = {};
  let totalCashAndBank = 0;
  const accountRows = [];

  accountMap.forEach((entry, accId) => {
    const effectiveOpening = roundCurrency(entry.openingBalance + entry.priorNet);
    const closingBal = roundCurrency(effectiveOpening + entry.periodInflow - entry.periodOutflow);
    entry.openingBalance = effectiveOpening;
    entry.balance = closingBal;
    totalCashAndBank += closingBal;
    accountClosingBalances[accId] = {
      accountId: accId,
      name: entry.name,
      type: entry.type,
      openingBalance: effectiveOpening,
      periodInflow: roundCurrency(entry.periodInflow),
      periodOutflow: roundCurrency(entry.periodOutflow),
      balance: closingBal
    };
    accountRows.push(accountClosingBalances[accId]);
  });

  // 4. Period Profit & Loss calculation
  const pnl = calculateProfitAndLoss({
    incomes: periodIncomes,
    expenses: periodExpenses,
    payments: periodPayments,
    attendanceLogs: periodLogs,
    basis: 'realized'
  });

  const totalIncome = roundCurrency(Number(pnl?.revenue?.total) || 0);
  const totalExpense = roundCurrency(
    (Number(pnl?.directCosts?.total) || 0) +
      (Number(pnl?.overhead?.total) || 0) +
      (Number(pnl?.deductions?.total) || 0)
  );
  const netProfitLoss = roundCurrency(Number(pnl?.netProfit) ?? totalIncome - totalExpense);

  // Retained Earnings continuity from previous year
  const prevYear = fy.previousYearId
    ? allYears.find((y) => y.id === fy.previousYearId)
    : allYears
        .filter((y) => y.endDate && y.endDate < startDate)
        .sort((a, b) => (b.endDate || '').localeCompare(a.endDate || ''))[0] || null;

  const retainedEarningsBefore = roundCurrency(
    Number(fy.openingSnapshot?.retainedEarningsOpening) ??
      Number(prevYear?.closingSnapshot?.retainedEarningsAfter) ??
      0
  );
  const retainedEarningsAfter = roundCurrency(retainedEarningsBefore + netProfitLoss);

  // 5. Open Cheques & Open Staff Loans summary
  const todayIso = new Date().toISOString().slice(0, 10);
  const openCheques = cheques.filter((c) => {
    const st = String(c.status || '').toLowerCase();
    return st !== 'cleared' && st !== 'cashed' && st !== 'cancelled' && st !== 'void' && st !== 'returned';
  });
  const overdueCheques = openCheques.filter((c) => c.dueDate && String(c.dueDate).slice(0, 10) <= endDate && String(c.dueDate).slice(0, 10) < todayIso);
  const openChequesAmount = roundCurrency(openCheques.reduce((s, c) => s + (Number(c.amount) || 0), 0));

  const openLoans = loans.filter((l) => {
    const st = String(l.status || '').toLowerCase();
    const rem = Number(l.remainingAmount ?? l.amount) || 0;
    return st !== 'settled' && st !== 'paid' && st !== 'cancelled' && rem > 0;
  });
  const openLoansRemaining = roundCurrency(
    openLoans.reduce((s, l) => s + (Number(l.remainingAmount ?? l.amount) || 0), 0)
  );

  const defaultProject = allProjects.find((p) => !p.deletedAt);
  const currency = defaultProject?.base_currency || defaultProject?.currency || 'IQD';

  const totalPeriodTransactions =
    periodIncomes.length +
    periodExpenses.length +
    periodPayments.length +
    periodTransfers.length +
    periodLoans.length;

  return {
    financialYear: fy,
    currency,
    totalPeriodTransactions,
    draftCount,
    draftBreakdown: {
      incomes: draftIncomes.length,
      expenses: draftExpenses.length,
      payments: draftPayments.length,
      transfers: draftTransfers.length,
      loans: draftLoans.length
    },
    accountRows,
    accountClosingBalances,
    totalCashAndBank: roundCurrency(totalCashAndBank),
    totalIncome,
    totalExpense,
    netProfitLoss,
    retainedEarningsBefore,
    retainedEarningsAfter,
    openChequesCount: openCheques.length,
    overdueChequesCount: overdueCheques.length,
    openChequesAmount,
    openLoansCount: openLoans.length,
    openLoansRemaining
  };
}

/**
 * Bulk-approves all draft accounting vouchers inside a given Fiscal Year's date range.
 * Promotes each draft voucher number (T-YYMMNNN -> YYMMNNN) cleanly.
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
  const isDraft = (doc) => doc && !doc.deletedAt && doc.status !== 'approved' && doc.approval_status !== 'approved';

  let approvedCount = 0;

  const promoteTable = async (table, dateField = 'date') => {
    if (!table) return;
    const rows = (await table.toArray()).filter((r) => isDraft(r) && inPeriod(r[dateField] || r.createdAt));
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
        financialYearId: row.financialYearId || fy.id,
        updatedAt: now
      });
      approvedCount++;
    }
  };

  await promoteTable(db.treasuryIncomes, 'date');
  await promoteTable(db.expenses, 'expenseDate');
  await promoteTable(db.payments, 'date');
  await promoteTable(db.accountTransfers, 'date');
  await promoteTable(db.loans, 'date');

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('karsync:accounting-sync'));
    window.dispatchEvent(new CustomEvent('workshop-incomes-sync'));
    window.dispatchEvent(new CustomEvent('workshop-expenses-sync'));
    window.dispatchEvent(new CustomEvent('workshop-payments-sync'));
    window.dispatchEvent(new CustomEvent('workshop-transfers-sync'));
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
 * and carry forward Opening Balances (OP-...) to the next consecutive Financial Year.
 */
export async function closeFinancialYear(id, options = {}) {
  if (!db.financialYears) throw new Error('Financial years store not available');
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
    openChequesCount: audit.openChequesCount,
    openChequesAmount: audit.openChequesAmount,
    openLoansCount: audit.openLoansCount,
    openLoansRemaining: audit.openLoansRemaining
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

  // Build opening balance map for next year
  const openingBalancesMap = {};
  Object.entries(audit.accountClosingBalances).forEach(([accId, info]) => {
    openingBalancesMap[accId] = roundCurrency(Number(info.balance) || 0);
  });

  // Check if a consecutive next fiscal year already exists
  const allYears = await getFinancialYears();
  const existingNextYear = allYears
    .filter((y) => y.id !== id && y.startDate && y.startDate > existing.endDate)
    .sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''))[0] || null;

  let nextYearRecord = null;
  const openingPayload = {
    sourceYearId: id,
    sourceYearTitle: existing.title,
    carriedAt: now,
    accountOpeningBalances: openingBalancesMap,
    retainedEarningsOpening: audit.retainedEarningsAfter,
    needsRecalc: false
  };

  if (existingNextYear) {
    const nextShort = getShortYearCode(existingNextYear);
    const openingVoucherNo = existingNextYear.openingVoucherNo || `OP-${nextShort}-001`;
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
        `سال مالی جدید با انتقال خودکار مانده افتتاحیه از ${existing.title}`,
        `ساڵی دارایی نوێ بە گواستنەوەی خۆکاری باڵانسی سەرەتایی لە ${existing.title}`,
        `New fiscal year initialized with carried-forward opening balances from ${existing.title}`
      ),
      isDefault: true
    });
    try {
      localStorage.setItem(SELECTED_FY_STORAGE_KEY, nextYearRecord.id);
    } catch (_) {}
  }

  await pushAllFinancialYearsToCloud();

  logAuditAction({
    action: 'CLOSE_FINANCIAL_YEAR',
    entityType: 'financial_year',
    entityId: id,
    details: {
      title: existing.title,
      closingVoucherNo,
      netProfitLoss: audit.netProfitLoss,
      totalCashAndBank: audit.totalCashAndBank,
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
  const accOpeningMap = {};
  Object.entries(audit.accountClosingBalances).forEach(([accId, info]) => {
    accOpeningMap[accId] = roundCurrency(Number(info.balance) || 0);
  });

  const shortCode = getShortYearCode(fy);
  const updatedSnapshot = {
    sourceYearId: prevYear.id,
    sourceYearTitle: prevYear.title,
    carriedAt: now,
    accountOpeningBalances: accOpeningMap,
    retainedEarningsOpening: audit.retainedEarningsAfter,
    needsRecalc: prevYear.status !== 'closed'
  };

  await db.financialYears.update(yearId, {
    openingVoucherNo: fy.openingVoucherNo || `OP-${shortCode}-001`,
    openingSnapshot: updatedSnapshot,
    updatedAt: now
  });

  await pushAllFinancialYearsToCloud();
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
