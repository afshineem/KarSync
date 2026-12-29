import { db, generateContractId, generateExpenseId, generateGroupId, generateId, DEFAULT_PROJECT_ID } from '../db/db';
import { pushContractLive, deleteContractLive, pushPaymentsLive, pushGroupLive, pushWorkerLive, pushExpenseLive } from './realtimeSync';
import { generateNextVoucherNumber } from './voucherNumberService';

/**
 * contractService.js
 * Comprehensive business logic and lifecycle management for construction contracts,
 * master craftsman agreements, site backcharges, delay penalties, and final measurement settlements.
 */

export const WORK_ITEM_UNITS = [
  { id: 'm2', fa: 'متر مربع (m²)', ku: 'مەتری چوارگۆشە (m²)', en: 'Sq. Meter (m²)' },
  { id: 'm1', fa: 'متر طول (m)', ku: 'مەتری درێژی (m)', en: 'Linear Meter (m)' },
  { id: 'm3', fa: 'متر مکعب (m³)', ku: 'مەتری سێجا (m³)', en: 'Cubic Meter (m³)' },
  { id: 'item', fa: 'عدد / شعله / سقف', ku: 'دانە / سەقف', en: 'Item / Piece' },
  { id: 'man_day', fa: 'نفر-روز کارگری (روزمزد)', ku: 'ڕۆژ-کرێکار (دەستحەق)', en: 'Man-Day (Day Labor)' },
  { id: 'lump_sum', fa: 'مقطوع / کلی', ku: 'سەرجەم / قەتعی', en: 'Lump Sum' }
];

export const BACKCHARGE_CATEGORIES = [
  { id: 'food', fa: 'غذا و پذیرایی اکیپ', ku: 'خواردن و میوانداری', en: 'Food & Catering' },
  { id: 'lodging', fa: 'اسکان و خوابگاه پرسنل', ku: 'شوێنی حەوانەوە و مانەوە', en: 'Lodging & Accommodation' },
  { id: 'transport', fa: 'ایاب و ذهاب و ترابری', ku: 'هاتوچۆ و گواستنەوە', en: 'Transportation & Commute' },
  { id: 'tools', fa: 'اجاره ابزارآلات و ماشین‌آلات', ku: 'کرێی ئامێر و کەلوپەل', en: 'Tools & Machinery Rental' },
  { id: 'utilities', fa: 'آب، برق و مصرفی کارگاه', ku: 'ئاو و کارەبای کارگە', en: 'Utilities (Water/Electricity)' },
  { id: 'other', fa: 'سایر کسورات و خسارت مصالح', ku: 'بڕینەکانی تر و زیانی کەرەستە', en: 'Other Backcharges & Damages' }
];

/**
 * Generate sequential human-readable contract number (e.g. CTR-2026-001)
 */
export async function generateNextContractNumber(projectId = DEFAULT_PROJECT_ID) {
  if (!db.contracts) return `CTR-${Date.now().toString().slice(-4)}`;
  const year = new Date().getFullYear();
  const allContracts = await db.contracts.toArray();
  const projectContracts = allContracts.filter(c => !c.deletedAt && (!c.projectId || c.projectId === projectId || projectId === DEFAULT_PROJECT_ID));
  const currentCount = projectContracts.length + 1;
  return `CTR-${year}-${String(currentCount).padStart(3, '0')}`;
}

/**
 * Create a new construction contract
 */
export async function createContract(contractData, userId = null) {
  if (!db.contracts) throw new Error('Contracts store not initialized in database');

  const id = generateContractId();
  const contractNumber = contractData.contractNumber || await generateNextContractNumber(contractData.projectId);

  // Compute estimated total from items
  const items = Array.isArray(contractData.items) ? contractData.items : [];
  const totalEstimatedAmount = items.reduce((sum, it) => {
    const qty = Number(it.estimatedQuantity) || 0;
    const rate = Number(it.unitPrice) || 0;
    return sum + (qty * rate);
  }, 0);

  const newContract = {
    id,
    projectId: contractData.projectId || DEFAULT_PROJECT_ID,
    contractNumber,
    title: String(contractData.title || '').trim(),
    counterpartyId: contractData.counterpartyId || '',
    type: contractData.type || 'subcontractor', // 'subcontractor' | 'master_craftsman' | 'employer' | 'supplier'
    status: contractData.status || 'active', // 'draft' | 'active' | 'completed' | 'terminated'
    startDate: contractData.startDate || new Date().toISOString().slice(0, 10),
    estimatedEndDate: contractData.estimatedEndDate || '',
    actualEndDate: null,
    delayPenaltyPerDay: Number(contractData.delayPenaltyPerDay) || 0,
    authorizedDelayDays: Number(contractData.authorizedDelayDays) || 0,
    milestones: Array.isArray(contractData.milestones) ? contractData.milestones : [],
    items,
    // Performance & Social Security Insurance Retentions (سپرده حسن انجام کار و بیمه)
    retentionPolicy: contractData.retentionPolicy || {
      deductRetention: false,
      retentionRate: 5, // percentage e.g. 5% or 10%
      deductInsurance: false,
      insuranceRate: 5  // percentage e.g. 5%
    },
    // Expenses commitments (e.g. food/lodging borne by contractor vs workshop)
    backchargeCommitments: contractData.backchargeCommitments || {
      food: 'contractor', // 'contractor' | 'workshop'
      lodging: 'contractor',
      transport: 'contractor',
      tools: 'workshop'
    },
    terms: contractData.terms || '',
    notes: contractData.notes || '',
    totalEstimatedAmount,
    finalPayableAmount: null,
    voucherId: null,
    settlementDetails: null,
    attachments: contractData.attachments || [],
    created_by: userId || 'local_user',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  await db.contracts.put(newContract);
  pushContractLive(newContract).catch(console.warn);

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('workshop-contracts-sync', { detail: { id, type: 'create' } }));
  }

  return newContract;
}

/**
 * Update existing contract
 */
export async function updateContract(id, updates) {
  if (!db.contracts) throw new Error('Contracts store not initialized');
  const existing = await db.contracts.get(id);
  if (!existing) throw new Error(`Contract ${id} not found`);

  let totalEstimatedAmount = existing.totalEstimatedAmount;
  if (updates.items) {
    totalEstimatedAmount = updates.items.reduce((sum, it) => {
      const qty = Number(it.estimatedQuantity) || 0;
      const rate = Number(it.unitPrice) || 0;
      return sum + (qty * rate);
    }, 0);
  }

  const updatedRecord = {
    ...existing,
    ...updates,
    totalEstimatedAmount,
    updatedAt: new Date().toISOString()
  };

  await db.contracts.put(updatedRecord);
  pushContractLive(updatedRecord).catch(console.warn);

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('workshop-contracts-sync', { detail: { id, type: 'update' } }));
  }

  return updatedRecord;
}

/**
 * Checks whether a contract has settled status, recorded vouchers, payments,
 * or completed stages that lock it from deletion.
 */
export function isContractLockedFromDeletion(contract) {
  if (!contract) return false;
  const hasSettlements = Array.isArray(contract.settlements) && contract.settlements.length > 0;
  const isCompletedOrSettled = contract.status === 'completed' || contract.status === 'settled';
  const hasVoucher = Boolean(contract.voucherId);
  const hasFinalPayable = contract.finalPayableAmount !== null && contract.finalPayableAmount !== undefined;
  const hasPayments = Array.isArray(contract.settlements) && contract.settlements.some(s => 
    (Number(s.paidAmount) > 0) || (Array.isArray(s.paymentTransactions) && s.paymentTransactions.length > 0)
  );
  return hasSettlements || isCompletedOrSettled || hasVoucher || hasFinalPayable || hasPayments;
}

/**
 * Performs deep inspection of local stores (vouchers, expenses) to verify if a contract
 * is locked by financial records.
 */
export async function checkContractFinancialLock(contractId) {
  if (!db.contracts || !contractId) return { isLocked: false };
  const contract = await db.contracts.get(contractId);
  if (!contract) return { isLocked: false };

  if (isContractLockedFromDeletion(contract)) {
    return {
      isLocked: true,
      reason: 'دارای صورت‌وضعیت مالی یا تسویه‌حساب قطعی'
    };
  }

  try {
    if (db.vouchers) {
      const vouchers = await db.vouchers.where('contractId').equals(contractId).toArray();
      if (vouchers.length > 0) {
        return {
          isLocked: true,
          reason: 'دارای سند حسابداری ثبت‌شده در دفاتر مالی'
        };
      }
    }

    if (db.expenses) {
      const expenses = await db.expenses.where('contractId').equals(contractId).toArray();
      if (expenses.length > 0) {
        return {
          isLocked: true,
          reason: 'دارای رکوردهای پرداختی و تراکنش مالی'
        };
      }
    }
  } catch (err) {
    console.warn('checkContractFinancialLock check error:', err);
  }

  return { isLocked: false };
}

