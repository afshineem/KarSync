-- =============================================================================
-- KarSync v1.0.0 — Step 2: Final RLS Lockdown (Zero-Anon-Leak)
-- File: supabase/migrations/20261224_v1_rls_lockdown_step2.sql
--
-- IMPORTANT — DO NOT RUN BEFORE DEPLOYING KarSync v1.0.0!
-- Run this script in Supabase SQL Editor ONLY AFTER:
--   1. `20261224_v1_hybrid_architecture_step1.sql` succeeded cleanly.
--   2. KarSync v1.0.0 frontend is LIVE on Vercel (`karsync.vercel.app`).
--   3. You verified: owner login, staff login, worker portal link, and sync.
-- =============================================================================

-- 1. Enable RLS across ALL KarSync tables
DO $$
DECLARE
  v_tbl TEXT;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'workspaces', 'app_users', 'user_project_access', 'audit_logs',
    'settings', 'settings_v1_backup_archive', 'workspace_settings',
    'app_user_sessions', 'legacy_owner_registry',
    'workers', 'attendance_logs', 'payments', 'expenses', 'expense_categories',
    'loans', 'cheques', 'chequebooks', 'contracts',
    'treasury_incomes', 'account_transfers', 'tasks', 'projects', 'project_sections'
  ]
  LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = v_tbl
    ) THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_tbl);
    END IF;
  END LOOP;
END $$;

-- 2. Drop permissive anonymous login/read policies
DROP POLICY IF EXISTS "Anyone can view workspaces for login" ON public.workspaces;
DROP POLICY IF EXISTS "Anyone can view app_users for login" ON public.app_users;
DROP POLICY IF EXISTS "Allow all access" ON public.settings;
DROP POLICY IF EXISTS "Allow anon read settings" ON public.settings;
DROP POLICY IF EXISTS "Enable read access for all users" ON public.settings;
DROP POLICY IF EXISTS "Enable all access for all users" ON public.tasks;
DROP POLICY IF EXISTS "Allow all access to tasks" ON public.tasks;

-- 3. Revoke direct table privileges from anon (all anon access goes strictly through SECURITY DEFINER RPCs)
DO $$
DECLARE
  v_tbl TEXT;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'workspaces', 'app_users', 'user_project_access', 'audit_logs',
    'settings', 'settings_v1_backup_archive', 'workspace_settings',
    'app_user_sessions', 'legacy_owner_registry',
    'workers', 'attendance_logs', 'payments', 'expenses', 'expense_categories',
    'loans', 'cheques', 'chequebooks', 'contracts',
    'treasury_incomes', 'account_transfers', 'tasks', 'projects', 'project_sections'
  ]
  LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = v_tbl
    ) THEN
      EXECUTE format('REVOKE SELECT, INSERT, UPDATE, DELETE ON public.%I FROM anon', v_tbl);
    END IF;
  END LOOP;
END $$;

-- 4. Authenticated owner policies for new v1.0.0 tables
DROP POLICY IF EXISTS "Owner manages workspace_settings" ON public.workspace_settings;
CREATE POLICY "Owner manages workspace_settings" ON public.workspace_settings
  FOR ALL TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

DO $$
DECLARE
  v_tbl TEXT;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'loans', 'cheques', 'chequebooks', 'contracts',
    'treasury_incomes', 'account_transfers', 'tasks'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Owner manages %I" ON public.%I', v_tbl, v_tbl);
    EXECUTE format(
      'CREATE POLICY "Owner manages %I" ON public.%I FOR ALL TO authenticated USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid())',
      v_tbl, v_tbl
    );
  END LOOP;
END $$;

-- Lock backup archive & session store to service_role / RPCs only
DROP POLICY IF EXISTS "Deny direct settings archive access" ON public.settings_v1_backup_archive;
DROP POLICY IF EXISTS "Deny direct session access" ON public.app_user_sessions;
DROP POLICY IF EXISTS "Deny direct legacy registry access" ON public.legacy_owner_registry;

-- 5. Keep EXECUTE grants on approved SECURITY DEFINER RPCs for anon & authenticated
GRANT EXECUTE ON FUNCTION public.karsync_staff_login(TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.karsync_validate_session(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.karsync_revoke_user_sessions(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.karsync_sync_probe(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.karsync_pull_deltas(TEXT, JSONB, TEXT[]) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.karsync_push_batch(TEXT, JSONB, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.worker_portal_login(TEXT) TO anon, authenticated;
DO $$
BEGIN
  IF to_regprocedure('public.insert_audit_log(uuid,uuid,uuid,text,uuid,text,text,text,jsonb,timestamp with time zone)') IS NOT NULL THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.insert_audit_log(UUID, UUID, UUID, TEXT, UUID, TEXT, TEXT, TEXT, JSONB, TIMESTAMPTZ) TO anon, authenticated';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
