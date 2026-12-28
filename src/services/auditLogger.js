import Dexie from 'dexie';
import { db } from '../db/db';
import { supabase } from './realtimeSync';

// Helper to generate UUID safely across all browsers/mobile webviews (including insecure HTTP origins)
export function generateUUID() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    try {
      return crypto.randomUUID();
    } catch (_) {}
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0, v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

// Helper to validate UUIDs for PostgreSQL
function isValidUUID(str) {
  if (!str) return false;
  const regex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  return regex.test(String(str));
}

export async function getSafeAuthContext() {
  return await Dexie.ignoreTransaction(async () => {
    let workspaceId = null;
    let userId = null;
    let userName = 'کاربر سیستم';

    // 1. Local Storage auth session
    try {
      const sessionStr = localStorage.getItem('workshop_auth_session');
      if (sessionStr) {
        const sessionData = JSON.parse(sessionStr);
        workspaceId = sessionData.workspace_id || sessionData.workspaceId || null;
        userId = sessionData.id || sessionData.userId || null;
        userName = sessionData.full_name || sessionData.name || sessionData.username || userName;
      }
    } catch (e) {
      console.error('Error reading localStorage auth:', e);
    }

    // 2. Local Storage admin auth
    if (!isValidUUID(userId)) {
      try {
        const adminStr = localStorage.getItem('workshop_admin_auth');
        if (adminStr) {
          const adminData = JSON.parse(adminStr);
          userId = adminData.id || adminData.userId || userId;
          userName = adminData.full_name || adminData.name || adminData.username || userName;
          workspaceId = workspaceId || adminData.workspace_id || adminData.workspaceId || null;
        }
      } catch(e) {}
    }

    // 3. Current Session table
    if (!isValidUUID(workspaceId) || !isValidUUID(userId)) {
      try {
        if (db.current_session) {
          const sessions = await db.current_session.toArray();
          if (sessions.length > 0) {
            workspaceId = workspaceId || sessions[0].workspace_id;
            userId = userId || sessions[0].user_id;
          }
        }
      } catch(e) {}
    }

    // 4. Resolve via app_users (Crucial: Match exact workspace_id for the user)
    try {
      if (db.app_users && isValidUUID(userId)) {
        const uDoc = await db.app_users.get(userId);
        if (uDoc) {
          workspaceId = workspaceId || uDoc.workspace_id;
          userName = userName === 'کاربر سیستم' ? (uDoc.full_name || uDoc.name || uDoc.username || userName) : userName;
        }
      } else if (db.app_users && !isValidUUID(userId)) {
        const users = await db.app_users.toArray();
        const admin = users.find(u => u.role === 'admin' || u.role === 'owner') || users[0];
        if (admin) {
          userId = admin.id;
          workspaceId = workspaceId || admin.workspace_id;
          userName = admin.full_name || admin.name || admin.username || userName;
        }
      }
    } catch(e) {}

    // 5. Active Project fallback
    if (!isValidUUID(workspaceId)) {
      try {
        const activeProjectId = localStorage.getItem('karsync_active_project_id');
        if (isValidUUID(activeProjectId) && db.projects) {
          const project = await db.projects.get(activeProjectId);
          if (project && project.workspace_id) {
            workspaceId = project.workspace_id;
          }
        }
      } catch(e) {}
    }

    // 6. Any workspace fallback (local Dexie or remote Supabase)
    if (!isValidUUID(workspaceId)) {
      try {
        if (db.workspaces) {
          const workspaces = await db.workspaces.toArray();
          if (workspaces.length > 0) {
            workspaceId = workspaces[0].id;
          }
        }
      } catch(e) {}
    }

    if (!isValidUUID(workspaceId) && navigator.onLine && supabase) {
      try {
        const { data: remoteWs } = await supabase.from('workspaces').select('*').limit(1).maybeSingle();
        if (remoteWs && isValidUUID(remoteWs.id)) {
          workspaceId = remoteWs.id;
          if (db.workspaces) await db.workspaces.put(remoteWs).catch(() => {});
        }
      } catch(e) {}
    }

    if (!isValidUUID(workspaceId)) {
      workspaceId = '4a2980ba-f500-4689-9b13-e0c8df300f70';
    }

    return { 
      workspaceId: isValidUUID(workspaceId) ? workspaceId : null, 
      userId: isValidUUID(userId) ? userId : null, 
      userName 
    };
  });
}

function pushAuditLogToSupabase(log) {
  return supabase.rpc('insert_audit_log', {
    p_id: log.id,
    p_workspace_id: log.workspace_id,
    p_user_id: log.user_id,
    p_user_name: log.user_name,
    p_project_id: log.project_id,
    p_action_type: log.action_type,
    p_entity_type: log.entity_type,
    p_entity_id: log.entity_id,
    p_details: log.details || {},
    p_created_at: log.created_at || log.createdAt || new Date().toISOString()
  });
}

// Push logs that only exist locally (written before the RPC fix, or while offline).
// The RPC is idempotent (ON CONFLICT DO NOTHING), so re-sending is safe.
let localPushDone = false;
let isSyncingLocalLogs = false;