/**
 * Soft delete contract to Recycle Bin
 * STRICT INVARIANT: Blocks deletion if contract has registered vouchers, settlements, or payments!
 */
export async function deleteContract(id) {
  if (!db.contracts || !id) return;
  const existing = await db.contracts.get(id);
  if (!existing) return;

  const lock = await checkContractFinancialLock(id);
  if (lock.isLocked) {
    throw new Error(`حذف این قرارداد به علت «${lock.reason}» امکان‌پذیر نیست. قراردادهای دارای گردش مالی و سند قطعی باید در بخش آرشیو نگهداری شوند.`);
  }

  const updated = {
    ...existing,
    previousStatus: existing.status || 'active',
    status: 'deleted',
    deletedAt: new Date().toISOString()
  };

  await db.contracts.put(updated);
  deleteContractLive(id).catch(console.warn);

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('workshop-contracts-sync', { detail: { id, deleted: true } }));
  }
  return updated;
}

/**
 * Restore soft-deleted contract from Recycle Bin
 */
export async function restoreContract(id) {
  if (!db.contracts || !id) return;
  const existing = await db.contracts.get(id);
  if (!existing) return;

  let restoredStatus = existing.previousStatus;
  if (!restoredStatus || restoredStatus === 'deleted') {
    if (existing.finalPayableAmount !== null || (Array.isArray(existing.settlements) && existing.settlements.some(s => s.settlementType === 'final'))) {
      restoredStatus = 'completed';
    } else {
      restoredStatus = 'active';
    }
  }

  const updated = {
    ...existing,
    status: restoredStatus,
    deletedAt: null
  };

  await db.contracts.put(updated);
  pushContractLive(updated).catch(console.warn);

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('workshop-contracts-sync', { detail: { id, type: 'restore' } }));
  }
  return updated;
}

/**
 * Move contract to Archive
 */
export async function archiveContract(id) {
  if (!db.contracts || !id) return;
  const existing = await db.contracts.get(id);
  if (!existing) return;

  const updated = {
    ...existing,
    isArchived: true,
    archivedAt: new Date().toISOString()
  };

  await db.contracts.put(updated);
  pushContractLive(updated).catch(console.warn);

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('workshop-contracts-sync', { detail: { id, type: 'archive' } }));
  }
  return updated;
}

/**
 * Restore contract from Archive back to active list
 */
export async function unarchiveContract(id) {
  if (!db.contracts || !id) return;
  const existing = await db.contracts.get(id);
  if (!existing) return;

  const updated = {
    ...existing,
    isArchived: false,
    archivedAt: null
  };

  await db.contracts.put(updated);
  pushContractLive(updated).catch(console.warn);

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('workshop-contracts-sync', { detail: { id, type: 'unarchive' } }));
  }
  return updated;
}

/**
 * Permanently delete contract from database
 * STRICT INVARIANT: Permanent deletion is 100% blocked for any contract with financial documents!
 */
export async function permanentDeleteContract(id) {
  if (!db.contracts || !id) return;
  const existing = await db.contracts.get(id);
  if (!existing) return;

  const lock = await checkContractFinancialLock(id);
  if (lock.isLocked) {
    throw new Error(`حذف قطعی این قرارداد غیرمجاز است. این قرارداد دارای سوابق مالی و اسناد قطعی حسابداری است.`);
  }

  await db.contracts.delete(id);
  deleteContractLive(id).catch(console.warn);

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('workshop-contracts-sync', { detail: { id, permanent: true } }));
  }
}

/**
 * Restore all soft-deleted contracts for a project
 */
export async function restoreAllContracts(projectId = DEFAULT_PROJECT_ID) {
  if (!db.contracts) return 0;
  const allContracts = await db.contracts.toArray();
  const deletedContracts = allContracts.filter(c => 
    (c.deletedAt || c.status === 'deleted') && 
    (!c.projectId || c.projectId === projectId || projectId === DEFAULT_PROJECT_ID)
  );

  let restoredCount = 0;
  for (const c of deletedContracts) {
    await restoreContract(c.id);
    restoredCount++;
  }
  return restoredCount;
}

/**
 * Empty contracts trash: permanently deletes unvouchered contracts only.
 * Safely leaves vouchered/settled contracts in trash to protect financial records!
 */
export async function emptyContractsTrash(projectId = DEFAULT_PROJECT_ID) {
  if (!db.contracts) return { deletedCount: 0, preservedCount: 0 };
  const allContracts = await db.contracts.toArray();
  const deletedContracts = allContracts.filter(c => 
    (c.deletedAt || c.status === 'deleted') && 
    (!c.projectId || c.projectId === projectId || projectId === DEFAULT_PROJECT_ID)
  );

  let deletedCount = 0;
  let preservedCount = 0;

  for (const c of deletedContracts) {
    const lock = await checkContractFinancialLock(c.id);
    if (lock.isLocked) {
      preservedCount++;
    } else {
      await db.contracts.delete(c.id);
      deleteContractLive(c.id).catch(console.warn);
      deletedCount++;
    }
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('workshop-contracts-sync', { detail: { type: 'empty_trash' } }));
  }

  return { deletedCount, preservedCount };
}

/**
 * Calculate delay days between estimated end date and actual completion date
 */
export function calculateDelayDays(estimatedEndDate, actualEndDate) {
  if (!estimatedEndDate || !actualEndDate) return 0;
  const est = new Date(estimatedEndDate);
  const act = new Date(actualEndDate);
  if (isNaN(est.getTime()) || isNaN(act.getTime())) return 0;

  const diffTime = act.getTime() - est.getTime();
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  return Math.max(0, diffDays);
}

/**
 * Calculate delay, authorized grace days, and liquidated damages for a milestone or stage
 */
export function calculateMilestoneDelay({
  milestone,
  actualEndDate,
  defaultDailyPenalty = 0,
  authorizedDelayDays = null,
  waiveDelayPenalty = null
}) {
  if (!milestone) {
    return {
      rawDelayDays: 0,
      authorizedDelayDays: 0,
      netDelayDays: 0,
      dailyPenalty: 0,
      totalPenalty: 0,
      isWaived: false,
      waiverReason: ''
    };
  }

  const targetDate = milestone.targetEndDate;
  const actualDate = actualEndDate || new Date().toISOString().slice(0, 10);
  const rawDelayDays = calculateDelayDays(targetDate, actualDate);

  const authDays = authorizedDelayDays !== null && authorizedDelayDays !== undefined
    ? Math.max(0, Number(authorizedDelayDays) || 0)
    : Math.max(0, Number(milestone.authorizedDelayDays) || 0);

  const isWaived = waiveDelayPenalty !== null && waiveDelayPenalty !== undefined
    ? Boolean(waiveDelayPenalty)
    : Boolean(milestone.waivePenalty);

  const netDelayDays = isWaived ? 0 : Math.max(0, rawDelayDays - authDays);
  const dailyPenalty = Number(milestone.delayPenaltyPerDay) || Number(defaultDailyPenalty) || 0;
  const totalPenalty = netDelayDays * dailyPenalty;

  return {
    rawDelayDays,
    authorizedDelayDays: authDays,
    netDelayDays,
    dailyPenalty,
    totalPenalty,
    isWaived,
    waiverReason: milestone.waiverReason || ''
  };
}

/**
 * Calculate timeline progress, duration metrics, and status for a contract
 */
