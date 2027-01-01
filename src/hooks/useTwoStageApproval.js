import { useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { 
  db, 
  approveRecord as dbApproveRecord, 
  batchApproveRecords as dbBatchApproveRecords,
  amendRecord as dbAmendRecord,
  assertRecordMutable,
  isRecordApproved,
  canDeleteWorker
} from '../db/db';
import { 
  pushExpenseLive, 
  pushAllExpensesToCloud,
  pushPaymentsLive, 
  pushLogsLive,
  pushAccountTransferLive,
  pushAllAccountTransfersToCloud,
  pushTreasuryIncomeLive,
  pushAllTreasuryIncomesToCloud
} from '../services/realtimeSync';
import { promoteVoucherToPermanent } from '../services/voucherNumberService';
import { assertDateWritableForAccounting } from '../services/financialYearService';

/**
 * useTwoStageApproval
 * هوک اختصاصی سیستم تایید دو مرحله‌ای (پیش‌نویس / تایید نهایی)، تایید گروهی و صدور اصلاحیه
 */
export function useTwoStageApproval() {
  const { user, isAdmin, setUserRole } = useAuth();
  const currentRole = user?.role || null;

  /**
   * آیا سند قابل ویرایش و حذف است؟
   * اسناد در وضعیت 'approved' قفل بوده و تغییرناپذیر هستند.
   */
  const canModifyRecord = useCallback((record) => {
    if (!record) return true;
    const isApproved = record.status === 'approved' || record.approval_status === 'approved';
    return !isApproved;
  }, []);

  /**
   * آیا کاربر جاری دسترسی تایید اسناد یا صدور اصلاحیه را دارد؟
   * تنها کاربران لاگین‌شده با نقش 'admin' مجاز به تایید نهایی و صدور اصلاحیه هستند.
   */
  const canApprove = Boolean(user && (isAdmin || currentRole === 'admin'));

  /**
   * تایید نهایی سند و تغییر وضعیت از پیش‌نویس (draft) به تایید شده (approved)
   * 
   * @param {string} tableName - 'expenses' | 'payments' | 'attendanceLogs' | 'treasuryIncomes' | 'accountTransfers'
   * @param {string} recordId - شناسه سند
   * @returns {Promise<object>} سند به‌روزرسانی شده
   */
  const approveRecord = useCallback(async (tableName, recordId) => {
    if (!canApprove || !user) {
      const err = new Error('تنها کاربران دارای نقش «مدیر ارشد (Admin)» مجاز به تایید نهایی اسناد هستند.');
      err.statusCode = 403;
      err.code = 'ROLE_UNAUTHORIZED';
      throw err;
    }

    const cleanRecordId = tableName === 'accountTransfers'
      ? String(recordId).replace(/_(in|out)$/, '')
      : recordId;

    const table = db.table(tableName);
    let permVoucher = null;
    if (table) {
      const existing = await table.get(cleanRecordId);
      const docDate = existing?.date || existing?.expenseDate || existing?.createdAt;
      if (tableName !== 'attendanceLogs' && docDate) {
        await assertDateWritableForAccounting(docDate);
      }
      try {
        if (existing?.voucherNumber && (existing.voucherNumber.startsWith('T-') || existing.voucherNumber.startsWith('t-'))) {
          permVoucher = await promoteVoucherToPermanent(existing.voucherNumber, existing.date || existing.expenseDate);
          await table.update(cleanRecordId, { voucherNumber: permVoucher });
        }
      } catch (vErr) {
        console.warn('Voucher promotion notice:', vErr);
      }
    }

    const updated = await dbApproveRecord(tableName, cleanRecordId, user);
    if (permVoucher) {
      updated.voucherNumber = permVoucher;
    }

    // Automatically align linked internal payroll-deduction loan repayment sub-records
    if (tableName === 'payments' && db.payments) {
      try {
        const linkedSubs = (await db.payments.toArray()).filter(
          (p) =>
            !p.deletedAt &&
            p.type === 'loan_repayment' &&
            p.source !== 'direct_cash' &&
            String(p.settlementReceiptId || '') === String(cleanRecordId) &&
            p.status !== 'approved'
        );
        const nowIso = new Date().toISOString();
        const approverName = user?.full_name || user?.name || user?.username || 'Admin';
        for (const sub of linkedSubs) {
          await db.payments.update(sub.id, {
            status: 'approved',
            approval_status: 'approved',
            approvedAt: nowIso,
            approvedBy: approverName,
            approved_at: nowIso,
            approved_by: user?.id || user?.userId || 'admin',
            approved_by_name: approverName,
            updatedAt: nowIso
          });
        }
      } catch (subErr) {
        console.warn('Linked payroll loan deduction alignment notice:', subErr);
      }
    }

    try {
      if (tableName === 'expenses') {
        await pushExpenseLive(updated);
        window.dispatchEvent(new CustomEvent('workshop-expenses-sync'));
      } else if (tableName === 'payments') {
        await pushPaymentsLive();
        window.dispatchEvent(new CustomEvent('workshop-payments-sync'));
      } else if (tableName === 'attendanceLogs') {
        await pushLogsLive();
        window.dispatchEvent(new CustomEvent('workshop-logs-sync'));
      } else if (tableName === 'accountTransfers') {
        await pushAccountTransferLive(updated);
        window.dispatchEvent(new CustomEvent('workshop-transfers-sync'));
      } else if (tableName === 'treasuryIncomes') {
        await pushTreasuryIncomeLive(updated);
        window.dispatchEvent(new CustomEvent('workshop-incomes-sync'));
      }
      window.dispatchEvent(new CustomEvent('karsync:accounting-sync'));
    } catch (cloudErr) {
      console.warn('Realtime cloud sync deferred after approval:', cloudErr);
    }

    return updated;
  }, [canApprove, user]);

  /**
   * تایید نهایی گروهی اسناد (Batch / Bulk Approval)
   * @param {Array<{ tableName: string, recordId: string | number }>} items
   */
  const batchApproveRecords = useCallback(async (items) => {
    if (!canApprove || !user) {
      const err = new Error('تنها کاربران دارای نقش «مدیر ارشد (Admin)» مجاز به تایید نهایی اسناد هستند.');
      err.statusCode = 403;
      err.code = 'ROLE_UNAUTHORIZED';
      throw err;
    }

    // بررسی قفل سال مالی و ارتقای اسناد موقت به اسناد دائم پیش از تایید
    for (const item of items) {
      const t = db.table(item.tableName);
      const recId = item.tableName === 'accountTransfers' ? String(item.recordId).replace(/_(in|out)$/, '') : item.recordId;
      const rec = await t?.get(recId);
      const recDate = rec?.date || rec?.expenseDate || rec?.createdAt;
      if (item.tableName !== 'attendanceLogs' && recDate) {
        await assertDateWritableForAccounting(recDate);
      }
      try {
        if (rec?.voucherNumber && (rec.voucherNumber.startsWith('T-') || rec.voucherNumber.startsWith('t-'))) {
          const permV = await promoteVoucherToPermanent(rec.voucherNumber, rec.date || rec.expenseDate);
          await t.update(recId, { voucherNumber: permV });
        }
      } catch (_) {}
    }

    const results = await dbBatchApproveRecords(items, user);

    // Align linked internal payroll-deduction loan repayment sub-records for any approved settlements
    const approvedPaymentIds = new Set(
      items.filter((i) => i.tableName === 'payments').map((i) => String(i.recordId))
    );
    if (approvedPaymentIds.size > 0 && db.payments) {
      try {
        const linkedSubs = (await db.payments.toArray()).filter(
          (p) =>
            !p.deletedAt &&
            p.type === 'loan_repayment' &&
            p.source !== 'direct_cash' &&
            approvedPaymentIds.has(String(p.settlementReceiptId || '')) &&
            p.status !== 'approved'
        );
        const nowIso = new Date().toISOString();
        const approverName = user?.full_name || user?.name || user?.username || 'Admin';
        for (const sub of linkedSubs) {
          await db.payments.update(sub.id, {
            status: 'approved',
            approval_status: 'approved',
            approvedAt: nowIso,
            approvedBy: approverName,
            approved_at: nowIso,
            approved_by: user?.id || user?.userId || 'admin',
            approved_by_name: approverName,
            updatedAt: nowIso
          });
        }
      } catch (_) {}
    }

    try {
      await Promise.allSettled([
        pushPaymentsLive(),
        pushAllExpensesToCloud(),
        pushAllAccountTransfersToCloud(),
        pushAllTreasuryIncomesToCloud()
      ]);
      window.dispatchEvent(new CustomEvent('workshop-payments-sync'));
      window.dispatchEvent(new CustomEvent('workshop-expenses-sync'));
      window.dispatchEvent(new CustomEvent('workshop-transfers-sync'));
      window.dispatchEvent(new CustomEvent('workshop-incomes-sync'));
      window.dispatchEvent(new CustomEvent('karsync:accounting-sync'));
    } catch (cloudErr) {
      console.warn('Realtime cloud sync deferred after batch approval:', cloudErr);
    }

    return results;
  }, [canApprove, user]);

  /**
   * صدور سند اصلاحیه برای سند تایید شده (Amendment / Adjustment)
   * @param {string} tableName - 'payments' | 'expenses' | 'treasuryIncomes' | 'accountTransfers'
   * @param {string|number} recordId
   * @param {object} amendmentData - { amount, reason, notes, date }
   */
  const amendRecord = useCallback(async (tableName, recordId, amendmentData) => {
    if (!canApprove || !user) {
      const err = new Error('تنها کاربران دارای نقش «مدیر ارشد (Admin)» مجاز به صدور اصلاحیه اسناد هستند.');
      err.statusCode = 403;
      err.code = 'ROLE_UNAUTHORIZED';
      throw err;
    }

    const tbl = db.table(tableName);
    const cleanId = tableName === 'accountTransfers' ? String(recordId).replace(/_(in|out)$/, '') : recordId;
    const existingRec = tbl ? await tbl.get(cleanId) : null;
    const origDate = existingRec?.date || existingRec?.expenseDate || null;
    const nextDate = amendmentData?.date || origDate;
    if (nextDate || origDate) {
      await assertDateWritableForAccounting(nextDate || origDate, origDate);
    }

    const cleanRecordId = tableName === 'accountTransfers'
      ? String(recordId).replace(/_(in|out)$/, '')
      : recordId;

    const updated = await dbAmendRecord(tableName, cleanRecordId, amendmentData, user);

    try {
      if (tableName === 'expenses') {
        await pushExpenseLive(updated);
        window.dispatchEvent(new CustomEvent('workshop-expenses-sync'));
      } else if (tableName === 'payments') {
        await pushPaymentsLive();
        window.dispatchEvent(new CustomEvent('workshop-payments-sync'));
      } else if (tableName === 'accountTransfers') {
        await pushAccountTransferLive(updated);
        window.dispatchEvent(new CustomEvent('workshop-transfers-sync'));
      } else if (tableName === 'treasuryIncomes') {
        await pushTreasuryIncomeLive(updated);
        window.dispatchEvent(new CustomEvent('workshop-incomes-sync'));
      }
      window.dispatchEvent(new CustomEvent('karsync:accounting-sync'));
    } catch (cloudErr) {
      console.warn('Realtime cloud sync deferred after amendment:', cloudErr);
    }

    return updated;
  }, [canApprove, user]);

  return {
    user,
    currentRole,
    isAdmin: canApprove,
    canApprove,
    canModifyRecord,
    assertRecordMutable,
    isRecordApproved,
    canDeleteWorker,
    approveRecord,
    batchApproveRecords,
    amendRecord,
    setUserRole
  };
}

export default useTwoStageApproval;