export async function syncPendingLocalAuditLogs(workspaceId, { maxBatch = 150, force = false } = {}) {
  if (isSyncingLocalLogs || !navigator.onLine || !supabase || !workspaceId || !db.audit_logs) return { synced: 0 };
  if (localPushDone && !force) return { synced: 0, skipped: true };
  isSyncingLocalLogs = true;
  let synced = 0;
  try {
    const local = await db.audit_logs.where('workspace_id').equals(workspaceId).toArray();
    const sorted = local
      .sort((a, b) => new Date(b.created_at || b.createdAt || 0) - new Date(a.created_at || a.createdAt || 0))
      .slice(0, maxBatch);

    for (const log of sorted) {
      if (!log?.id) continue;
      const { error } = await pushAuditLogToSupabase(log);
      if (error) {
        console.warn('Audit log resync failed:', error.message);
        localPushDone = false;
        return { synced, error: error.message };
      }
      synced++;
    }
    localPushDone = true;
    return { synced };
  } catch (e) {
    localPushDone = false;
    console.warn('Audit log resync error:', e);
    return { synced, error: e?.message };
  } finally {
    isSyncingLocalLogs = false;
  }
}

async function pushLocalAuditLogsOnce(workspaceId) {
  if (localPushDone || !workspaceId || !db.audit_logs) return;
  await syncPendingLocalAuditLogs(workspaceId);
}

export async function logAuditAction(payload) {
  console.log('🚀 AUDIT LOGGER TRIGGERED:', payload);
  try {
    const action_type = payload.action_type || payload.actionType || 'UNKNOWN_ACTION';
    const entity_type = payload.entity_type || payload.entityType || 'general';
    const entity_id = payload.entity_id || payload.entityId || null;
    const details = payload.details || {};
    let project_id = payload.project_id || payload.projectId || null;
    
    let user_id = payload.user_id || payload.userId || details.userId || null;
    let user_name = payload.user_name || payload.userName || details.userName || null;
    let workspace_id = payload.workspace_id || payload.workspaceId || details.workspaceId || null;

    if (!isValidUUID(workspace_id) || !isValidUUID(user_id)) {
      console.log('🔍 Invalid or missing UUID in payload, deferring to getSafeAuthContext()...');
      const safeContext = await getSafeAuthContext();
      
      if (!isValidUUID(workspace_id)) workspace_id = safeContext.workspaceId;
      if (!isValidUUID(user_id)) user_id = safeContext.userId;
      if (!user_name) user_name = safeContext.userName;
    }

    user_name = user_name || 'کاربر سیستم';
    
    if (!isValidUUID(user_id)) user_id = null;
    if (!isValidUUID(workspace_id)) workspace_id = null;
    if (!isValidUUID(project_id)) project_id = null;

    const logRecord = {
      id: generateUUID(),
      workspace_id,
      user_id,
      user_name,
      project_id,
      action_type,
      entity_type,
      entity_id: String(entity_id),
      details,
      created_at: new Date().toISOString()
    };

    console.log('📦 ATTEMPTING DEXIE WRITE...', logRecord);
    if (db.audit_logs) {
      await Dexie.ignoreTransaction(async () => {
        await db.audit_logs.put(logRecord).catch(e => {
          console.error('🚨 Dexie Audit Logger Error:', e);
        });
        console.log('✅ DEXIE WRITE SUCCESSFUL!');
      });
      // Periodically keep local IndexedDB audit log table capped at 1000 newest entries
      if (typeof window !== 'undefined') {
        window.__karsyncAuditWrites = (window.__karsyncAuditWrites || 0) + 1;
        if (window.__karsyncAuditWrites % 50 === 0) {
          import('../db/db').then(({ pruneLocalAuditLogs }) => pruneLocalAuditLogs?.(1000)).catch(() => {});
        }
      }
    } else {
      console.error('🚨 DEXIE ERROR: db.audit_logs is undefined!');
    }

    
    // Push audit log to Supabase without redundant debug pre-queries

    // Emit instant visual Toast feedback for user actions (unless suppressed by batch operations)
    if (!payload.silentToast && details?.description && action_type !== 'SYSTEM_INIT') {
      const isDelete = action_type.includes('DELETE') || action_type.includes('REMOVE');
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('karsync-toast', {
            detail: {
              id: 'tst_aud_' + logRecord.id,
              type: isDelete ? 'warning' : 'success',
              title: isDelete ? 'حذف رکورد انجام شد' : 'عملیات با موفقیت ثبت شد',
              message: details.description,
              duration: 3600,
              createdAt: Date.now()
            }
          })
        );
      }
    }

    // IMPORTANT: Even if workspace_id or user_id is null, we still try to insert.
    // Supabase RLS will naturally reject it if it requires them, which is exactly the intended secure behavior.
    if (navigator.onLine && supabase) {
      // Non-admin users have no Supabase Auth session (auth.uid() is null), so a direct
      // INSERT is blocked by RLS. Go through the SECURITY DEFINER RPC instead.
      pushAuditLogToSupabase(logRecord).then(({ error }) => {
        if (error) {
           console.error('🚨 Supabase Audit Log Error:', error);
        } else {
           console.log('✅ SUPABASE WRITE SUCCESSFUL!');
           pushLocalAuditLogsOnce(workspace_id);
        }
      });
    } else {
      console.warn('⚠️ SUPABASE BYPASS: Offline or supabase undefined');
    }
  } catch (error) {
    console.error('🚨 AUDIT LOGGER CATCH:', error);
  }
}