export function getContractTimelineProgress(contract, todayStr, language = 'fa') {
  if (!contract) return null;
  const isCompleted = contract.status === 'completed';

  if (isCompleted) {
    return {
      percent: 100,
      totalDays: 0,
      elapsedDays: 0,
      remainingDays: 0,
      status: 'completed',
      isOverdue: false,
      delayDays: 0,
      label: language === 'ku' ? 'تەواوکراو' : language === 'en' ? 'Completed' : 'تکمیل‌شده',
      sublabel: contract.actualEndDate || '',
      colorClass: 'bg-teal-500',
      badgeClass: 'text-teal-600 dark:text-teal-400 bg-teal-500/10 border border-teal-500/20'
    };
  }

  const { startDate, estimatedEndDate } = contract;
  if (!estimatedEndDate) {
    return {
      percent: 0,
      totalDays: 0,
      elapsedDays: 0,
      remainingDays: 0,
      status: 'no_deadline',
      isOverdue: false,
      delayDays: 0,
      label: language === 'ku' ? 'بێ وادەی دیاریکراو' : language === 'en' ? 'No deadline' : 'بدون مهلت مشخص',
      sublabel: '',
      colorClass: 'bg-slate-300 dark:bg-slate-700',
      badgeClass: 'text-slate-500 bg-slate-100 dark:bg-slate-800'
    };
  }

  const msPerDay = 1000 * 60 * 60 * 24;
  const end = new Date(estimatedEndDate + 'T00:00:00');
  const today = new Date(todayStr + 'T00:00:00');
  const start = startDate ? new Date(startDate + 'T00:00:00') : null;

  // Overdue check
  if (today > end) {
    const delayDays = Math.ceil((today.getTime() - end.getTime()) / msPerDay);
    return {
      percent: 100,
      totalDays: start ? Math.max(1, Math.round((end.getTime() - start.getTime()) / msPerDay)) : 0,
      elapsedDays: start ? Math.max(1, Math.round((today.getTime() - start.getTime()) / msPerDay)) : delayDays,
      remainingDays: 0,
      status: 'overdue',
      isOverdue: true,
      delayDays,
      label: language === 'ku' ? `${delayDays} ڕۆژ دواکەوتن` : language === 'en' ? `${delayDays} days overdue` : `${delayDays} روز تاخیر`,
      sublabel: language === 'ku' ? 'وادە بەسەرچووە' : language === 'en' ? 'Deadline passed' : 'مهلت پایان یافته',
      colorClass: 'bg-rose-500',
      badgeClass: 'text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20'
    };
  }

  // Upcoming check
  if (start && today < start) {
    const daysUntilStart = Math.ceil((start.getTime() - today.getTime()) / msPerDay);
    return {
      percent: 0,
      totalDays: Math.max(1, Math.round((end.getTime() - start.getTime()) / msPerDay)),
      elapsedDays: 0,
      remainingDays: Math.max(1, Math.round((end.getTime() - today.getTime()) / msPerDay)),
      status: 'upcoming',
      isOverdue: false,
      delayDays: 0,
      label: language === 'ku' ? `${daysUntilStart} ڕۆژ تا دەستپێک` : language === 'en' ? `Starts in ${daysUntilStart} days` : `${daysUntilStart} روز تا شروع`,
      sublabel: startDate,
      colorClass: 'bg-sky-400',
      badgeClass: 'text-sky-600 dark:text-sky-400 bg-sky-500/10 border border-sky-500/20'
    };
  }

  // Active in progress:
  const effectiveStart = (start && start <= end) ? start : new Date(today.getTime() - 1 * msPerDay);
  const totalDays = Math.max(1, Math.round((end.getTime() - effectiveStart.getTime()) / msPerDay));
  const elapsedDays = Math.max(0, Math.round((today.getTime() - effectiveStart.getTime()) / msPerDay));
  const remainingDays = Math.max(0, Math.round((end.getTime() - today.getTime()) / msPerDay));

  const rawPercent = Math.round((elapsedDays / totalDays) * 100);
  const percent = Math.min(100, Math.max(1, rawPercent));

  let colorClass = 'bg-primary';
  let badgeClass = 'text-primary bg-primary/10 border border-primary/20';

  if (remainingDays <= 2 || percent >= 85) {
    colorClass = 'bg-amber-500';
    badgeClass = 'text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20';
  }

  const label = language === 'ku'
    ? `${remainingDays} ڕۆژ ماوە`
    : language === 'en'
    ? `${remainingDays} ${remainingDays === 1 ? 'day' : 'days'} left`
    : `${remainingDays} روز مانده`;

  const sublabel = language === 'ku'
    ? `(${elapsedDays} لە ${totalDays} ڕۆژ)`
    : language === 'en'
    ? `(${elapsedDays} of ${totalDays} days)`
    : `(${elapsedDays} از ${totalDays} روز)`;

  return {
    percent,
    totalDays,
    elapsedDays,
    remainingDays,
    status: 'active',
    isOverdue: false,
    delayDays: 0,
    label,
    sublabel,
    colorClass,
    badgeClass
  };
}

/**
 * Transparent calculation of final settlement
 */

/**
 * Automatically provision or synchronize a Counterparty with a Worker profile and Crew Group.
 * Ensures the craftsman exists both as a Counterparty and as a Team Master in Workers,
 * allowing their temporary crew to be registered under their Group.
 */
