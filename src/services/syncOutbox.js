import { db } from '../db/db';
import { emitToast } from '../context/NotificationContext';

const PROTECTED_ENTITIES = new Set([
  'attendance_logs',
  'payments',
  'expenses',
  'loans',
  'cheques',
  'contracts',
  'treasury_incomes',
  'account_transfers'
]);

let flushTimer = null;
let isFlushing = false;
let registeredBatchFlusher = null;
let registeredAttachmentUploader = null;

function getActiveLang() {
  try {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem('workshop_lang') || localStorage.getItem('karsync_language') || 'fa';
    }
  } catch (_) {}
  return 'fa';
}

function getConflictToastCopy(entity) {
  const lang = getActiveLang();
  if (lang === 'en') {
    return {
      title: 'Sync Conflict Protected',
      message: `A settled or approved record (${entity}) was preserved from an older offline change.`
    };
  }
  if (lang === 'ku') {
    return {
      title: 'پاراستنی تێکچوونی هاوکاتکردن',
      message: `تۆمارێکی پاکتاوکراو یان پەسەندکراو (${entity}) لە گۆڕانکارییەکی کۆنی ئۆفلاین پارێزرا.`
    };
  }
  return {
    title: 'محافظت از تعارض همگام‌سازی',
    message: `یک رکورد تسویه‌شده یا تاییدشده (${entity}) در برابر ویرایش قدیمی‌تر آفلاین محافظت شد.`
  };
}

/**
 * Registers the network batch flusher and attachment uploader from realtimeSync.js
 * to avoid circular module imports.
 */
export function registerOutboxHandlers({ flushBatch, uploadDataUrl } = {}) {
  if (typeof flushBatch === 'function') registeredBatchFlusher = flushBatch;
  if (typeof uploadDataUrl === 'function') registeredAttachmentUploader = uploadDataUrl;
}

/**
 * Determines if a record has settled/approved financial status that must never
 * be silently rolled back by a stale offline edit.
 */
export function hasProtectedFinancialState(record) {
  if (!record || typeof record !== 'object') return false;
  return Boolean(
    record.isSettled === true ||
    record.is_settled === true ||
    record.approval_status === 'approved' ||
    record.status === 'approved'
  );
}

/**
 * Enqueues a local mutation in IndexedDB `syncOutbox` immediately so offline
 * creations, edits, and deletions are guaranteed to sync when back online.
 */
export async function enqueueSyncChange({ entity, recordId, op = 'upsert', data = null, updatedAt = null }) {
  if (!entity || !recordId || !db.syncOutbox) return null;
  const id = `${entity}:${String(recordId)}`;
  const ts = updatedAt || data?.updatedAt || data?.updated_at || new Date().toISOString();

  const entry = {
    id,
    entity,
    recordId: String(recordId),
    op,
    data,
    updatedAt: ts,
    retries: 0,
    queuedAt: new Date().toISOString()
  };

  try {
    await db.syncOutbox.put(entry);
  } catch (err) {
    console.warn('[SyncOutbox] Failed to enqueue change:', err);
  }

  scheduleOutboxFlush();
  return entry;
}

/**
 * Queues an offline compressed Base64 attachment image for automatic upload to
 * Supabase Storage (`expense-receipts`) once internet connectivity returns.
 */
export async function enqueueAttachmentUpload({ targetTable, recordId, fieldName, dataUrl, prefix = 'receipt' }) {
  if (!targetTable || !recordId || !fieldName || !dataUrl || !db.syncOutbox) return null;
  if (!String(dataUrl).startsWith('data:image/')) return null;

  const id = `attachment:${targetTable}:${String(recordId)}:${fieldName}`;
  const entry = {
    id,
    entity: 'attachment',
    recordId: String(recordId),
    op: 'upload',
    data: { targetTable, recordId: String(recordId), fieldName, dataUrl, prefix },
    updatedAt: new Date().toISOString(),
    retries: 0,
    queuedAt: new Date().toISOString()
  };

  try {
    await db.syncOutbox.put(entry);
  } catch (err) {
    console.warn('[SyncOutbox] Failed to enqueue attachment:', err);
  }

  scheduleOutboxFlush(1200);
  return entry;
}

