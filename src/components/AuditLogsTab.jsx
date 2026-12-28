import React, { useState, useEffect } from 'react';
import { db } from '../db/db';
import { supabase, getActiveSessionToken, isRpcUnavailableError } from '../services/realtimeSync';
import { Activity, Clock, Search, Filter, Eye, ChevronDown } from 'lucide-react';
import { usePermissions } from '../context/AuthContext';
import { useProject } from '../context/ProjectContext';
import { logAuditAction, syncPendingLocalAuditLogs } from '../services/auditLogger';
import { useLanguage } from '../i18n/LanguageContext';

const isAttendanceLog = (log) =>
  log.action_type === 'CREATE_ATTENDANCE' || log.action_type === 'EDIT_ATTENDANCE';
const isExpenseLog = (log) =>
  log.action_type === 'CREATE_EXPENSE' || log.action_type === 'EDIT_EXPENSE';

const AUDIT_LOGS_COPY = {
  fa: {
    systemInitMessage: 'سیستم ممیزی کارگاه فعال شد',
    searchPlaceholder: 'جستجو نام متصدی...',
    allActivities: 'همه فعالیت‌ها',
    userActivities: 'فعالیت کاربران',
    attendanceActivities: 'ورود و خروج / حضور',
    financialActivities: 'مالی و هزینه‌ها',
    systemActivities: 'سیستم',
    noActivitiesYet: 'هنوز فعالیتی ثبت نشده است',
    noActivitiesDesc: 'پس از انجام عملیات، تاریخچه در اینجا نمایش داده می‌شود.',
    viewInAttendance: 'مشاهده در گزارش کارکرد',
    viewInExpenses: 'مشاهده در هزینه‌ها',
    systemActionExecuted: 'عملیات سیستمی انجام شد',
    justNow: 'لحظاتی پیش'
  },
  ku: {
    systemInitMessage: 'سیستەمی تۆماری چاودێری کارگە چالاک کرا',
    searchPlaceholder: 'گەڕان بەدوای ناوی بەکارهێنەر...',
    allActivities: 'تەواوی چالاکییەکان',
    userActivities: 'چالاکی بەکارهێنەران',
    attendanceActivities: 'هاتن و چوون / ئامادەبوون',
    financialActivities: 'دارایی و خەرجییەکان',
    systemActivities: 'سیستەم',
    noActivitiesYet: 'هێشتا هیچ چالاکییەک تۆمار نەکراوە',
    noActivitiesDesc: 'دوای ئەنجامدانی کردارەکان، مێژوو لێرەدا پیشان دەدرێت.',
    viewInAttendance: 'بینین لە ڕاپۆرتی کارکردن',
    viewInExpenses: 'بینین لە خەرجییەکان',
    systemActionExecuted: 'کرداری سیستەمی ئەنجامدرا',
    justNow: 'کەمێک لەمەوبەر'
  },
  en: {
    systemInitMessage: 'Workshop audit logging initialized',
    searchPlaceholder: 'Search operator name...',
    allActivities: 'All Activities',
    userActivities: 'User Activities',
    attendanceActivities: 'Attendance & Time Logs',
    financialActivities: 'Financial & Expenses',
    systemActivities: 'System',
    noActivitiesYet: 'No activities logged yet',
    noActivitiesDesc: 'Once actions are performed, history will appear here.',
    viewInAttendance: 'View in Attendance Report',
    viewInExpenses: 'View in Expenses',
    systemActionExecuted: 'System action executed',
    justNow: 'Just now'
  }
};

