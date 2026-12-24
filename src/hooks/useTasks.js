import { useCallback, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, DEFAULT_PROJECT_ID } from '../db/db';
import { enqueueSyncChange } from '../services/syncOutbox';

function generateTaskId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * 100% Local-First Offline-Capable Tasks Hook.
 * Backed by Dexie `db.tasks` + `useLiveQuery` (0ms UI latency, zero extra WebSocket channels).
 * All mutations are queued via `db.syncOutbox` and synced via the unified workspace delta engine.
 */
export const useTasks = (projectId = null) => {
  const [error, setError] = useState(null);
  const targetPid = projectId || DEFAULT_PROJECT_ID;

  const liveTasks = useLiveQuery(async () => {
    if (!db.tasks) return [];
    const list = await db.tasks.toArray();
    return list
      .filter((t) => !t.deleted_at && !t.deletedAt && (!targetPid || !t.project_id || t.project_id === targetPid))
      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  }, [targetPid]);

  const tasks = useMemo(() => liveTasks || [], [liveTasks]);
  const isLoading = liveTasks === undefined;

  const fetchTasks = useCallback(async () => {
    // Tasks are reactively served from local Dexie; trigger a silent delta pull only if online.
    if (typeof navigator !== 'undefined' && navigator.onLine) {
      try {
        const { pullRemoteChangesSilently } = await import('../services/realtimeSync');
        await pullRemoteChangesSilently(false);
      } catch (_) {}
    }
  }, []);

  const addTask = useCallback(async (taskData) => {
    try {
      setError(null);
      const now = new Date().toISOString();
      const cleanRecord = {
        ...taskData,
        id: taskData.id || generateTaskId(),
        project_id: taskData.project_id || targetPid,
        status: taskData.status || 'not_started',
        priority: taskData.priority || 'medium',
        assignees: Array.isArray(taskData.assignees) ? taskData.assignees : [],
        created_at: taskData.created_at || now,
        updated_at: now,
        deleted_at: null
      };

      if (db.tasks) {
        await db.tasks.put(cleanRecord);
      }
      await enqueueSyncChange({
        entity: 'tasks',
        recordId: cleanRecord.id,
        op: 'upsert',
        data: cleanRecord,
        updatedAt: now
      });

      return { success: true, data: cleanRecord };
    } catch (err) {
      console.error('Error adding task:', err);
      setError(err.message);
      return { success: false, error: err.message };
    }
  }, [targetPid]);

  const updateTask = useCallback(async (taskId, updates) => {
    try {
      setError(null);
      if (!db.tasks) throw new Error('Tasks store not initialized');
      const existing = await db.tasks.get(taskId);
      const now = new Date().toISOString();
      const updated = {
        ...(existing || { id: taskId, project_id: targetPid }),
        ...updates,
        id: taskId,
        project_id: updates.project_id || existing?.project_id || targetPid,
        updated_at: now
      };

      await db.tasks.put(updated);
      await enqueueSyncChange({
        entity: 'tasks',
        recordId: taskId,
        op: 'upsert',
        data: updated,
        updatedAt: now
      });

      return { success: true, data: updated };
    } catch (err) {
      console.error('Error updating task:', err);
      setError(err.message);
      return { success: false, error: err.message };
    }
  }, [targetPid]);

  const deleteTask = useCallback(async (taskId) => {
    try {
      setError(null);
      if (!db.tasks) throw new Error('Tasks store not initialized');
      const now = new Date().toISOString();
      const all = await db.tasks.toArray();
      const targets = all.filter((t) => t.id === taskId || t.parent_id === taskId);

      for (const item of targets) {
        const softDeleted = { ...item, deleted_at: now, updated_at: now };
        await db.tasks.put(softDeleted);
        await enqueueSyncChange({
          entity: 'tasks',
          recordId: item.id,
          op: 'delete',
          data: softDeleted,
          updatedAt: now
        });
      }

      return { success: true };
    } catch (err) {
      console.error('Error deleting task:', err);
      setError(err.message);
      return { success: false, error: err.message };
    }
  }, []);

  const setTasks = useCallback(() => {
    // No-op: tasks are driven reactively by Dexie useLiveQuery
  }, []);

  return {
    tasks,
    setTasks,
    isLoading,
    error,
    fetchTasks,
    addTask,
    updateTask,
    deleteTask
  };
};