export async function removeOutboxEntry(entity, recordId) {
  if (!db.syncOutbox || !entity || !recordId) return;
  try {
    await db.syncOutbox.delete(`${entity}:${String(recordId)}`);
  } catch (_) {}
}

export async function getOutboxCount() {
  if (!db.syncOutbox) return 0;
  try {
    return await db.syncOutbox.count();
  } catch {
    return 0;
  }
}

export function scheduleOutboxFlush(delayMs = 450) {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushSyncOutbox().catch(() => {});
  }, delayMs);
}

/**
 * Financial Guard LWW reconciliation between local and remote records.
 * Returns { winner: 'local' | 'remote', record, conflictDetected: boolean }
 */
export async function reconcileIncomingWithFinancialGuard(entity, localRec, remoteRec, logConflictFn = null) {
  if (!localRec) return { winner: 'remote', record: remoteRec, conflictDetected: false };
  if (!remoteRec) return { winner: 'local', record: localRec, conflictDetected: false };

  const localTs = new Date(localRec.updatedAt || localRec.updated_at || localRec.createdAt || 0).getTime() || 0;
  const remoteTs = new Date(remoteRec.updatedAt || remoteRec.updated_at || remoteRec.createdAt || 0).getTime() || 0;

  if (PROTECTED_ENTITIES.has(entity)) {
    const localProtected = hasProtectedFinancialState(localRec);
    const remoteProtected = hasProtectedFinancialState(remoteRec);
    const remoteIsAmendment = Boolean(remoteRec.isAmended);
    const localIsAmendment = Boolean(localRec.isAmended);

    // Protect locally settled/approved record from older unsettled remote version
    if (localProtected && !remoteProtected && !remoteIsAmendment && remoteTs <= localTs) {
      await enqueueSyncChange({ entity, recordId: localRec.id, op: 'upsert', data: localRec });
      return { winner: 'local', record: localRec, conflictDetected: true };
    }

    // Protect remotely settled/approved record from stale unsettled offline edit in outbox
    if (remoteProtected && !localProtected && !localIsAmendment && localTs < remoteTs) {
      await removeOutboxEntry(entity, remoteRec.id);
      const copy = getConflictToastCopy(entity);
      emitToast({
        type: 'warning',
        title: copy.title,
        message: copy.message,
        duration: 5000
      });
      if (typeof logConflictFn === 'function') {
        logConflictFn({
          actionType: 'SYNC_CONFLICT_PROTECTED',
          entityType: entity,
          entityId: String(remoteRec.id),
          details: {
            reason: 'Settled/approved document protected from stale offline overwrite',
            localUpdatedAt: localRec.updatedAt || localRec.updated_at || null,
            remoteUpdatedAt: remoteRec.updatedAt || remoteRec.updated_at || null
          },
          silentToast: true
        }).catch(() => {});
      }
      return { winner: 'remote', record: remoteRec, conflictDetected: true };
    }
  }

  if (remoteTs >= localTs) {
    return { winner: 'remote', record: remoteRec, conflictDetected: false };
  }
  return { winner: 'local', record: localRec, conflictDetected: false };
}

/**
 * Flushes pending offline mutations (and queued Storage image uploads) to the server.
 * Leaves items in `syncOutbox` safely if offline, unauthenticated, or if Step 1 SQL RPC
 * has not yet been deployed on Supabase.
 */