export default function AuditLogsTab({ workspaceId }) {
  const { language, direction } = useLanguage();
  const langKey = language === 'fa' ? 'fa' : language === 'ku' ? 'ku' : 'en';
  const c = AUDIT_LOGS_COPY[langKey] || AUDIT_LOGS_COPY.fa;

  const { currentUser } = usePermissions();
  const { currentProject, switchProject, closeGlobalSettings } = useProject();
  const [logs, setLogs] = useState([]);
  const [filterType, setFilterType] = useState('all');
  const [filterUser, setFilterUser] = useState('');

  const effectiveWorkspaceId = workspaceId || currentUser?.workspace_id;

  useEffect(() => {
    if (effectiveWorkspaceId) {
      loadLogs();
      const channel = supabase.channel('public:audit_logs')
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'audit_logs', filter: `workspace_id=eq.${effectiveWorkspaceId}` }, payload => {
          setLogs(prev => prev.some(l => l.id === payload.new.id) ? prev : [payload.new, ...prev]);
          if (db.audit_logs) db.audit_logs.put(payload.new).catch(()=>{});
        })
        .subscribe();
      return () => {
        supabase.removeChannel(channel);
      };
    }
  }, [effectiveWorkspaceId]);

  const loadLogs = async () => {
    try {
      // 1. Try local first
      let localLogs = [];
      if (db.audit_logs) {
        localLogs = await db.audit_logs?.where('workspace_id').equals(effectiveWorkspaceId).toArray() || [];
        localLogs.sort((a,b) => new Date(b.created_at || b.createdAt) - new Date(a.created_at || a.createdAt));

        const orphanLogs = await db.audit_logs?.where('workspace_id').equals('local-offline-workspace').toArray() || [];
        if (orphanLogs.length > 0) {
          const updated = orphanLogs.map(l => ({ ...l, workspace_id: effectiveWorkspaceId }));
          await db.audit_logs.bulkPut(updated);
          localLogs = [...updated, ...localLogs].sort((a,b) => new Date(b.created_at || b.createdAt) - new Date(a.created_at || a.createdAt));
        }
      }

      if (localLogs.length > 0) {
        setLogs(localLogs);
      }

      // 2. Push any unsynced local logs via SECURITY DEFINER RPC, then pull latest 200 rows from server
      if (navigator.onLine) {
        await syncPendingLocalAuditLogs(effectiveWorkspaceId, { maxBatch: 150, force: true }).catch(() => {});

        let remoteRows = null;
        let fetchError = null;

        // Primary path: SECURITY DEFINER RPC (works for both Owner JWT & Staff 30-day session token)
        const { data: rpcRes, error: rpcErr } = await supabase.rpc('karsync_fetch_audit_logs', {
          p_session_token: getActiveSessionToken(),
          p_limit: 200
        });

        if (!rpcErr && rpcRes?.ok && Array.isArray(rpcRes.logs)) {
          remoteRows = rpcRes.logs;
        } else if (isRpcUnavailableError(rpcErr) || !rpcRes?.ok) {
          // Fallback path: direct SELECT (works for authenticated owner)
          const { data, error } = await supabase.from('audit_logs')
            .select('*')
            .eq('workspace_id', effectiveWorkspaceId)
            .order('created_at', { ascending: false })
            .limit(200);
          remoteRows = data;
          fetchError = error;
        }

        if (fetchError) console.error('Failed to fetch audit logs from Supabase:', fetchError);

        if (remoteRows && remoteRows.length > 0) {
          // Merge server + local by id so neither backfilled server rows nor offline local rows are dropped
          const byId = new Map();
          [...localLogs, ...remoteRows].forEach(l => {
            if (l?.id) byId.set(l.id, l);
          });
          const merged = [...byId.values()].sort(
            (a, b) => new Date(b.created_at || b.createdAt) - new Date(a.created_at || a.createdAt)
          );
          setLogs(merged);
          if (db.audit_logs) await db.audit_logs.bulkPut(remoteRows).catch(() => {});
        } else if (localLogs.length === 0) {
          // Auto-seed initial log if completely empty
          await logAuditAction({
            actionType: 'SYSTEM_INIT',
            entityType: 'WORKSPACE',
            entityId: effectiveWorkspaceId,
            details: { message: c.systemInitMessage }
          });
          setTimeout(loadLogs, 1000);
        }
      }
    } catch (err) {
      console.error('Failed to load audit logs:', err);
    }
  };

  // Jump from a log entry to the original activity.
  const openLogTarget = async (log) => {
    if (log.project_id && currentProject?.id && String(log.project_id) !== String(currentProject.id)) {
      try { switchProject?.(log.project_id); } catch (_) {}
    }

    if (isAttendanceLog(log)) {
      let date = log.details?.date;
      if (!date && log.entity_id && db.attendanceLogs) {
        try {
          const rec = await db.attendanceLogs.get(log.entity_id);
          date = rec?.date;
        } catch (_) {}
      }
      if (!date) return;
      closeGlobalSettings?.();
      window.dispatchEvent(new CustomEvent('karsync-open-attendance-day', { detail: { date } }));
      return;
    }

    if (isExpenseLog(log)) {
      closeGlobalSettings?.();
      window.dispatchEvent(new CustomEvent('navigateApp', { detail: { tab: 'expenses' } }));
    }
  };

  const getTimeAgo = (dateString) => {
    try {
      const locale = language === 'fa' ? 'fa' : language === 'ku' ? 'ckb' : 'en';
      const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
      const diff = new Date().getTime() - new Date(dateString).getTime();
      const days = Math.round(diff / (1000 * 60 * 60 * 24));
      const hours = Math.round(diff / (1000 * 60 * 60));
      const mins = Math.round(diff / (1000 * 60));

      if (days > 0) return rtf.format(-days, 'day');
      if (hours > 0) return rtf.format(-hours, 'hour');
      if (mins > 0) return rtf.format(-mins, 'minute');
    } catch (_) {}
    return c.justNow;
  };

  const filteredLogs = logs.filter(log => {
    if (filterType !== 'all') {
      const typeStr = (log.action_type || '').toUpperCase();
      if (filterType === 'USER' && !typeStr.includes('USER')) return false;
      if (filterType === 'ATTENDANCE' && !typeStr.includes('ATTENDANCE')) return false;
      if (
        filterType === 'FINANCIAL' &&
        !typeStr.includes('EXPENSE') &&
        !typeStr.includes('PAYMENT') &&
        !typeStr.includes('SETTLEMENT') &&
        !typeStr.includes('LOAN') &&
        !typeStr.includes('CHEQUE') &&
        !typeStr.includes('CONTRACT') &&
        !typeStr.includes('INCOME') &&
        !typeStr.includes('TRANSFER') &&
        !typeStr.includes('FINANCIAL_YEAR')
      ) return false;
      if (filterType === 'SYSTEM' && !typeStr.includes('SYSTEM')) return false;
    }
    if (filterUser && !log.user_name?.toLowerCase().includes(filterUser.toLowerCase())) return false;
    return true;
  });

  return (
    <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden" dir={direction}>
      {/* Filters */}
      <div className="p-3 border-b border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute end-3 top-2.5 w-4 h-4 text-slate-400 pointer-events-none" />
          <input 
            type="text" 
            placeholder={c.searchPlaceholder} 
            value={filterUser}
            onChange={e => setFilterUser(e.target.value)}
            className="w-full ps-3 pe-9 py-2 bg-slate-100 dark:bg-slate-900 border-transparent focus:border-blue-500 rounded-xl text-xs"
          />
        </div>
        <div className="relative flex-1 sm:max-w-[200px]">
          <Filter className="absolute end-3 top-2.5 w-4 h-4 text-slate-400 pointer-events-none" />
          <select
            value={filterType}
            onChange={e => setFilterType(e.target.value)}
            className="w-full ps-3 pe-9 py-2 bg-slate-100 dark:bg-slate-900 border-transparent focus:border-blue-500 rounded-xl text-xs appearance-none"
          >
            <option value="all">{c.allActivities}</option>
            <option value="USER">{c.userActivities}</option>
            <option value="ATTENDANCE">{c.attendanceActivities}</option>
            <option value="FINANCIAL">{c.financialActivities}</option>
            <option value="SYSTEM">{c.systemActivities}</option>
          </select>
        </div>
      </div>

      {/* Timeline */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {filteredLogs.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-slate-500 dark:text-slate-400">
            <Activity className="w-12 h-12 mb-3 opacity-20 text-blue-500" />
            <h3 className="font-bold text-slate-700 dark:text-slate-300 mb-1">{c.noActivitiesYet}</h3>
            <p className="text-xs">{c.noActivitiesDesc}</p>
          </div>
        ) : (
          <div className="relative border-s-2 border-blue-100 dark:border-blue-900/30 ps-4 ms-2 space-y-6">
            {filteredLogs.map(log => (
              <div key={log.id} className="relative">
                <div className="absolute -start-[23px] top-1 w-2.5 h-2.5 rounded-full bg-blue-500 ring-4 ring-slate-50 dark:ring-slate-900"></div>
                <div className="bg-white dark:bg-slate-800 p-3 rounded-xl border border-slate-100 dark:border-slate-700/50 shadow-sm transition-all hover:shadow-md">
                  <div className="flex justify-between items-start mb-2">
                    <span className="text-xs font-bold text-slate-800 dark:text-white flex items-center gap-1.5">
                      <Activity className="w-3.5 h-3.5 text-blue-500" />
                      {log.user_name}
                    </span>
                    <div className="flex items-center gap-3">
                      {(isAttendanceLog(log) || isExpenseLog(log)) && (
                        <button
                          onClick={() => openLogTarget(log)}
                          className="text-blue-500 hover:text-blue-600 dark:text-blue-400 p-1 rounded hover:bg-blue-50 dark:hover:bg-blue-500/20 transition-colors"
                          title={isAttendanceLog(log) ? c.viewInAttendance : c.viewInExpenses}
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                      )}
                      <span className="text-[10px] text-slate-400 flex items-center gap-1" dir="ltr">
                        {getTimeAgo(log.created_at)} <Clock className="w-3 h-3" />
                      </span>
                    </div>
                  </div>
                  <details className="group cursor-pointer">
                    <summary className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed font-medium list-none flex items-center gap-2">
                      <ChevronDown className="w-3.5 h-3.5 text-slate-400 transition-transform group-open:-rotate-180" />
                      {log.details?.description || log.details?.message || c.systemActionExecuted}
                    </summary>
                    <div className="mt-2 pl-5 text-[10px] text-slate-500 dark:text-slate-400 space-y-1 bg-slate-50 dark:bg-slate-900/50 p-2 rounded-lg border border-slate-100 dark:border-slate-800">
                      {Object.entries(log.details || {}).map(([key, value]) => {
                         if (key === 'description' || key === 'message') return null;
                         return (
                           <div key={key} className="flex gap-2">
                             <span className="font-semibold">{key}:</span>
                             <span>{String(value)}</span>
                           </div>
                         );
                      })}
                    </div>
                  </details>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