export async function syncCounterpartyCrewWorker({
  counterpartyId,
  name,
  phone = "",
  projectId = DEFAULT_PROJECT_ID,
  existingLinkedWorkerId = null,
  existingLinkedGroupId = null,
  dailyRate = 0
}) {
  if (!db.counterparties || !db.workers || !db.groups) {
    throw new Error("Database stores not available");
  }

  let groupId = existingLinkedGroupId;
  let workerId = existingLinkedWorkerId;

  // 1. Group resolution
  if (groupId) {
    const existingGroup = await db.groups.get(groupId);
    if (existingGroup) {
      const updatedGroup = {
        ...existingGroup,
        name: `اکیپ ${name}`.trim(),
        updatedAt: new Date().toISOString()
      };
      await pushGroupLive(updatedGroup);
    } else {
      groupId = null;
    }
  }

  if (!groupId) {
    groupId = generateGroupId();
    const newGroup = {
      id: groupId,
      projectId: projectId || DEFAULT_PROJECT_ID,
      name: `اکیپ ${name}`.trim(),
      deductFoodExpense: false,
      isArchived: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    await pushGroupLive(newGroup);
  }

  // 2. Worker resolution (Master / Leader of this crew)
  if (workerId) {
    const existingWorker = await db.workers.get(workerId);
    if (existingWorker) {
      const updatedWorker = {
        ...existingWorker,
        name: name.trim(),
        phone: (phone || existingWorker.phone || "").trim(),
        groupId,
        counterpartyId,
        teamRole: "Master",
        role: existingWorker.role || "استادکار / سرگروه",
        dailyRate: Number(dailyRate) || existingWorker.dailyRate || 0,
        updatedAt: new Date().toISOString()
      };
      await pushWorkerLive(updatedWorker);
    } else {
      workerId = null;
    }
  }

  if (!workerId) {
    workerId = generateId();
    const newWorker = {
      id: workerId,
      projectId: projectId || DEFAULT_PROJECT_ID,
      userId: "local_user",
      name: name.trim(),
      phone: (phone || "").trim(),
      role: "استادکار / سرگروه",
      teamRole: "Master",
      groupId,
      counterpartyId,
      wageType: "standard",
      dailyRate: Number(dailyRate) || 0,
      monthlySalary: 0,
      monthlyLeaveDays: 0,
      leavePolicy: "standard",
      bonusLeaveDays: 0,
      fridayRateMultiplier: 1,
      overtimeHourlyRate: 0,
      defaultSectionId: null,
      isActive: 1,
      isGlobal: false,
      isTemporary: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    await pushWorkerLive(newWorker);
  }

  return { linkedWorkerId: workerId, linkedGroupId: groupId };
}

/**
 * Aggregates all daily attendance records (attendanceLogs) for the contractor crew/group
 * across the specified contract period. Returns total man-days, overtime hours, and total wage.
 */
export async function getContractCrewAttendanceSummary({
  contract,
  startDate = null,
  endDate = null
}) {
  if (!contract || !db.attendanceLogs) {
    return {
      totalDays: 0,
      masterDays: 0,
      workerDays: 0,
      totalOvertimeHours: 0,
      masterGrossWage: 0,
      workerGrossWage: 0,
      totalGrossWage: 0,
      crewWorkers: [],
      masterWorkers: [],
      generalWorkers: [],
      workerBreakdown: [],
      logs: [],
      matchingManDayIndex: -1,
      linkedGroupId: null,
      linkedWorkerId: null
    };
  }

  const projectId = contract.projectId || DEFAULT_PROJECT_ID;
  
  // 3.1: Calculate strictly from contract.startDate onwards (never pull old history prior to contract start)
  const start = startDate || contract.startDate || null;
  const end = endDate || (contract.status === 'completed' ? contract.actualEndDate : null);

  // 1. Resolve linked counterparty and group with resilient fallbacks
  let linkedGroupId = contract.linkedGroupId || null;
  let linkedWorkerId = null;
  let counterparty = null;

  if (contract.counterpartyId && db.counterparties) {
    const allCp = await db.counterparties.toArray();
    counterparty = allCp.find(c => String(c.id) === String(contract.counterpartyId)) || null;
    if (counterparty) {
      linkedGroupId = linkedGroupId || counterparty.linkedGroupId || null;
      linkedWorkerId = counterparty.linkedWorkerId || null;
    }
  }

  const allWorkers = db.workers ? await db.workers.toArray() : [];

  // If counterparty has linkedWorkerId, verify if that worker has groupId
  if (linkedWorkerId && !linkedGroupId) {
    const masterW = allWorkers.find(w => String(w.id) === String(linkedWorkerId));
    if (masterW?.groupId) linkedGroupId = masterW.groupId;
  }

  // What if contract.counterpartyId directly matches a worker ID?
  if (!linkedWorkerId) {
    const directWorker = allWorkers.find(w => String(w.id) === String(contract.counterpartyId));
    if (directWorker) {
      linkedWorkerId = directWorker.id;
      if (directWorker.groupId) linkedGroupId = linkedGroupId || directWorker.groupId;
    }
  }

  // Fallback match: match group by name containing counterparty name (e.g. "اکیپ فریدون" or "وهستا فریدون")
  if (!linkedGroupId && (counterparty?.name || contract.counterpartyName) && db.groups) {
    const cpName = (counterparty?.name || contract.counterpartyName || '').trim().toLowerCase();
    const allGroups = await db.groups.toArray();
    const matchedGroup = allGroups.find(g => {
      const gName = (g.name || '').trim().toLowerCase();
      return gName.includes(cpName) || cpName.includes(gName.replace('اکیپ', '').trim());
    });
    if (matchedGroup) linkedGroupId = matchedGroup.id;
  }

  // Also check if any worker matches counterparty name
  if (!linkedWorkerId && (counterparty?.name || contract.counterpartyName)) {
    const cpName = (counterparty?.name || contract.counterpartyName || '').trim().toLowerCase();
    const matchedW = allWorkers.find(w => {
      const wName = (w.name || '').trim().toLowerCase();
      return wName.includes(cpName) || cpName.includes(wName);
    });
    if (matchedW) {
      linkedWorkerId = matchedW.id;
      if (!linkedGroupId && matchedW.groupId) linkedGroupId = matchedW.groupId;
    }
  }

  // 3.3: Find only active workers in this project belonging to this crew
  const crewWorkers = allWorkers.filter(w => {
    if (w.deletedAt || w.isActive === 0) return false;
    // Worker matches linked group
    if (linkedGroupId && String(w.groupId) === String(linkedGroupId)) return true;
    // Worker matches counterparty ID
    if (contract.counterpartyId && String(w.counterpartyId) === String(contract.counterpartyId)) return true;
    // Worker matches master worker ID
    if (linkedWorkerId && String(w.id) === String(linkedWorkerId)) return true;
    return false;
  });

  const matchingManDayIndex = (contract.items || []).findIndex(it => it.unit === "man_day");

  if (crewWorkers.length === 0) {
    return {
      totalDays: 0,
      masterDays: 0,
      workerDays: 0,
      totalOvertimeHours: 0,
      masterGrossWage: 0,
      workerGrossWage: 0,
      totalGrossWage: 0,
      crewWorkers: [],
      masterWorkers: [],
      generalWorkers: [],
      workerBreakdown: [],
      logs: [],
      matchingManDayIndex,
      linkedGroupId,
      linkedWorkerId
    };
  }

  const crewWorkerIds = new Set(crewWorkers.map(w => String(w.id)));
  const crewWorkerMap = new Map(crewWorkers.map(w => [String(w.id), w]));

  // 3. Query attendance logs with strict zero-leakage conditions:
  // 3.1: date >= start (strictly from contract start date onwards)
  // 3.2: ONLY UNSETTLED LOGS (!l.isSettled and !l.settlementReceiptId)
  const allLogs = db.attendanceLogs ? await db.attendanceLogs.toArray() : [];
  const relevantLogs = allLogs.filter(l => {
    if (l.deletedAt) return false;
    if (!crewWorkerIds.has(String(l.workerId))) return false;
    if (l.projectId && contract.projectId && l.projectId !== contract.projectId && contract.projectId !== DEFAULT_PROJECT_ID) {
      return false;
    }
    // 3.1: Strictly from contract start date
    if (start && l.date && l.date < start) return false;
    // Upper bound if set
    if (end && l.date && l.date > end) return false;
    // 3.2: Filter out settled logs
    if (l.isSettled || l.settlementReceiptId) return false;
    return true;
  });

  let totalDays = 0;
  let masterDays = 0;
  let workerDays = 0;
  let totalOvertimeHours = 0;
  let masterGrossWage = 0;
  let workerGrossWage = 0;
  let totalGrossWage = 0;

  const workerBreakdown = new Map();
  crewWorkers.forEach(w => {
    workerBreakdown.set(String(w.id), {
      worker: w,
      isMaster: w.teamRole === 'Master' || w.role?.includes('استادکار') || w.role?.includes('وەستا'),
      daysCount: 0,
      overtimeHours: 0,
      grossWage: 0,
      logsCount: 0
    });
  });

  relevantLogs.forEach(l => {
    const w = crewWorkerMap.get(String(l.workerId));
    if (!w) return;

    let dayWeight = 1.0;
    if (l.type === "half") dayWeight = 0.5;
    else if (l.type === "hourly") {
      const h = Number(l.overtimeHours) || Number(l.hours) || 0;
      dayWeight = Math.round((h / 8) * 100) / 100;
    } else if (l.type === "absent") {
      dayWeight = 0;
    }

    const otHours = Math.max(0, Number(l.overtimeHours) || 0);
    const wDaily = Number(String(w.dailyRate).replace(/,/g, "")) || 0;
    const wOtRate = Number(String(w.overtimeHourlyRate).replace(/,/g, "")) || 0;

    let logPay = Number(l.totalDayPay);
    if (isNaN(logPay) || logPay <= 0) {
      if (l.type === "half") logPay = (wDaily * 0.5) + (otHours * wOtRate);
      else if (l.type === "hourly") logPay = otHours * (wOtRate || (wDaily / 8));
      else if (l.type === "absent") logPay = 0;
      else logPay = wDaily + (otHours * wOtRate);
    }

    const isMaster = w.teamRole === 'Master' || w.role?.includes('استادکار') || w.role?.includes('وەستا');

    totalDays += dayWeight;
    if (isMaster) {
      masterDays += dayWeight;
      masterGrossWage += logPay;
    } else {
      workerDays += dayWeight;
      workerGrossWage += logPay;
    }

    totalOvertimeHours += otHours;
    totalGrossWage += logPay;

    const b = workerBreakdown.get(String(w.id));
    if (b) {
      b.daysCount += dayWeight;
      b.overtimeHours += otHours;
      b.grossWage += logPay;
      b.logsCount += 1;
    }
  });

  const masterWorkers = crewWorkers.filter(w => w.teamRole === 'Master' || w.role?.includes('استادکار') || w.role?.includes('وەستا'));
  const generalWorkers = crewWorkers.filter(w => !masterWorkers.some(mw => mw.id === w.id));

  return {
    totalDays: Math.round(totalDays * 10) / 10,
    masterDays: Math.round(masterDays * 10) / 10,
    workerDays: Math.round(workerDays * 10) / 10,
    totalOvertimeHours,
    masterGrossWage,
    workerGrossWage,
    totalGrossWage,
    crewWorkers,
    masterWorkers,
    generalWorkers,
    workerBreakdown: Array.from(workerBreakdown.values()),
    logs: relevantLogs,
    matchingManDayIndex,
    linkedGroupId,
    linkedWorkerId
  };
}

/**
 * Get detailed progress of all settlements (interim and final) recorded for a contract
 */
export function getContractSettlementProgress(contract) {
  if (!contract) return null;
  const settlements = Array.isArray(contract.settlements) ? contract.settlements : [];

  const previouslyDeductedAdvanceIds = new Set();
  const previouslyDeductedBackchargeIds = new Set();
  const itemSettledMap = new Map();

  let totalSettledGross = 0;
  let totalSettledNet = 0;
  let totalSettledDeductions = 0;

  settlements.forEach(s => {
    (s.selectedAdvanceIds || []).forEach(id => previouslyDeductedAdvanceIds.add(String(id)));
    (s.selectedBackchargeIds || []).forEach(id => previouslyDeductedBackchargeIds.add(String(id)));

    totalSettledGross += Number(s.grossWorkAmount) || 0;
    totalSettledNet += Number(s.netPayableAmount) || 0;
    totalSettledDeductions += Number(s.totalDeductions) || 0;

    (s.finalizedItems || s.itemsBreakdown || []).forEach(it => {
      const key = it.id || it.title;
      const qty = Number(it.incrementalQuantity !== undefined ? it.incrementalQuantity : it.finalQuantity) || 0;
      itemSettledMap.set(key, (itemSettledMap.get(key) || 0) + qty);
    });
  });

  const itemsProgress = (contract.items || []).map(it => {
    const key = it.id || it.title;
    const contractedQty = Number(it.estimatedQuantity) || 0;
    const settledQty = itemSettledMap.get(key) || 0;
    const remainingQty = Math.max(0, contractedQty - settledQty);
    const percent = contractedQty > 0 ? Math.min(100, Math.round((settledQty / contractedQty) * 100)) : 0;
    return {
      ...it,
      contractedQty,
      settledQty,
      remainingQty,
      percent
    };
  });

  const totalEstimatedAmount = Number(contract.totalEstimatedAmount) || 0;
  const financialPercent = totalEstimatedAmount > 0
    ? Math.min(100, Math.round((totalSettledGross / totalEstimatedAmount) * 100))
    : 0;

  return {
    settlements,
    settlementsCount: settlements.length,
    interimCount: settlements.filter(s => s.settlementType === 'interim').length,
    previouslyDeductedAdvanceIds,
    previouslyDeductedBackchargeIds,
    itemSettledMap,
    itemsProgress,
    totalSettledGross,
    totalSettledNet,
    totalSettledDeductions,
    financialPercent
  };
}

/**
 * Add an amendment (الحاقیه / متمم قرارداد) to increase scope, adjust rates or extend deadline
 */
export async function addContractAmendment({
  contractId,
  amendmentData,
  userId = null
}) {
  if (!db.contracts) throw new Error('Contracts store not initialized');
  const contract = await db.contracts.get(contractId);
  if (!contract) throw new Error(`Contract ${contractId} not found`);

  const now = new Date().toISOString();
  const amendments = Array.isArray(contract.amendments) ? [...contract.amendments] : [];
  const amendmentNumber = amendments.length + 1;

  const updatedItems = Array.isArray(amendmentData.items) ? amendmentData.items : (contract.items || []);
  const newTotalEstimatedAmount = updatedItems.reduce((sum, it) => {
    const qty = Number(it.estimatedQuantity) || 0;
    const rate = Number(it.unitPrice) || 0;
    return sum + (qty * rate);
  }, 0);

  const previousTotalEstimatedAmount = Number(contract.totalEstimatedAmount) || 0;
  const differenceAmount = newTotalEstimatedAmount - previousTotalEstimatedAmount;

  const amendmentRecord = {
    id: `amd_${Date.now()}`,
    amendmentNumber,
    date: amendmentData.date || now.slice(0, 10),
    title: String(amendmentData.title || `الحاقیه شماره ${amendmentNumber}`).trim(),
    notes: String(amendmentData.notes || '').trim(),
    previousEstimatedEndDate: contract.estimatedEndDate || null,
    newEstimatedEndDate: amendmentData.estimatedEndDate || contract.estimatedEndDate || null,
    previousTotalEstimatedAmount,
    newTotalEstimatedAmount,
    differenceAmount,
    itemsSnapshot: updatedItems,
    createdAt: now,
    created_by: userId || 'local_user'
  };

  amendments.push(amendmentRecord);

  const updatedContract = {
    ...contract,
    items: updatedItems,
    totalEstimatedAmount: newTotalEstimatedAmount,
    estimatedEndDate: amendmentData.estimatedEndDate || contract.estimatedEndDate,
    amendments,
    updatedAt: now
  };

  await db.contracts.put(updatedContract);
  pushContractLive(updatedContract).catch(console.warn);

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('workshop-contracts-sync', { detail: { id: contractId, type: 'amendment' } }));
  }

  return {
    contract: updatedContract,
    amendment: amendmentRecord
  };
}