export async function flushSyncOutbox() {
  if (isFlushing || !db.syncOutbox) return { flushed: 0, skipped: true };
  if (typeof navigator !== 'undefined' && !navigator.onLine) return { flushed: 0, offline: true };
  if (!registeredBatchFlusher) return { flushed: 0, noHandler: true };

  isFlushing = true;
  try {
    const entries = await db.syncOutbox.toArray();
    if (entries.length === 0) return { flushed: 0 };

    // 1. Upload queued offline attachments first (max 5 per pass to stay lightweight)
    const attachmentItems = entries.filter((e) => e.entity === 'attachment' && (e.retries || 0) < 5).slice(0, 5);
    if (attachmentItems.length > 0 && typeof registeredAttachmentUploader === 'function') {
      for (const att of attachmentItems) {
        try {
          const { targetTable, recordId, fieldName, dataUrl, prefix } = att.data || {};
          const uploadedUrl = await registeredAttachmentUploader(dataUrl, prefix);
          if (uploadedUrl && /^https?:\/\//i.test(uploadedUrl)) {
            const tbl = db.table(targetTable);
            if (tbl) {
              const existing = await tbl.get(recordId);
              if (existing) {
                const updated = {
                  ...existing,
                  [fieldName]: uploadedUrl,
                  updatedAt: new Date().toISOString()
                };
                await tbl.put(updated);
                const entityMap = {
                  expenses: 'expenses',
                  cheques: 'cheques',
                  payments: 'payments'
                };
                const mappedEntity = entityMap[targetTable] || targetTable;
                await enqueueSyncChange({ entity: mappedEntity, recordId, op: 'upsert', data: updated });
              }
            }
            await db.syncOutbox.delete(att.id);
          } else {
            await db.syncOutbox.update(att.id, { retries: (att.retries || 0) + 1 });
          }
        } catch (_) {
          await db.syncOutbox.update(att.id, { retries: (att.retries || 0) + 1 }).catch(() => {});
        }
      }
    }

    // 2. Push row mutations & setting docs in a single batch
    const freshEntries = await db.syncOutbox.toArray();
    const rowMutations = freshEntries.filter((e) => e.entity !== 'attachment' && e.entity !== 'setting_doc');
    const settingDocs = freshEntries.filter((e) => e.entity === 'setting_doc');

    if (rowMutations.length === 0 && settingDocs.length === 0) {
      return { flushed: attachmentItems.length };
    }

    const res = await registeredBatchFlusher({ rowMutations, settingDocs });

    if (res && res.ok) {
      const idsToRemove = [
        ...rowMutations.map((e) => e.id),
        ...settingDocs.map((e) => e.id)
      ];
      if (idsToRemove.length > 0) {
        await db.syncOutbox.bulkDelete(idsToRemove);
      }

      // Apply any server-side conflict winners back to Dexie so UI stays accurate
      if (Array.isArray(res.conflicts) && res.conflicts.length > 0) {
        const entityToTable = {
          workers: 'workers',
          attendance_logs: 'attendanceLogs',
          payments: 'payments',
          expenses: 'expenses',
          loans: 'loans',
          cheques: 'cheques',
          chequebooks: 'chequebooks',
          contracts: 'contracts',
          treasury_incomes: 'treasuryIncomes',
          account_transfers: 'accountTransfers',
          tasks: 'tasks'
        };
        for (const conflict of res.conflicts) {
          const tableName = entityToTable[conflict.entity];
          if (tableName && conflict.server_record && conflict.server_record.id) {
            try {
              const tbl = db.table(tableName);
              await tbl.put(conflict.server_record);
            } catch (_) {}
          }
        }
        const copy = getConflictToastCopy(res.conflicts[0].entity || '');
        emitToast({
          type: 'warning',
          title: copy.title,
          message: copy.message,
          duration: 5000
        });
      }

      return { flushed: idsToRemove.length, conflicts: res.conflicts || [] };
    }

    // If RPC not deployed yet (Step 1 SQL pending), keep entries safely without incrementing retry penalty
    if (res?.rpcUnavailable) {
      return { flushed: 0, rpcUnavailable: true };
    }

    // Otherwise increment retries cleanly
    for (const item of [...rowMutations, ...settingDocs]) {
      await db.syncOutbox.update(item.id, { retries: (item.retries || 0) + 1 }).catch(() => {});
    }
    return { flushed: 0, error: res?.error || 'batch_failed' };
  } catch (err) {
    console.warn('[SyncOutbox] Flush error:', err);
    return { flushed: 0, error: err?.message };
  } finally {
    isFlushing = false;
  }
}
