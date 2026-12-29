import { supabase } from './realtimeSync';

/**
 * KarSync Unified User Preferences Cloud Sync Engine
 * --------------------------------------------------
 * Persists every personal Global Settings preference to both localStorage (instant offline)
 * and Supabase `settings` table under `user_prefs_<userId>` so settings survive browser
 * resets, app reopens, and seamlessly sync across all devices/browsers.
 */

export const USER_PREFS_EVENT = 'karsync-user-prefs-hydrated';
const USER_PREFS_LOCAL_TS_KEY = 'karsync_user_prefs_updated_at';
const USER_PREFS_ACTIVE_USER_KEY = 'karsync_user_prefs_active_uid';

export const PREF_STORAGE_KEYS = {
  autoLockMinutes: 'workshop_auto_lock_minutes',
  notificationSettings: 'karsync_notification_settings_v1',
  printPrefs: 'karsync_print_preferences',
  theme: 'karsync_theme',
  themeLegacy1: 'theme',
  themeLegacy2: 'workshop_theme',
  language: 'karsync_language',
  languageLegacy: 'workshop_lang',
  timeFormat: 'karsync_time_format',
  timezone: 'karsync_timezone',
  calendarType: 'karsync_calendar_type',
  numberFormat: 'karsync_number_format',
  autoBackupEnabled: 'karsync_auto_backup_enabled',
  autoBackupInterval: 'karsync_auto_backup_interval_days',
  autoBackupMax: 'karsync_auto_backup_max_snapshots'
};

let activeUserId = null;
let pushTimer = null;
let pendingPatch = {};
let isHydratingFromCloud = false;

function getSettingKey(uid) {
  return `user_prefs_${uid}`;
}

export function setPreferencesActiveUser(uid) {
  activeUserId = uid || null;
  try {
    if (uid) {
      localStorage.setItem(USER_PREFS_ACTIVE_USER_KEY, String(uid));
    }
  } catch (_) {}
}

function getEffectiveUserId(overrideUid = null) {
  if (overrideUid) return String(overrideUid);
  if (activeUserId) return String(activeUserId);
  try {
    const saved = localStorage.getItem(USER_PREFS_ACTIVE_USER_KEY);
    if (saved) return saved;
    const rawSession = localStorage.getItem('workshop_auth_session');
    if (rawSession) {
      const parsed = JSON.parse(rawSession);
      if (parsed?.id) return String(parsed.id);
    }
  } catch (_) {}
  return null;
}