/**
 * Calculate contract settlement amounts (supports both Interim progressive and Final settlement)
 */
export function calculateContractSettlement({
  contract,
  completedItems = [],
  actualEndDate = '',
  selectedAdvances = [], // Array of payment objects
  selectedBackcharges = [], // Array of expense objects tagged to contractor
  extraDeductions = [], // Array of { title, amount }
  crewAttendanceSummary = null,
  crewAttendanceMode = 'none', // 'man_day_item' | 'extra_gross_wage' | 'none'
  settlementType = 'interim', // 'interim' | 'final'
  applyDelayPenalty = false,
  selectedMilestoneId = null,
  authorizedDelayDays = null,
  waiveDelayPenalty = null,
  waiverReason = ''
}) {
  const isInterim = settlementType === 'interim';
  const progress = getContractSettlementProgress(contract);
  const previouslySettledMap = progress?.itemSettledMap || new Map();

  // 1. Gross Work Amount
  let grossWorkAmount = 0;
  let itemsToProcess = (completedItems.length > 0 ? completedItems : contract?.items || []);

  // If crewAttendanceMode is man_day_item, ensure man_day item uses crew totalDays
  if (crewAttendanceMode === 'man_day_item' && crewAttendanceSummary?.totalDays !== undefined) {
    const manDayIdx = itemsToProcess.findIndex(it => it.unit === 'man_day');
    if (manDayIdx !== -1) {
      itemsToProcess = itemsToProcess.map((it, idx) => {
        if (idx === manDayIdx) {
          return { ...it, incrementalQuantity: crewAttendanceSummary.totalDays };
        }
        return it;
      });
    }
  }

  const finalizedItems = itemsToProcess.map((it) => {
    const key = it.id || it.title;
    const settledBefore = previouslySettledMap.get(key) || 0;
    const contractedQty = Number(it.estimatedQuantity) || 0;
    const rate = Number(it.unitPrice) || 0;

    let incrementalQty = 0;
    let cumulativeQty = 0;

    if (it.incrementalQuantity !== undefined && it.incrementalQuantity !== '') {
      incrementalQty = Number(it.incrementalQuantity) || 0;
      cumulativeQty = settledBefore + incrementalQty;
    } else if (it.finalQuantity !== undefined && it.finalQuantity !== '') {
      cumulativeQty = Number(it.finalQuantity) || 0;
      incrementalQty = Math.max(0, cumulativeQty - settledBefore);
    } else {
      const rem = Math.max(0, contractedQty - settledBefore);
      incrementalQty = rem;
      cumulativeQty = settledBefore + incrementalQty;
    }

    const itemTotal = incrementalQty * rate;
    grossWorkAmount += itemTotal;

    return {
      ...it,
      settledQuantityBefore: settledBefore,
      incrementalQuantity: incrementalQty,
      cumulativeQuantity: cumulativeQty,
      finalQuantity: cumulativeQty,
      finalAmount: itemTotal
    };
  });

  // If crewAttendanceMode is extra_gross_wage, add crew wages directly to gross work
  let crewGrossWageAddition = 0;
  if (crewAttendanceMode === 'extra_gross_wage' && crewAttendanceSummary?.totalGrossWage) {
    crewGrossWageAddition = Number(crewAttendanceSummary.totalGrossWage) || 0;
    grossWorkAmount += crewGrossWageAddition;
  }

  // 2. Delay Days & Penalty (supports per-milestone or overall contract delay)
  let rawDelayDays = 0;
  let authDelayDays = 0;
  let netDelayDays = 0;
  let isWaived = Boolean(waiveDelayPenalty);
  let dailyPenalty = 0;
  let totalDelayPenalty = 0;
  let selectedMilestone = null;

  if (selectedMilestoneId && Array.isArray(contract?.milestones)) {
    selectedMilestone = contract.milestones.find(m => m.id === selectedMilestoneId) || null;
  }

  const shouldCalculatePenalty = Boolean(
    selectedMilestone ||
    settlementType === 'final' ||
    applyDelayPenalty
  );

  if (shouldCalculatePenalty) {
    if (selectedMilestone) {
      const res = calculateMilestoneDelay({
        milestone: selectedMilestone,
        actualEndDate,
        defaultDailyPenalty: contract?.delayPenaltyPerDay || 0,
        authorizedDelayDays,
        waiveDelayPenalty
      });
      rawDelayDays = res.rawDelayDays;
      authDelayDays = res.authorizedDelayDays;
      netDelayDays = res.netDelayDays;
      dailyPenalty = res.dailyPenalty;
      totalDelayPenalty = res.totalPenalty;
      isWaived = res.isWaived;
    } else {
      rawDelayDays = calculateDelayDays(contract?.estimatedEndDate, actualEndDate || new Date().toISOString().slice(0, 10));
      authDelayDays = authorizedDelayDays !== null && authorizedDelayDays !== undefined
        ? Math.max(0, Number(authorizedDelayDays) || 0)
        : Math.max(0, Number(contract?.authorizedDelayDays) || 0);
      isWaived = waiveDelayPenalty !== null && waiveDelayPenalty !== undefined
        ? Boolean(waiveDelayPenalty)
        : Boolean(contract?.waivePenalty);
      netDelayDays = isWaived ? 0 : Math.max(0, rawDelayDays - authDelayDays);
      dailyPenalty = Number(contract?.delayPenaltyPerDay) || 0;
      totalDelayPenalty = netDelayDays * dailyPenalty;
    }
  }

  let delayDays = netDelayDays;

  // 3. Advances & Prepayments
  const totalAdvances = selectedAdvances.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

  // 4. Contractor-borne site expenses (food, lodging, transport)
  const totalBackcharges = selectedBackcharges.reduce((sum, b) => sum + (Number(b.amount) || 0), 0);

  // 5. Extra manual deductions (damages, etc.)
  const totalExtraDeductions = extraDeductions.reduce((sum, d) => sum + (Number(d.amount) || 0), 0);

  // 6. Contract Retention (سپرده حسن انجام کار) & Insurance Retention (سپرده بیمه ماده ۳۸)
  const retentionPolicy = contract?.retentionPolicy || {};
  let retentionAmount = 0;
  let insuranceAmount = 0;

  if (retentionPolicy.deductRetention && Number(retentionPolicy.retentionRate) > 0) {
    retentionAmount = Math.round((grossWorkAmount * (Number(retentionPolicy.retentionRate) / 100)) * 100) / 100;
  }

  if (retentionPolicy.deductInsurance && Number(retentionPolicy.insuranceRate) > 0) {
    insuranceAmount = Math.round((grossWorkAmount * (Number(retentionPolicy.insuranceRate) / 100)) * 100) / 100;
  }

  // 7. Net Payable
  const totalDeductions = totalDelayPenalty + totalAdvances + totalBackcharges + totalExtraDeductions + retentionAmount + insuranceAmount;
  const netPayableAmount = Math.max(0, grossWorkAmount - totalDeductions);

  return {
    settlementType,
    isInterim,
    grossWorkAmount,
    crewGrossWageAddition,
    crewAttendanceSummary,
    crewAttendanceMode,
    delayDays,
    rawDelayDays,
    authorizedDelayDays: authDelayDays,
    isWaived,
    waiverReason: waiverReason || selectedMilestone?.waiverReason || '',
    selectedMilestoneId: selectedMilestone?.id || selectedMilestoneId || null,
    selectedMilestone,
    dailyPenalty,
    totalDelayPenalty,
    retentionAmount,
    insuranceAmount,
    retentionRate: Number(retentionPolicy.retentionRate) || 5,
    insuranceRate: Number(retentionPolicy.insuranceRate) || 5,
    totalAdvances,
    selectedAdvances,
    totalBackcharges,
    selectedBackcharges,
    totalExtraDeductions,
    extraDeductions,
    totalDeductions,
    netPayableAmount,
    finalizedItems
  };
}

/**
 * Submit contract settlement (Interim progress billing or Final completion settlement)
 * and generate corresponding Draft Accounting Voucher
 */
export async function finalizeAndSubmitContractSettlement({
  contractId,
  actualEndDate,
  settlementCalculation,
  settlementType = 'interim',
  stageNotes = '',
  userId = null,
  currency = 'IQD'
}) {
  if (!db.contracts || !db.expenses) throw new Error('Stores not initialized');
  const contract = await db.contracts.get(contractId);
  if (!contract) throw new Error(`Contract ${contractId} not found`);

  const projectId = contract.projectId || DEFAULT_PROJECT_ID;
  const now = new Date().toISOString();
  const dateStr = actualEndDate || now.slice(0, 10);
  const isInterim = settlementType === 'interim';

  const priorSettlements = Array.isArray(contract.settlements) ? [...contract.settlements] : [];
  const stageNumber = priorSettlements.length + 1;

  // 1. Generate unique Draft Voucher Number
  const voucherNumber = await generateNextVoucherNumber({
    projectId,
    type: 'contract_settlement',
    date: dateStr
  });

  // 2. Construct detailed narrative for the accounting voucher
  const milestone = settlementCalculation.selectedMilestone;
  const milestoneHeader = milestone
    ? `مرحله زمانی / قسط: ${milestone.title} (مهلت مصوب: ${milestone.targetEndDate})\n`
    : '';

  let delayPenaltySummaryText = null;
  if (settlementCalculation.isWaived) {
    delayPenaltySummaryText = `• تاخیر ${settlementCalculation.rawDelayDays || 0} روزه مرحله: مشمول بخشودگی کامل جریمه با تایید مدیریت (دلیل: ${settlementCalculation.waiverReason || 'ملاحظات اجرایی'}) [۰ ${currency}]`;
  } else if (settlementCalculation.totalDelayPenalty > 0) {
    delayPenaltySummaryText = `• کسر جریمه دیرکرد مرحله (${settlementCalculation.delayDays} روز خالص مشمول پس از کسر ${settlementCalculation.authorizedDelayDays || 0} روز تاخیر مجاز): ${settlementCalculation.totalDelayPenalty} [بستانکار معین ۶۱۰۳ سایر درآمدهای پیمان]`;
  } else if ((settlementCalculation.rawDelayDays || 0) > 0 && (settlementCalculation.authorizedDelayDays || 0) >= (settlementCalculation.rawDelayDays || 0)) {
    delayPenaltySummaryText = `• تاخیر ${settlementCalculation.rawDelayDays} روزه در سقف تاخیرات مجاز و موجه قرار گرفت (بدون جریمه)`;
  }

  const itemsSummary = settlementCalculation.finalizedItems
    .map(it => `• ${it.title}: ${it.incrementalQuantity} ${it.unit} (مجموع تا الان: ${it.cumulativeQuantity}) × ${it.unitPrice} = ${it.finalAmount}`)
    .join('\n');

  const deductionsSummary = [
    delayPenaltySummaryText,
    settlementCalculation.retentionAmount > 0 ? `• کسر سپرده حسن انجام کار (${settlementCalculation.retentionRate}%): ${settlementCalculation.retentionAmount} [معین ۳۴۰۱]` : null,
    settlementCalculation.insuranceAmount > 0 ? `• کسر سپرده بیمه ماده ۳۸ (${settlementCalculation.insuranceRate}%): ${settlementCalculation.insuranceAmount} [معین ۳۴۰۲]` : null,
    settlementCalculation.totalAdvances > 0 ? `• کسر پیش‌پرداخت‌ها و علی‌الحساب: ${settlementCalculation.totalAdvances} [معین ۱۵۰۱]` : null,
    settlementCalculation.totalBackcharges > 0 ? `• کسر هزینه‌های اسکان/غذا/ترابری پای پیمانکار: ${settlementCalculation.totalBackcharges}` : null,
    settlementCalculation.totalExtraDeductions > 0 ? `• سایر کسورات و خسارات: ${settlementCalculation.totalExtraDeductions}` : null
  ].filter(Boolean).join('\n');

  const titlePrefix = isInterim
    ? `صورت‌وضعیت موقت شماره ${stageNumber}`
    : `صورت‌وضعیت قطعی پایان کار`;

  const voucherDescription = `${titlePrefix} قرارداد: ${contract.title} (${contract.contractNumber})\n` +
    `طرف‌حساب: ${contract.counterpartyName || 'پیمانکار'}\n` +
    milestoneHeader +
    (stageNotes ? `یادداشت و شرایط مرحله: ${stageNotes}\n` : '') +
    `مجموع کارکرد ناخالص این مرحله: ${settlementCalculation.grossWorkAmount}\n` +
    (deductionsSummary ? `کسورات این مرحله:\n${deductionsSummary}\n` : '') +
    `خالص قابل پرداخت این مرحله: ${settlementCalculation.netPayableAmount}\n` +
    `ریز متره احجام این مرحله:\n${itemsSummary}`;

  // 3. Create Expense Voucher in Accounting (auto-mark paid & approved if zero-net final/empty settlement)
  const netPayableVal = Number(settlementCalculation.netPayableAmount) || 0;
  const grossWorkVal = Number(settlementCalculation.grossWorkAmount) || 0;
  const isZeroNet = netPayableVal <= 0;
  const shouldAutoComplete = !isInterim || (isZeroNet && grossWorkVal <= 0);
  const shouldAutoApproveVoucher = isZeroNet && shouldAutoComplete;

  const expenseId = generateExpenseId();
  const draftExpenseRecord = {
    id: expenseId,
    projectId,
    title: `${titlePrefix} قرارداد: ${contract.title}${milestone ? ` (${milestone.title})` : ''}`,
    description: voucherDescription,
    amount: netPayableVal,
    paidAmount: 0,
    remainingAmount: netPayableVal,
    currency,
    expenseDate: dateStr,
    personId: contract.counterpartyId || null,
    counterpartyId: contract.counterpartyId || null,
    contractId: contract.id,
    paymentStatus: isZeroNet ? 'paid' : 'unpaid',
    status: shouldAutoApproveVoucher ? 'approved' : 'draft',
    approval_status: shouldAutoApproveVoucher ? 'approved' : 'draft',
    voucherNumber,
    isContractSettlement: true,
    isInterimSettlement: shouldAutoComplete ? false : isInterim,
    settlementNumber: stageNumber,
    settlementData: {
      contractId: contract.id,
      stageNumber,
      settlementType: shouldAutoComplete ? 'final' : settlementType,
      selectedMilestoneId: settlementCalculation.selectedMilestoneId || null,
      milestoneTitle: milestone?.title || null,
      rawDelayDays: settlementCalculation.rawDelayDays || 0,
      authorizedDelayDays: settlementCalculation.authorizedDelayDays || 0,
      delayDays: settlementCalculation.delayDays || 0,
      isWaived: Boolean(settlementCalculation.isWaived),
      waiverReason: settlementCalculation.waiverReason || '',
      delayPenaltySubCode: '6103',
      grossWorkAmount: grossWorkVal,
      totalDelayPenalty: settlementCalculation.totalDelayPenalty,
      retentionAmount: settlementCalculation.retentionAmount || 0,
      insuranceAmount: settlementCalculation.insuranceAmount || 0,
      retentionRate: settlementCalculation.retentionRate || 5,
      insuranceRate: settlementCalculation.insuranceRate || 5,
      retentionSubCode: '3401',
      insuranceSubCode: '3402',
      totalAdvances: settlementCalculation.totalAdvances,
      totalBackcharges: settlementCalculation.totalBackcharges,
      totalExtraDeductions: settlementCalculation.totalExtraDeductions,
      netPayableAmount: netPayableVal
    },
    paymentTransactions: [],
    created_by: userId || 'local_user',
    createdAt: now,
    updatedAt: now
  };

  await db.expenses.put(draftExpenseRecord);
  pushExpenseLive(draftExpenseRecord).catch(console.warn);

  // 4. Construct settlement record to append to contract.settlements
  const settlementRecord = {
    id: `stl_${Date.now()}`,
    settlementNumber: stageNumber,
    settlementType: shouldAutoComplete ? 'final' : settlementType,
    date: dateStr,
    title: titlePrefix,
    selectedMilestoneId: settlementCalculation.selectedMilestoneId || null,
    milestoneTitle: milestone?.title || null,
    rawDelayDays: settlementCalculation.rawDelayDays || 0,
    authorizedDelayDays: settlementCalculation.authorizedDelayDays || 0,
    isWaived: Boolean(settlementCalculation.isWaived),
    waiverReason: settlementCalculation.waiverReason || '',
    delayPenaltySubCode: '6103',
    notes: stageNotes,
    finalizedItems: settlementCalculation.finalizedItems,
    grossWorkAmount: grossWorkVal,
    crewGrossWageAddition: settlementCalculation.crewGrossWageAddition || 0,
    totalDelayPenalty: settlementCalculation.totalDelayPenalty,
    delayDays: settlementCalculation.delayDays || 0,
    retentionAmount: settlementCalculation.retentionAmount || 0,
    insuranceAmount: settlementCalculation.insuranceAmount || 0,
    retentionRate: settlementCalculation.retentionRate || 5,
    insuranceRate: settlementCalculation.insuranceRate || 5,
    totalAdvances: settlementCalculation.totalAdvances,
    selectedAdvanceIds: (settlementCalculation.selectedAdvances || []).map(a => a.id),
    totalBackcharges: settlementCalculation.totalBackcharges,
    selectedBackchargeIds: (settlementCalculation.selectedBackcharges || []).map(b => b.id),
    totalExtraDeductions: settlementCalculation.totalExtraDeductions,
    extraDeductions: settlementCalculation.extraDeductions || [],
    totalDeductions: settlementCalculation.totalDeductions,
    netPayableAmount: netPayableVal,
    paidAmount: 0,
    remainingAmount: netPayableVal,
    paymentStatus: isZeroNet ? 'paid' : 'unpaid',
    paymentTransactions: [],
    voucherId: expenseId,
    voucherNumber,
    createdAt: now
  };

  priorSettlements.push(settlementRecord);

  // Update milestone if settlement was linked to a specific milestone
  let updatedMilestones = Array.isArray(contract.milestones) ? [...contract.milestones] : [];
  if (settlementCalculation.selectedMilestoneId) {
    updatedMilestones = updatedMilestones.map(m => {
      if (m.id === settlementCalculation.selectedMilestoneId) {
        return {
          ...m,
          status: 'settled',
          actualCompletionDate: dateStr,
          rawDelayDays: settlementCalculation.rawDelayDays || 0,
          authorizedDelayDays: settlementCalculation.authorizedDelayDays || 0,
          netDelayDays: settlementCalculation.delayDays || 0,
          waivePenalty: Boolean(settlementCalculation.isWaived),
          waiverReason: settlementCalculation.waiverReason || '',
          delayPenaltyAmount: settlementCalculation.totalDelayPenalty || 0,
          settledVoucherId: expenseId,
          settledVoucherNumber: voucherNumber,
          settlementId: settlementRecord.id,
          updatedAt: now
        };
      }
      return m;
    });
  }

  // 5. Update Contract record in database
  let updatedContract;
  if (!shouldAutoComplete) {
    updatedContract = {
      ...contract,
      status: 'active', // remains active for non-zero interim progress billings
      lastSettlementDate: dateStr,
      lastSettlementNumber: stageNumber,
      settlements: priorSettlements,
      milestones: updatedMilestones,
      updatedAt: now
    };
  } else {
    updatedContract = {
      ...contract,
      status: 'completed',
      actualEndDate: dateStr,
      finalPayableAmount: netPayableVal,
      voucherId: expenseId,
      voucherNumber,
      settlementDetails: settlementCalculation,
      settlements: priorSettlements,
      milestones: updatedMilestones,
      updatedAt: now
    };
  }

  await db.contracts.put(updatedContract);
  pushContractLive(updatedContract).catch(console.warn);

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('workshop-contracts-sync', {
      detail: { id: contractId, type: !shouldAutoComplete ? 'interim_settlement' : 'completed' }
    }));
    window.dispatchEvent(new CustomEvent('workshop-expenses-sync'));
    window.dispatchEvent(new CustomEvent('karsync:accounting-sync'));
  }

  return {
    contract: updatedContract,
    draftExpense: draftExpenseRecord,
    settlementRecord
  };
}