function safeParseJson(raw, fallback = null) {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/**
 * Snapshot all personal Global Settings currently stored in localStorage.
 */
export function collectLocalPreferencesSnapshot() {
  try {
    const autoLockRaw = localStorage.getItem(PREF_STORAGE_KEYS.autoLockMinutes);
    const autoLockParsed =
      autoLockRaw !== null && autoLockRaw !== '' ? Number(autoLockRaw) : undefined;
    const autoLockMinutes =
      autoLockParsed !== undefined && Number.isFinite(autoLockParsed) && autoLockParsed >= 0
        ? autoLockParsed
        : undefined;

    const notificationSettings = safeParseJson(
      localStorage.getItem(PREF_STORAGE_KEYS.notificationSettings),
      undefined
    );
    const printPrefs = safeParseJson(
      localStorage.getItem(PREF_STORAGE_KEYS.printPrefs),
      undefined
    );
    const theme =
      localStorage.getItem(PREF_STORAGE_KEYS.theme) ||
      localStorage.getItem(PREF_STORAGE_KEYS.themeLegacy2) ||
      localStorage.getItem(PREF_STORAGE_KEYS.themeLegacy1) ||
      undefined;
    const language =
      localStorage.getItem(PREF_STORAGE_KEYS.languageLegacy) ||
      localStorage.getItem(PREF_STORAGE_KEYS.language) ||
      undefined;
    const timeFormat = localStorage.getItem(PREF_STORAGE_KEYS.timeFormat) || undefined;
    const timezone = localStorage.getItem(PREF_STORAGE_KEYS.timezone) || undefined;
    const calendarType = localStorage.getItem(PREF_STORAGE_KEYS.calendarType) || undefined;
    const numberFormat = localStorage.getItem(PREF_STORAGE_KEYS.numberFormat) || undefined;

    const abEnabled = localStorage.getItem(PREF_STORAGE_KEYS.autoBackupEnabled);
    const abInterval = localStorage.getItem(PREF_STORAGE_KEYS.autoBackupInterval);
    const abMax = localStorage.getItem(PREF_STORAGE_KEYS.autoBackupMax);
    const autoBackup =
      abEnabled !== null || abInterval !== null || abMax !== null
        ? {
            ...(abEnabled !== null ? { enabled: abEnabled === 'true' } : {}),
            ...(abInterval !== null ? { intervalDays: Number(abInterval) } : {}),
            ...(abMax !== null ? { maxSnapshots: Number(abMax) } : {})
          }
        : undefined;

    const snapshot = {};
    if (autoLockMinutes !== undefined) snapshot.autoLockMinutes = autoLockMinutes;
    if (notificationSettings && typeof notificationSettings === 'object') {
      snapshot.notificationSettings = notificationSettings;
    }
    if (printPrefs && typeof printPrefs === 'object') snapshot.printPrefs = printPrefs;
    if (theme === 'dark' || theme === 'light') snapshot.theme = theme;
    if (language === 'fa' || language === 'ku' || language === 'en') snapshot.language = language;
    if (timeFormat === '12h' || timeFormat === '24h') snapshot.timeFormat = timeFormat;
    if (timezone) snapshot.timezone = timezone;
    if (calendarType) snapshot.calendarType = calendarType;
    if (numberFormat) snapshot.numberFormat = numberFormat;
    if (autoBackup) snapshot.autoBackup = autoBackup;

    return snapshot;
  } catch {
    return {};
  }
}

/**
 * Apply a cloud preferences payload directly into localStorage and broadcast live event.
 */
function applyPreferencesLocally(prefs) {
  if (!prefs || typeof prefs !== 'object') return;
  isHydratingFromCloud = true;
  try {
    if (typeof prefs.autoLockMinutes === 'number' && Number.isFinite(prefs.autoLockMinutes) && prefs.autoLockMinutes >= 0) {
      localStorage.setItem(PREF_STORAGE_KEYS.autoLockMinutes, String(prefs.autoLockMinutes));
    }
    if (prefs.notificationSettings && typeof prefs.notificationSettings === 'object') {
      const merged = { ...prefs.notificationSettings };
      delete merged.dailyAttendanceAlwaysRemind;
      localStorage.setItem(PREF_STORAGE_KEYS.notificationSettings, JSON.stringify({
        ...merged,
        dailyAttendanceAlwaysRemind: false
      }));
    }
    if (prefs.printPrefs && typeof prefs.printPrefs === 'object') {
      localStorage.setItem(PREF_STORAGE_KEYS.printPrefs, JSON.stringify(prefs.printPrefs));
    }
    if (prefs.theme === 'dark' || prefs.theme === 'light') {
      localStorage.setItem(PREF_STORAGE_KEYS.theme, prefs.theme);
      localStorage.setItem(PREF_STORAGE_KEYS.themeLegacy1, prefs.theme);
      localStorage.setItem(PREF_STORAGE_KEYS.themeLegacy2, prefs.theme);
      if (typeof document !== 'undefined') {
        document.documentElement.classList.toggle('dark', prefs.theme === 'dark');
      }
    }
    if (prefs.language === 'fa' || prefs.language === 'ku' || prefs.language === 'en') {
      localStorage.setItem(PREF_STORAGE_KEYS.language, prefs.language);
      localStorage.setItem(PREF_STORAGE_KEYS.languageLegacy, prefs.language);
    }
    if (prefs.timeFormat === '12h' || prefs.timeFormat === '24h') {
      localStorage.setItem(PREF_STORAGE_KEYS.timeFormat, prefs.timeFormat);
    }
    if (prefs.timezone) {
      localStorage.setItem(PREF_STORAGE_KEYS.timezone, prefs.timezone);
    }
    if (prefs.calendarType) {
      localStorage.setItem(PREF_STORAGE_KEYS.calendarType, prefs.calendarType);
    }
    if (prefs.numberFormat) {
      localStorage.setItem(PREF_STORAGE_KEYS.numberFormat, prefs.numberFormat);
    }
    if (prefs.autoBackup && typeof prefs.autoBackup === 'object') {
      if (prefs.autoBackup.enabled !== undefined) {
        localStorage.setItem(PREF_STORAGE_KEYS.autoBackupEnabled, String(Boolean(prefs.autoBackup.enabled)));
      }
      if (Number.isFinite(Number(prefs.autoBackup.intervalDays))) {
        localStorage.setItem(PREF_STORAGE_KEYS.autoBackupInterval, String(Number(prefs.autoBackup.intervalDays)));
      }
      if (Number.isFinite(Number(prefs.autoBackup.maxSnapshots))) {
        localStorage.setItem(PREF_STORAGE_KEYS.autoBackupMax, String(Number(prefs.autoBackup.maxSnapshots)));
      }
    }
    if (prefs.updatedAt) {
      localStorage.setItem(USER_PREFS_LOCAL_TS_KEY, String(prefs.updatedAt));
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(USER_PREFS_EVENT, { detail: prefs }));
    }
  } catch (err) {
    console.warn('[userPreferencesSync] apply error:', err);
  } finally {
    isHydratingFromCloud = false;
  }
}