/**
 * Self-heals already-submitted zero-amount contract settlements that were left
 * stuck as 'active' / 'unpaid' / 'draft' before v1.0.1.
 */
export async function reconcileZeroContractSettlements() {
  if (!db.contracts || !db.expenses) return 0;
  let repairedCount = 0;
  const now = new Date().toISOString();

  const allContracts = await db.contracts.toArray();
  for (const contract of allContracts) {
    if (!contract || contract.deletedAt || contract.status === 'deleted') continue;
    const settlements = Array.isArray(contract.settlements) ? contract.settlements : [];
    if (settlements.length === 0) continue;

    let contractChanged = false;
    let shouldComplete = false;
    let zeroVoucherIdsToApprove = [];

    const updatedSettlements = settlements.map((stl) => {
      const net = Number(stl.netPayableAmount ?? stl.remainingAmount) || 0;
      const rem = Number(stl.remainingAmount ?? net) || 0;
      const gross = Number(stl.grossWorkAmount) || 0;

      let nextStl = stl;
      if (net <= 0 && rem <= 0 && stl.paymentStatus !== 'paid') {
        nextStl = { ...stl, paymentStatus: 'paid', remainingAmount: 0, updatedAt: now };
        contractChanged = true;
      }

      if (stl.settlementType === 'final' || (net <= 0 && gross <= 0)) {
        shouldComplete = true;
        if (net <= 0 && stl.voucherId) {
          zeroVoucherIdsToApprove.push(stl.voucherId);
        }
      }
      return nextStl;
    });

    if (shouldComplete && contract.status === 'active') {
      contractChanged = true;
    }

    if (contractChanged) {
      const updatedContract = {
        ...contract,
        status: shouldComplete ? 'completed' : contract.status,
        finalPayableAmount: shouldComplete && contract.finalPayableAmount == null ? 0 : contract.finalPayableAmount,
        settlements: updatedSettlements,
        updatedAt: now
      };
      await db.contracts.put(updatedContract);
      pushContractLive(updatedContract).catch(() => {});
      repairedCount++;
    }

    for (const vId of zeroVoucherIdsToApprove) {
      try {
        const exp = await db.expenses.get(vId);
        if (
          exp &&
          exp.isContractSettlement &&
          (Number(exp.amount) || 0) <= 0 &&
          (exp.status === 'draft' || exp.approval_status === 'draft' || exp.paymentStatus !== 'paid')
        ) {
          const updatedExp = {
            ...exp,
            status: 'approved',
            approval_status: 'approved',
            paymentStatus: 'paid',
            remainingAmount: 0,
            updatedAt: now
          };
          await db.expenses.put(updatedExp);
          pushExpenseLive(updatedExp).catch(() => {});
        }
      } catch (_) {}
    }
  }

  if (repairedCount > 0 && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('workshop-contracts-sync'));
    window.dispatchEvent(new CustomEvent('workshop-expenses-sync'));
    window.dispatchEvent(new CustomEvent('karsync:accounting-sync'));
  }

  return repairedCount;
}

/**
 * Removes a deleted draft/zero-amount settlement voucher reference from its parent contract
 * so the contract doesn't retain ghost settlement rows after a voucher is deleted.
 */
export async function unlinkContractSettlementVoucher(expenseId) {
  if (!expenseId || !db.contracts) return false;
  const now = new Date().toISOString();
  const allContracts = await db.contracts.toArray();
  let updatedAny = false;

  for (const contract of allContracts) {
    if (!contract) continue;
    const settlements = Array.isArray(contract.settlements) ? contract.settlements : [];
    const matchesSettlement = settlements.some((s) => String(s?.voucherId) === String(expenseId));
    const matchesRoot = String(contract.voucherId) === String(expenseId);
    if (!matchesSettlement && !matchesRoot) continue;

    const remainingSettlements = settlements.filter((s) => String(s?.voucherId) !== String(expenseId));
    const updatedContract = {
      ...contract,
      settlements: remainingSettlements,
      voucherId: matchesRoot ? null : contract.voucherId,
      voucherNumber: matchesRoot ? null : contract.voucherNumber,
      finalPayableAmount: (remainingSettlements.length === 0 && matchesRoot) ? null : contract.finalPayableAmount,
      updatedAt: now
    };
    await db.contracts.put(updatedContract);
    pushContractLive(updatedContract).catch(() => {});
    updatedAny = true;
  }

  if (updatedAny && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('workshop-contracts-sync'));
  }
  return updatedAny;
}

/**
 * Calculates payment progress and remaining liability for a contract settlement
 */
export function getContractSettlementPaymentSummary(settlement) {
  if (!settlement) {
    return { netPayable: 0, paid: 0, remaining: 0, status: 'unpaid', percent: 0, transactions: [] };
  }
  const netPayable = Number(settlement.netPayableAmount) || 0;
  const transactions = Array.isArray(settlement.paymentTransactions) ? settlement.paymentTransactions : [];
  const paid = settlement.paidAmount !== undefined
    ? Number(settlement.paidAmount) || 0
    : transactions.reduce((sum, tx) => sum + (Number(tx.amount) || 0), 0);
  const remaining = Math.max(0, netPayable - paid);
  const percent = netPayable > 0 ? Math.min(100, Math.round((paid / netPayable) * 100)) : (paid > 0 ? 100 : 0);
  const status = remaining === 0 && netPayable > 0 ? 'paid' : (paid > 0 ? 'partial' : 'unpaid');

  return {
    netPayable,
    paid,
    remaining,
    status,
    percent,
    transactions
  };
}

/**
 * Records a full or partial/split payment for a contract settlement voucher.
 * Automatically deducts funds from the selected bank/cashbox,
 * creates an accounting payment record, and updates the settlement's paid & remaining balance.
 */
export async function recordContractSettlementPayment({
  contractId,
  settlementId,
  amount,
  paymentMethod = 'bank', // 'bank' | 'cash' | 'cheque'
  accountId = null,
  date = null,
  trackingCode = '',
  chequeNumber = '',
  chequeDueDate = '',
  chequeBank = '',
  chequeId = null,
  notes = '',
  user = null
}) {
  if (!db.contracts || !db.payments || !db.expenses) {
    throw new Error('Database stores not ready');
  }

  const contract = await db.contracts.get(contractId);
  if (!contract) throw new Error(`Contract ${contractId} not found`);

  const numAmount = Number(String(amount).replace(/,/g, '')) || 0;
  if (numAmount <= 0) {
    throw new Error('مبلغ پرداختی باید بزرگتر از صفر باشد.');
  }

  const settlements = Array.isArray(contract.settlements) ? [...contract.settlements] : [];
  const stlIndex = settlements.findIndex(s => s.id === settlementId || String(s.settlementNumber) === String(settlementId));
  if (stlIndex === -1) {
    throw new Error(`صورت‌وضعیت ${settlementId} یافت نشد.`);
  }

  const stl = settlements[stlIndex];
  const summary = getContractSettlementPaymentSummary(stl);
  const currentRemaining = summary.remaining;

  if (numAmount > currentRemaining + 0.01) {
    throw new Error(`مبلغ وارد شده (${numAmount.toLocaleString()}) از مانده قابل پرداخت صورت‌وضعیت (${currentRemaining.toLocaleString()}) بیشتر است.`);
  }

  const projectId = contract.projectId || DEFAULT_PROJECT_ID;
  const now = new Date().toISOString();
  const paymentDate = date || now.slice(0, 10);

  // 1. Account info
  let chosenAccount = null;
  if (accountId && db.financialAccounts) {
    chosenAccount = await db.financialAccounts.get(accountId);
  }

  // 2. Generate Payment Voucher ID & Record in db.payments
  const paymentId = `pmt_stl_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  const stageTitle = stl.title || `صورت‌وضعیت شماره ${stl.settlementNumber || stlIndex + 1}`;
  const counterpartyName = contract.counterpartyName || 'پیمانکار';

  const installmentNumber = (summary.transactions?.length || 0) + 1;
  const defaultTitle = `پرداخت مرحله‌ای (قسط ${installmentNumber}) بابت ${stageTitle} قرارداد: ${contract.title}`;
  const paymentNarrative = notes ? `${defaultTitle} - ${notes}` : defaultTitle;

  const paymentVoucherNumber = await generateNextVoucherNumber({ date: paymentDate, isDraft: true });

  const paymentRecord = {
    id: paymentId,
    projectId,
    userId: user?.id || 'admin',
    workerId: contract.counterpartyId || null,
    counterpartyId: contract.counterpartyId || null,
    workerName: counterpartyName,
    amount: numAmount,
    currency: contract.currency || 'IQD',
    date: paymentDate,
    month: paymentDate.slice(0, 7),
    type: 'contract_settlement_payment',
    paymentType: 'contract_settlement_payment',
    paymentMethod,
    accountId: chosenAccount?.id || accountId || null,
    accountName: chosenAccount?.name || (paymentMethod === 'bank' ? 'کارت بانکی' : paymentMethod === 'cheque' ? 'چک بانکی' : 'صندوق نقدی'),
    accountType: chosenAccount?.type || (paymentMethod === 'bank' ? 'bank' : paymentMethod === 'cheque' ? 'cheque' : 'cash'),
    referenceNumber: trackingCode?.trim() || null,
    bankTrackingCode: trackingCode?.trim() || null,
    chequeNumber: chequeNumber?.trim() || null,
    chequeDueDate: chequeDueDate || null,
    chequeBank: chequeBank || null,
    chequeId: chequeId || null,
    contractId: contract.id,
    settlementId: stl.id,
    settlementNumber: stl.settlementNumber || stlIndex + 1,
    expenseId: stl.voucherId || null,
    voucherNumber: paymentVoucherNumber,
    notes: paymentNarrative,
    status: 'draft', // موقت طبق سیستم تایید دومرحله‌ای کارسینک
    approval_status: 'draft', // در انتظار تایید نهایی مدیر در کارتابل حسابداری
    isSettled: true,
    created_by: user?.name || user?.email || 'admin',
    createdAt: now,
    updatedAt: now
  };

  await db.payments.put(paymentRecord);

  // 3. Update settlement object in contract
  const newPaidAmount = summary.paid + numAmount;
  const newRemaining = Math.max(0, summary.netPayable - newPaidAmount);
  const newPaymentStatus = newRemaining === 0 ? 'paid' : (newPaidAmount > 0 ? 'partial' : 'unpaid');

  const paymentTxItem = {
    paymentId,
    amount: numAmount,
    date: paymentDate,
    accountId: chosenAccount?.id || accountId || null,
    accountName: chosenAccount?.name || (paymentMethod === 'bank' ? 'کارت بانکی' : paymentMethod === 'cheque' ? 'چک' : 'صندوق'),
    paymentMethod,
    trackingCode: trackingCode || '',
    chequeNumber: chequeNumber || '',
    notes: notes || '',
    createdAt: now
  };

  const updatedSettlement = {
    ...stl,
    paidAmount: newPaidAmount,
    remainingAmount: newRemaining,
    paymentStatus: newPaymentStatus,
    paymentTransactions: [...(stl.paymentTransactions || []), paymentTxItem],
    lastPaymentDate: paymentDate,
    updatedAt: now
  };

  settlements[stlIndex] = updatedSettlement;

  // 4. Update contract
  const updatedContract = {
    ...contract,
    settlements,
    updatedAt: now
  };
  await db.contracts.put(updatedContract);

  // 5. Update linked expense in db.expenses if present
  if (stl.voucherId && db.expenses) {
    const exp = await db.expenses.get(stl.voucherId);
    if (exp) {
      await db.expenses.update(stl.voucherId, {
        paidAmount: newPaidAmount,
        remainingAmount: newRemaining,
        paymentStatus: newPaymentStatus,
        paymentTransactions: [...(exp.paymentTransactions || []), paymentTxItem],
        accountId: chosenAccount?.id || exp.accountId || null,
        accountName: chosenAccount?.name || exp.accountName || null,
        paymentMethod: paymentMethod || exp.paymentMethod || null,
        updatedAt: now
      });
    }
  }

  // 6. Broadcast sync events
  pushPaymentsLive().catch(() => {});
  pushContractLive(updatedContract).catch(() => {});

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('workshop-contracts-sync', { detail: { id: contractId } }));
    window.dispatchEvent(new CustomEvent('workshop-payments-sync'));
    window.dispatchEvent(new CustomEvent('workshop-expenses-sync'));
    window.dispatchEvent(new CustomEvent('workshop-accounts-sync'));
    window.dispatchEvent(new CustomEvent('karsync:accounting-sync'));
  }

  return {
    paymentRecord,
    updatedSettlement,
    updatedContract
  };
}