async function flushPreferencesPush(overrideUid = null) {
  const uid = getEffectiveUserId(overrideUid);
  if (!uid || !navigator.onLine) return;

  const patch = { ...pendingPatch };
  pendingPatch = {};

  const nowIso = new Date().toISOString();
  const payload = {
    ...collectLocalPreferencesSnapshot(),
    ...patch,
    updatedAt: nowIso
  };

  try {
    localStorage.setItem(USER_PREFS_LOCAL_TS_KEY, nowIso);
  } catch (_) {}

  try {
    const { error } = await supabase.from('settings').upsert({
      setting_key: getSettingKey(uid),
      setting_value: JSON.stringify(payload),
      updated_at: nowIso
    });
    if (error) {
      console.warn('[userPreferencesSync] push failed:', error.message);
    }
  } catch (err) {
    console.warn('[userPreferencesSync] push exception:', err);
  }
}

/**
 * Queue a debounced cloud save whenever any Global Settings preference changes.
 * Safe to call offline or before login (will simply skip remote upsert).
 */
export function saveUserPreferencePatch(patch = {}, overrideUid = null) {
  if (isHydratingFromCloud) return;
  const uid = getEffectiveUserId(overrideUid);
  try {
    localStorage.setItem(USER_PREFS_LOCAL_TS_KEY, new Date().toISOString());
  } catch (_) {}
  if (!uid) return;

  pendingPatch = { ...pendingPatch, ...patch };
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    pushTimer = null;
    flushPreferencesPush(uid).catch(() => {});
  }, 350);
}

/**
 * Pull the authenticated user's preferences from Supabase `settings` table.
 * - If cloud copy exists and is newer (or local has no timestamp yet, e.g. new device/browser),
 *   hydrate localStorage & broadcast `karsync-user-prefs-hydrated`.
 * - If cloud copy does not exist yet (first time syncing), push the current local snapshot up.
 */
export async function pullAndApplyUserPreferences(userId) {
  const uid = getEffectiveUserId(userId);
  if (!uid) return null;
  setPreferencesActiveUser(uid);
  if (!navigator.onLine) return null;

  try {
    const { data, error } = await supabase
      .from('settings')
      .select('setting_value, updated_at')
      .eq('setting_key', getSettingKey(uid))
      .maybeSingle();

    if (error && error.code !== 'PGRST116') {
      console.warn('[userPreferencesSync] pull error:', error.message);
      return null;
    }

    const cloudPrefs = data?.setting_value ? safeParseJson(data.setting_value, null) : null;
    const localTsRaw = localStorage.getItem(USER_PREFS_LOCAL_TS_KEY);
    const localTs = localTsRaw ? Date.parse(localTsRaw) : 0;
    const cloudTs = Date.parse(cloudPrefs?.updatedAt || data?.updated_at || '') || 0;

    if (cloudPrefs && typeof cloudPrefs === 'object') {
      if (!localTs || cloudTs >= localTs) {
        applyPreferencesLocally({ ...cloudPrefs, updatedAt: cloudPrefs.updatedAt || data?.updated_at });
        return cloudPrefs;
      }
      // Local preferences are strictly newer (e.g. modified offline) -> push up to cloud
      await flushPreferencesPush(uid);
      return collectLocalPreferencesSnapshot();
    }

    // No cloud preferences exist yet -> seed cloud with current local snapshot
    const localSnap = collectLocalPreferencesSnapshot();
    if (Object.keys(localSnap).length > 0) {
      await flushPreferencesPush(uid);
    }
    return localSnap;
  } catch (err) {
    console.warn('[userPreferencesSync] pull exception:', err);
    return null;
  }
}
