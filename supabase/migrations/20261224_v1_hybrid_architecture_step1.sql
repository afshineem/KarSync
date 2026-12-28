-- =============================================================================
-- KarSync v1.0.0 — Step 1: Hybrid Row-Level Architecture, Backfill & RPCs
-- File: supabase/migrations/20261224_v1_hybrid_architecture_step1.sql
--
-- SAFE TO RUN FIRST (Zero-Downtime, Fully Idempotent):
--   - Archives existing public.settings rows for 30 days (no data deleted)
--   - Relaxes legacy UUID/FK/CHECK constraints on existing operational tables
--   - Creates row-level tables for loans, cheques, chequebooks, contracts,
--     treasury_incomes, account_transfers (plus workspace_settings & sessions)
--   - Unpacks JSON arrays from public.settings into row-level tables & hashes
--     any plaintext passwords in app_users and worker_metadata
--   - Installs SECURITY DEFINER RPCs for staff login, 30-day sessions,
--     delta sync probe/pull/push with Financial Guard LWW, and updates
--     worker_portal_login to read from public.payments + fallback
--   - Does NOT lock down existing anon RLS yet (that is Step 2, after deploy)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. 30-Day Safety Backup Archive of public.settings
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.settings_v1_backup_archive (
  setting_key TEXT PRIMARY KEY,
  setting_value TEXT,
  original_updated_at TIMESTAMPTZ,
  archived_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '30 days')
);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'settings'
  ) THEN
    INSERT INTO public.settings_v1_backup_archive (
      setting_key, setting_value, original_updated_at, archived_at, expires_at
    )
    SELECT
      s.setting_key,
      s.setting_value::text,
      s.updated_at,
      now(),
      now() + interval '30 days'
    FROM public.settings s
    ON CONFLICT (setting_key) DO UPDATE SET
      setting_value = EXCLUDED.setting_value,
      original_updated_at = EXCLUDED.original_updated_at,
      archived_at = now(),
      expires_at = now() + interval '30 days';
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 2. Legacy Owner Registry (removes hardcoded emails from client bundle)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.legacy_owner_registry (
  owner_id UUID PRIMARY KEY,
  workspace_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DO $$
DECLARE
  v_legacy_owner UUID;
  v_legacy_ws UUID;
BEGIN
  -- Detect legacy owner from existing workers/workspaces owning unsuffixed data
  SELECT w.user_id INTO v_legacy_owner
  FROM public.workers w
  WHERE w.user_id IS NOT NULL
  GROUP BY w.user_id
  ORDER BY count(*) DESC
  LIMIT 1;

  IF v_legacy_owner IS NOT NULL THEN
    SELECT id INTO v_legacy_ws
    FROM public.workspaces
    WHERE owner_id = v_legacy_owner
    ORDER BY created_at ASC
    LIMIT 1;

    INSERT INTO public.legacy_owner_registry (owner_id, workspace_id)
    VALUES (v_legacy_owner, v_legacy_ws)
    ON CONFLICT (owner_id) DO UPDATE SET
      workspace_id = COALESCE(EXCLUDED.workspace_id, public.legacy_owner_registry.workspace_id);
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 3. Relax Legacy Constraints & Add Envelope Columns on Existing Tables
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_tbl TEXT;
  v_con RECORD;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY['workers', 'attendance_logs', 'payments', 'expenses', 'expense_categories']
  LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = v_tbl
    ) THEN
      -- Drop restrictive FK constraints on string-ID columns
      FOR v_con IN
        SELECT conname
        FROM pg_constraint c
        JOIN pg_class t ON c.conrelid = t.oid
        JOIN pg_namespace n ON t.relnamespace = n.oid
        WHERE n.nspname = 'public'
          AND t.relname = v_tbl
          AND c.contype = 'f'
          AND (
            pg_get_constraintdef(c.oid) ILIKE '%(project_id)%'
            OR pg_get_constraintdef(c.oid) ILIKE '%(section_id)%'
            OR pg_get_constraintdef(c.oid) ILIKE '%(category_id)%'
            OR pg_get_constraintdef(c.oid) ILIKE '%(person_id)%'
            OR pg_get_constraintdef(c.oid) ILIKE '%(worker_id)%'
            OR pg_get_constraintdef(c.oid) ILIKE '%(created_by_user_id)%'
            OR pg_get_constraintdef(c.oid) ILIKE '%(updated_by_user_id)%'
          )
      LOOP
        EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT IF EXISTS %I', v_tbl, v_con.conname);
      END LOOP;

      -- Drop restrictive CHECK constraints on expenses/payments
      IF v_tbl IN ('expenses', 'payments') THEN
        FOR v_con IN
          SELECT conname
          FROM pg_constraint c
          JOIN pg_class t ON c.conrelid = t.oid
          JOIN pg_namespace n ON t.relnamespace = n.oid
          WHERE n.nspname = 'public'
            AND t.relname = v_tbl
            AND c.contype = 'c'
            AND (
              pg_get_constraintdef(c.oid) ILIKE '%payment_status%'
              OR pg_get_constraintdef(c.oid) ILIKE '%payment_method%'
              OR pg_get_constraintdef(c.oid) ILIKE '%currency%'
            )
        LOOP
          EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT IF EXISTS %I', v_tbl, v_con.conname);
        END LOOP;
      END IF;

      -- Alter project_id to TEXT so string IDs like 'prj_...' and 'default' work
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = v_tbl AND column_name = 'project_id'
          AND data_type <> 'text'
      ) THEN
        -- PostgreSQL rejects ALTER COLUMN TYPE while any RLS policy references that column
        FOR v_con IN
          SELECT policyname
          FROM pg_policies
          WHERE schemaname = 'public'
            AND tablename = v_tbl
            AND (
              COALESCE(qual, '') ILIKE '%project_id%'
              OR COALESCE(with_check, '') ILIKE '%project_id%'
            )
        LOOP
          EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', v_con.policyname, v_tbl);
        END LOOP;

        EXECUTE format('ALTER TABLE public.%I ALTER COLUMN project_id TYPE TEXT USING project_id::text', v_tbl);

        -- Restore owner-scoped authenticated access if table has user_id
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = v_tbl AND column_name = 'user_id'
        ) THEN
          EXECUTE format(
            'DROP POLICY IF EXISTS %I ON public.%I',
            'karsync_v1_owner_manage_' || v_tbl,
            v_tbl
          );
          EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)',
            'karsync_v1_owner_manage_' || v_tbl,
            v_tbl
          );
        END IF;
      END IF;

      -- Relax NOT NULL constraints that may be absent on migrated JSON payloads
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = v_tbl AND column_name = 'project_id' AND is_nullable = 'NO'
      ) THEN
        EXECUTE format('ALTER TABLE public.%I ALTER COLUMN project_id DROP NOT NULL', v_tbl);
      END IF;

      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = v_tbl AND column_name = 'user_id' AND is_nullable = 'NO'
      ) THEN
        EXECUTE format('ALTER TABLE public.%I ALTER COLUMN user_id DROP NOT NULL', v_tbl);
      END IF;

      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = v_tbl AND column_name = 'worker_id' AND is_nullable = 'NO'
      ) THEN
        EXECUTE format('ALTER TABLE public.%I ALTER COLUMN worker_id DROP NOT NULL', v_tbl);
      END IF;

      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = v_tbl AND column_name = 'date' AND is_nullable = 'NO'
      ) THEN
        EXECUTE format('ALTER TABLE public.%I ALTER COLUMN date DROP NOT NULL', v_tbl);
      END IF;

      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = v_tbl AND column_name = 'title' AND is_nullable = 'NO'
      ) THEN
        EXECUTE format('ALTER TABLE public.%I ALTER COLUMN title DROP NOT NULL', v_tbl);
      END IF;

      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = v_tbl AND column_name = 'role' AND is_nullable = 'NO'
      ) THEN
        EXECUTE format('ALTER TABLE public.%I ALTER COLUMN role DROP NOT NULL', v_tbl);
      END IF;
    END IF;
  END LOOP;
END $$;

-- Ensure envelope columns exist on workers & attendance_logs
ALTER TABLE IF EXISTS public.workers
  ADD COLUMN IF NOT EXISTS workspace_id UUID,
  ADD COLUMN IF NOT EXISTS owner_id UUID,
  ADD COLUMN IF NOT EXISTS is_settled BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS settlement_receipt_id TEXT,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now(),
  ADD COLUMN IF NOT EXISTS payload JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE IF EXISTS public.attendance_logs
  ADD COLUMN IF NOT EXISTS workspace_id UUID,
  ADD COLUMN IF NOT EXISTS owner_id UUID,
  ADD COLUMN IF NOT EXISTS is_settled BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS settlement_receipt_id TEXT,
  ADD COLUMN IF NOT EXISTS approval_status TEXT,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now(),
  ADD COLUMN IF NOT EXISTS payload JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Ensure payments & expenses have full envelope schema
CREATE TABLE IF NOT EXISTS public.payments (
  id TEXT PRIMARY KEY,
  workspace_id UUID,
  owner_id UUID,
  user_id UUID,
  project_id TEXT,
  worker_id TEXT,
  type TEXT,
  status TEXT,
  amount NUMERIC DEFAULT 0,
  record_date TEXT,
  is_settled BOOLEAN DEFAULT false,
  approval_status TEXT,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS workspace_id UUID,
  ADD COLUMN IF NOT EXISTS owner_id UUID,
  ADD COLUMN IF NOT EXISTS user_id UUID,
  ADD COLUMN IF NOT EXISTS project_id TEXT,
  ADD COLUMN IF NOT EXISTS worker_id TEXT,
  ADD COLUMN IF NOT EXISTS type TEXT,
  ADD COLUMN IF NOT EXISTS status TEXT,
  ADD COLUMN IF NOT EXISTS amount NUMERIC DEFAULT 0,
  ADD COLUMN IF NOT EXISTS record_date TEXT,
  ADD COLUMN IF NOT EXISTS is_settled BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS approval_status TEXT,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS payload JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS public.expenses (
  id TEXT PRIMARY KEY,
  workspace_id UUID,
  owner_id UUID,
  user_id UUID,
  project_id TEXT,
  worker_id TEXT,
  type TEXT,
  status TEXT,
  amount NUMERIC DEFAULT 0,
  record_date TEXT,
  is_settled BOOLEAN DEFAULT false,
  approval_status TEXT,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);

ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS workspace_id UUID,
  ADD COLUMN IF NOT EXISTS owner_id UUID,
  ADD COLUMN IF NOT EXISTS user_id UUID,
  ADD COLUMN IF NOT EXISTS project_id TEXT,
  ADD COLUMN IF NOT EXISTS worker_id TEXT,
  ADD COLUMN IF NOT EXISTS type TEXT,
  ADD COLUMN IF NOT EXISTS status TEXT,
  ADD COLUMN IF NOT EXISTS amount NUMERIC DEFAULT 0,
  ADD COLUMN IF NOT EXISTS record_date TEXT,
  ADD COLUMN IF NOT EXISTS is_settled BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS approval_status TEXT,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS payload JSONB NOT NULL DEFAULT '{}'::jsonb;

-- -----------------------------------------------------------------------------
-- 4. Create New Hybrid Row-Level Tables (Envelope + JSONB payload)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.loans (
  id TEXT PRIMARY KEY,
  workspace_id UUID,
  owner_id UUID,
  project_id TEXT,
  worker_id TEXT,
  type TEXT,
  status TEXT,
  amount NUMERIC DEFAULT 0,
  record_date TEXT,
  is_settled BOOLEAN DEFAULT false,
  approval_status TEXT,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.cheques (
  id TEXT PRIMARY KEY,
  workspace_id UUID,
  owner_id UUID,
  project_id TEXT,
  worker_id TEXT,
  type TEXT,
  status TEXT,
  amount NUMERIC DEFAULT 0,
  record_date TEXT,
  is_settled BOOLEAN DEFAULT false,
  approval_status TEXT,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.chequebooks (
  id TEXT PRIMARY KEY,
  workspace_id UUID,
  owner_id UUID,
  project_id TEXT,
  worker_id TEXT,
  type TEXT,
  status TEXT,
  amount NUMERIC DEFAULT 0,
  record_date TEXT,
  is_settled BOOLEAN DEFAULT false,
  approval_status TEXT,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.contracts (
  id TEXT PRIMARY KEY,
  workspace_id UUID,
  owner_id UUID,
  project_id TEXT,
  worker_id TEXT,
  type TEXT,
  status TEXT,
  amount NUMERIC DEFAULT 0,
  record_date TEXT,
  is_settled BOOLEAN DEFAULT false,
  approval_status TEXT,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.treasury_incomes (
  id TEXT PRIMARY KEY,
  workspace_id UUID,
  owner_id UUID,
  project_id TEXT,
  worker_id TEXT,
  type TEXT,
  status TEXT,
  amount NUMERIC DEFAULT 0,
  record_date TEXT,
  is_settled BOOLEAN DEFAULT false,
  approval_status TEXT,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.account_transfers (
  id TEXT PRIMARY KEY,
  workspace_id UUID,
  owner_id UUID,
  project_id TEXT,
  worker_id TEXT,
  type TEXT,
  status TEXT,
  amount NUMERIC DEFAULT 0,
  record_date TEXT,
  is_settled BOOLEAN DEFAULT false,
  approval_status TEXT,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb
);

-- Ensure public.tasks supports offline-first delta sync columns
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'tasks'
  ) THEN
    ALTER TABLE public.tasks
      ADD COLUMN IF NOT EXISTS workspace_id UUID,
      ADD COLUMN IF NOT EXISTS owner_id UUID,
      ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now(),
      ADD COLUMN IF NOT EXISTS payload JSONB NOT NULL DEFAULT '{}'::jsonb;
  ELSE
    CREATE TABLE public.tasks (
      id TEXT PRIMARY KEY,
      workspace_id UUID,
      owner_id UUID,
      project_id TEXT,
      parent_id TEXT,
      title TEXT,
      description TEXT,
      status TEXT DEFAULT 'not_started',
      priority TEXT DEFAULT 'medium',
      due_date DATE,
      start_date DATE,
      estimated_hours NUMERIC,
      group_name TEXT,
      group_id TEXT,
      assignees TEXT[] DEFAULT '{}',
      deleted_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      payload JSONB NOT NULL DEFAULT '{}'::jsonb
    );
  END IF;
END $$;

-- Composite Delta-Sync Indexes on all 11 operational tables
CREATE INDEX IF NOT EXISTS idx_workers_ws_updated ON public.workers (workspace_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_workers_owner_updated ON public.workers (owner_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_att_ws_updated ON public.attendance_logs (workspace_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_att_owner_updated ON public.attendance_logs (owner_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_ws_updated ON public.payments (workspace_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_owner_updated ON public.payments (owner_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_worker_id ON public.payments (worker_id);
CREATE INDEX IF NOT EXISTS idx_expenses_ws_updated ON public.expenses (workspace_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_owner_updated ON public.expenses (owner_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_loans_ws_updated ON public.loans (workspace_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_loans_owner_updated ON public.loans (owner_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_cheques_ws_updated ON public.cheques (workspace_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_cheques_owner_updated ON public.cheques (owner_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_chequebooks_ws_updated ON public.chequebooks (workspace_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_chequebooks_owner_updated ON public.chequebooks (owner_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_contracts_ws_updated ON public.contracts (workspace_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_contracts_owner_updated ON public.contracts (owner_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_incomes_ws_updated ON public.treasury_incomes (workspace_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_incomes_owner_updated ON public.treasury_incomes (owner_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_transfers_ws_updated ON public.account_transfers (workspace_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_transfers_owner_updated ON public.account_transfers (owner_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_tasks_ws_updated ON public.tasks (workspace_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_tasks_owner_updated ON public.tasks (owner_id, updated_at DESC);

-- -----------------------------------------------------------------------------
-- 5. Workspace Config Store & Staff Session Table
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.workspace_settings (
  workspace_scope TEXT NOT NULL,
  setting_key TEXT NOT NULL,
  workspace_id UUID,
  owner_id UUID,
  setting_value JSONB NOT NULL DEFAULT 'null'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_scope, setting_key)
);

CREATE INDEX IF NOT EXISTS idx_ws_settings_ws_updated
  ON public.workspace_settings (workspace_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.app_user_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash TEXT UNIQUE NOT NULL,
  user_id TEXT NOT NULL,
  workspace_id UUID NOT NULL,
  owner_id UUID,
  actor_type TEXT NOT NULL DEFAULT 'app_user', -- 'app_user' | 'worker'
  role TEXT NOT NULL DEFAULT 'custom',
  session_version INTEGER NOT NULL DEFAULT 1,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '30 days'),
  last_used_at TIMESTAMPTZ DEFAULT now(),
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_app_user_sessions_user_ws
  ON public.app_user_sessions (user_id, workspace_id);

-- Backfill owner_id/workspace_id on existing workers & attendance_logs
UPDATE public.workers w
SET owner_id = COALESCE(w.owner_id, w.user_id),
    workspace_id = COALESCE(
      w.workspace_id,
      (SELECT ws.id FROM public.workspaces ws WHERE ws.owner_id = COALESCE(w.owner_id, w.user_id) ORDER BY ws.created_at ASC LIMIT 1)
    )
WHERE w.owner_id IS NULL OR w.workspace_id IS NULL;

UPDATE public.attendance_logs l
SET owner_id = COALESCE(l.owner_id, l.user_id),
    workspace_id = COALESCE(
      l.workspace_id,
      (SELECT ws.id FROM public.workspaces ws WHERE ws.owner_id = COALESCE(l.owner_id, l.user_id) ORDER BY ws.created_at ASC LIMIT 1)
    )
WHERE l.owner_id IS NULL OR l.workspace_id IS NULL;

-- -----------------------------------------------------------------------------
-- 6. Password Hashing Helpers (Byte-Compatible with src/utils/passwordSecurity.js)
--    Format: "v1:<32-hex-salt>:<64-hex-sha256(salt || ':' || plain)>"
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._karsync_hash_password(
  p_plain TEXT,
  p_salt TEXT DEFAULT NULL
) RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_salt TEXT;
  v_hash TEXT;
BEGIN
  IF p_plain IS NULL OR p_plain = '' THEN
    RETURN '';
  END IF;
  v_salt := COALESCE(NULLIF(p_salt, ''), md5(random()::text || clock_timestamp()::text));
  v_hash := encode(sha256(convert_to(v_salt || ':' || p_plain, 'UTF8')), 'hex');
  RETURN 'v1:' || v_salt || ':' || v_hash;
END;
$$;

CREATE OR REPLACE FUNCTION public._karsync_verify_password(
  p_plain TEXT,
  p_stored TEXT
) RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_parts TEXT[];
  v_expected TEXT;
BEGIN
  IF p_plain IS NULL OR p_stored IS NULL OR p_stored = '' THEN
    RETURN FALSE;
  END IF;

  IF p_stored LIKE 'v1:%' THEN
    v_parts := string_to_array(p_stored, ':');
    IF array_length(v_parts, 1) = 3 THEN
      v_expected := public._karsync_hash_password(p_plain, v_parts[2]);
      RETURN v_expected = p_stored;
    END IF;
    RETURN FALSE;
  END IF;

  -- Legacy plaintext fallback (caller immediately upgrades stored value to v1: hash)
  RETURN btrim(p_plain) = btrim(p_stored);
END;
$$;

-- Helper: safely parse text to TIMESTAMPTZ
CREATE OR REPLACE FUNCTION public._karsync_safe_ts(p_val TEXT, p_fallback TIMESTAMPTZ DEFAULT now())
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF p_val IS NULL OR btrim(p_val) = '' THEN
    RETURN p_fallback;
  END IF;
  RETURN p_val::timestamptz;
EXCEPTION WHEN OTHERS THEN
  RETURN p_fallback;
END;
$$;

-- Helper: safely parse text to UUID
CREATE OR REPLACE FUNCTION public._karsync_safe_uuid(p_val TEXT)
RETURNS UUID
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF p_val IS NULL OR btrim(p_val) = '' THEN
    RETURN NULL;
  END IF;
  RETURN p_val::uuid;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$$;

-- Upgrade any plaintext password_hash in public.app_users to salted SHA-256 (v1:)
UPDATE public.app_users
SET password_hash = public._karsync_hash_password(btrim(password_hash))
WHERE password_hash IS NOT NULL
  AND btrim(password_hash) <> ''
  AND password_hash NOT LIKE 'v1:%';

-- -----------------------------------------------------------------------------
-- 7. Automatic Idempotent Unpack: public.settings -> Row Tables & workspace_settings
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_row RECORD;
  v_base_key TEXT;
  v_scope_id TEXT;
  v_ws_id UUID;
  v_owner_id UUID;
  v_ws_scope TEXT;
  v_legacy_owner UUID;
  v_legacy_ws UUID;
  v_json JSONB;
  v_item JSONB;
  v_target_tbl TEXT;
  v_item_id TEXT;
  v_item_updated TIMESTAMPTZ;
  v_item_created TIMESTAMPTZ;
  v_item_deleted TIMESTAMPTZ;
  v_item_settled BOOLEAN;
  v_item_approval TEXT;
  v_meta_clean JSONB;
  v_mk TEXT;
  v_mv JSONB;
  v_mpw TEXT;
BEGIN
  SELECT owner_id, workspace_id INTO v_legacy_owner, v_legacy_ws
  FROM public.legacy_owner_registry
  ORDER BY created_at ASC
  LIMIT 1;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'settings'
  ) THEN
    RETURN;
  END IF;

  FOR v_row IN SELECT setting_key, setting_value::text AS val, COALESCE(updated_at, now()) AS upd FROM public.settings
  LOOP
    -- Skip global app registry keys not belonging to a single workspace
    IF v_row.setting_key IN ('app_workspaces_registry', 'app_worker_credentials')
       OR v_row.setting_key LIKE 'app_users_ws_%'
       OR v_row.setting_key LIKE '%_unauthenticated_sandbox'
    THEN
      CONTINUE;
    END IF;

    -- Parse JSON value safely
    BEGIN
      v_json := v_row.val::jsonb;
    EXCEPTION WHEN OTHERS THEN
      CONTINUE;
    END;

    -- Split base key and workspace scope
    IF position('_ws_' IN v_row.setting_key) > 0 THEN
      v_base_key := split_part(v_row.setting_key, '_ws_', 1);
      v_scope_id := split_part(v_row.setting_key, '_ws_', 2);
      v_ws_id := public._karsync_safe_uuid(v_scope_id);
      v_owner_id := NULL;
      IF v_ws_id IS NOT NULL THEN
        SELECT owner_id INTO v_owner_id FROM public.workspaces WHERE id = v_ws_id LIMIT 1;
      END IF;
      IF v_owner_id IS NULL THEN
        v_owner_id := public._karsync_safe_uuid(v_scope_id);
      END IF;
      v_ws_scope := COALESCE(v_ws_id::text, v_scope_id);
    ELSE
      v_base_key := v_row.setting_key;
      v_ws_id := v_legacy_ws;
      v_owner_id := v_legacy_owner;
      v_ws_scope := 'legacy';
    END IF;

    -- Map array keys to dedicated row-level tables
    v_target_tbl := CASE v_base_key
      WHEN 'app_payments' THEN 'payments'
      WHEN 'app_expenses' THEN 'expenses'
      WHEN 'app_loans' THEN 'loans'
      WHEN 'app_cheques' THEN 'cheques'
      WHEN 'app_chequebooks' THEN 'chequebooks'
      WHEN 'app_contracts' THEN 'contracts'
      WHEN 'app_treasury_incomes' THEN 'treasury_incomes'
      WHEN 'app_account_transfers' THEN 'account_transfers'
      ELSE NULL
    END;

    IF v_target_tbl IS NOT NULL AND jsonb_typeof(v_json) = 'array' THEN
      FOR v_item IN SELECT value FROM jsonb_array_elements(v_json)
      LOOP
        IF jsonb_typeof(v_item) <> 'object' THEN
          CONTINUE;
        END IF;
        v_item_id := NULLIF(COALESCE(v_item->>'id', ''), '');
        IF v_item_id IS NULL THEN
          CONTINUE;
        END IF;

        v_item_created := public._karsync_safe_ts(COALESCE(v_item->>'createdAt', v_item->>'created_at'), v_row.upd);
        v_item_updated := public._karsync_safe_ts(COALESCE(v_item->>'updatedAt', v_item->>'updated_at'), v_item_created);
        v_item_deleted := CASE
          WHEN v_item ? 'deletedAt' AND v_item->>'deletedAt' IS NOT NULL AND v_item->>'deletedAt' <> ''
            THEN public._karsync_safe_ts(v_item->>'deletedAt', NULL)
          WHEN v_item ? 'deleted_at' AND v_item->>'deleted_at' IS NOT NULL AND v_item->>'deleted_at' <> ''
            THEN public._karsync_safe_ts(v_item->>'deleted_at', NULL)
          ELSE NULL
        END;
        v_item_settled := COALESCE(
          CASE WHEN lower(COALESCE(v_item->>'isSettled', v_item->>'is_settled', 'false')) IN ('true','1') THEN true ELSE false END,
          false
        );
        v_item_approval := NULLIF(COALESCE(v_item->>'approval_status', v_item->>'status', ''), '');

        EXECUTE format(
          'INSERT INTO public.%I (
             id, workspace_id, owner_id, project_id, worker_id, type, status, amount,
             record_date, is_settled, approval_status, deleted_at, created_at, updated_at, payload
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
           ON CONFLICT (id) DO UPDATE SET
             workspace_id = COALESCE(EXCLUDED.workspace_id, public.%I.workspace_id),
             owner_id = COALESCE(EXCLUDED.owner_id, public.%I.owner_id),
             project_id = EXCLUDED.project_id,
             worker_id = EXCLUDED.worker_id,
             type = EXCLUDED.type,
             status = EXCLUDED.status,
             amount = EXCLUDED.amount,
             record_date = EXCLUDED.record_date,
             is_settled = EXCLUDED.is_settled,
             approval_status = EXCLUDED.approval_status,
             deleted_at = EXCLUDED.deleted_at,
             updated_at = EXCLUDED.updated_at,
             payload = EXCLUDED.payload
           WHERE EXCLUDED.updated_at >= COALESCE(public.%I.updated_at, ''1970-01-01''::timestamptz)',
          v_target_tbl, v_target_tbl, v_target_tbl, v_target_tbl
        ) USING
          v_item_id,
          v_ws_id,
          v_owner_id,
          NULLIF(COALESCE(v_item->>'projectId', v_item->>'project_id', ''), ''),
          NULLIF(COALESCE(v_item->>'workerId', v_item->>'worker_id', v_item->>'personId', ''), ''),
          NULLIF(COALESCE(v_item->>'type', ''), ''),
          NULLIF(COALESCE(v_item->>'status', v_item->>'paymentStatus', ''), ''),
          COALESCE(NULLIF(regexp_replace(COALESCE(v_item->>'amount', v_item->>'principalAmount', v_item->>'totalEstimatedAmount', '0'), '[^0-9.-]', '', 'g'), '')::numeric, 0),
          NULLIF(COALESCE(v_item->>'date', v_item->>'expenseDate', v_item->>'dueDate', v_item->>'startDate', ''), ''),
          v_item_settled,
          v_item_approval,
          v_item_deleted,
          v_item_created,
          v_item_updated,
          v_item;
      END LOOP;
      CONTINUE;
    END IF;

    -- Config keys stored in public.workspace_settings
    IF v_base_key IN (
      'app_projects', 'app_project_sections', 'app_groups', 'app_worker_projects',
      'app_worker_metadata', 'app_expense_categories', 'app_financial_accounts',
      'app_counterparties', 'app_global_overdraft_policy', 'app_chart_of_accounts',
      'app_financial_years',
      'projects', 'project_sections', 'groups', 'worker_projects',
      'worker_metadata', 'expense_categories', 'financial_accounts',
      'counterparties', 'global_overdraft_policy', 'chart_of_accounts', 'financial_years'
    ) THEN
      -- Strip 'app_' prefix for canonical key names inside workspace_settings
      v_base_key := regexp_replace(v_base_key, '^app_', '');

      -- Hash any plaintext worker passwords inside worker_metadata
      IF v_base_key = 'worker_metadata' AND jsonb_typeof(v_json) = 'object' THEN
        v_meta_clean := '{}'::jsonb;
        FOR v_mk, v_mv IN SELECT key, value FROM jsonb_each(v_json)
        LOOP
          IF jsonb_typeof(v_mv) = 'object' AND v_mv ? 'password' THEN
            v_mpw := btrim(COALESCE(v_mv->>'password', ''));
            IF v_mpw <> '' AND v_mpw NOT LIKE 'v1:%' THEN
              v_mv := jsonb_set(v_mv, '{password}', to_jsonb(public._karsync_hash_password(v_mpw)));
            END IF;
          END IF;
          v_meta_clean := jsonb_set(v_meta_clean, ARRAY[v_mk], v_mv);
        END LOOP;
        v_json := v_meta_clean;
      END IF;

      INSERT INTO public.workspace_settings (
        workspace_scope, setting_key, workspace_id, owner_id, setting_value, updated_at
      ) VALUES (
        v_ws_scope, v_base_key, v_ws_id, v_owner_id, v_json, v_row.upd
      )
      ON CONFLICT (workspace_scope, setting_key) DO UPDATE SET
        workspace_id = COALESCE(EXCLUDED.workspace_id, public.workspace_settings.workspace_id),
        owner_id = COALESCE(EXCLUDED.owner_id, public.workspace_settings.owner_id),
        setting_value = EXCLUDED.setting_value,
        updated_at = EXCLUDED.updated_at
      WHERE EXCLUDED.updated_at >= public.workspace_settings.updated_at;
    END IF;
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- 8. Unified Session Resolver (Supabase Auth JWT OR 30-day Staff Session Token)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._karsync_resolve_session(
  p_session_token TEXT DEFAULT NULL
) RETURNS TABLE (
  ok BOOLEAN,
  err TEXT,
  workspace_id UUID,
  owner_id UUID,
  actor_id TEXT,
  role TEXT,
  workspace_scope TEXT,
  is_legacy BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID;
  v_hash TEXT;
  v_sess public.app_user_sessions%ROWTYPE;
  v_ws public.workspaces%ROWTYPE;
  v_app_user public.app_users%ROWTYPE;
  v_is_leg BOOLEAN := false;
BEGIN
  -- Path A: Authenticated Supabase Auth User (Workspace Owner)
  v_uid := auth.uid();
  IF v_uid IS NOT NULL THEN
    SELECT * INTO v_ws FROM public.workspaces w WHERE w.owner_id = v_uid ORDER BY w.created_at ASC LIMIT 1;
    SELECT EXISTS(SELECT 1 FROM public.legacy_owner_registry lor WHERE lor.owner_id = v_uid) INTO v_is_leg;

    IF v_ws.id IS NOT NULL AND COALESCE(v_ws.is_active, true) = false THEN
      RETURN QUERY SELECT false, 'workspace_suspended'::text, v_ws.id, v_uid, v_uid::text, 'admin'::text,
        CASE WHEN v_is_leg THEN 'legacy'::text ELSE v_ws.id::text END, v_is_leg;
      RETURN;
    END IF;

    RETURN QUERY SELECT true, NULL::text, v_ws.id, v_uid, v_uid::text, 'admin'::text,
      CASE WHEN v_is_leg THEN 'legacy'::text ELSE COALESCE(v_ws.id::text, v_uid::text) END, v_is_leg;
    RETURN;
  END IF;

  -- Path B: Staff / Worker 30-day Session Token
  IF p_session_token IS NULL OR length(btrim(p_session_token)) < 32 THEN
    RETURN QUERY SELECT false, 'unauthenticated'::text, NULL::uuid, NULL::uuid, NULL::text, NULL::text, NULL::text, false;
    RETURN;
  END IF;

  v_hash := encode(sha256(convert_to(btrim(p_session_token), 'UTF8')), 'hex');
  SELECT * INTO v_sess FROM public.app_user_sessions s WHERE s.token_hash = v_hash LIMIT 1;

  IF v_sess.id IS NULL THEN
    RETURN QUERY SELECT false, 'revoked'::text, NULL::uuid, NULL::uuid, NULL::text, NULL::text, NULL::text, false;
    RETURN;
  END IF;

  IF v_sess.revoked_at IS NOT NULL THEN
    RETURN QUERY SELECT false, 'revoked'::text, v_sess.workspace_id, v_sess.owner_id, v_sess.user_id, v_sess.role, NULL::text, false;
    RETURN;
  END IF;

  IF v_sess.expires_at < now() THEN
    RETURN QUERY SELECT false, 'session_expired'::text, v_sess.workspace_id, v_sess.owner_id, v_sess.user_id, v_sess.role, NULL::text, false;
    RETURN;
  END IF;

  SELECT * INTO v_ws FROM public.workspaces w WHERE w.id = v_sess.workspace_id LIMIT 1;
  IF v_ws.id IS NULL OR COALESCE(v_ws.is_active, true) = false THEN
    RETURN QUERY SELECT false, 'workspace_suspended'::text, v_sess.workspace_id, v_sess.owner_id, v_sess.user_id, v_sess.role, NULL::text, false;
    RETURN;
  END IF;

  IF v_sess.actor_type = 'app_user' THEN
    SELECT * INTO v_app_user FROM public.app_users u WHERE u.id::text = v_sess.user_id LIMIT 1;
    IF v_app_user.id IS NULL OR COALESCE(v_app_user.is_active, true) = false THEN
      RETURN QUERY SELECT false, 'account_blocked'::text, v_sess.workspace_id, v_sess.owner_id, v_sess.user_id, v_sess.role, NULL::text, false;
      RETURN;
    END IF;
    IF COALESCE(v_app_user.session_version, 1) <> COALESCE(v_sess.session_version, 1) THEN
      UPDATE public.app_user_sessions SET revoked_at = now() WHERE id = v_sess.id;
      RETURN QUERY SELECT false, 'revoked'::text, v_sess.workspace_id, v_sess.owner_id, v_sess.user_id, v_sess.role, NULL::text, false;
      RETURN;
    END IF;
  END IF;

  -- Sliding 30-day renewal
  UPDATE public.app_user_sessions
  SET last_used_at = now(), expires_at = now() + interval '30 days'
  WHERE id = v_sess.id;

  SELECT EXISTS(SELECT 1 FROM public.legacy_owner_registry lor WHERE lor.owner_id = COALESCE(v_sess.owner_id, v_ws.owner_id)) INTO v_is_leg;

  RETURN QUERY SELECT true, NULL::text, v_ws.id, COALESCE(v_sess.owner_id, v_ws.owner_id), v_sess.user_id, v_sess.role,
    CASE WHEN v_is_leg THEN 'legacy'::text ELSE v_ws.id::text END, v_is_leg;
END;
$$;

-- -----------------------------------------------------------------------------
-- 9. Staff / Worker Login, Validation & Revocation RPCs
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.karsync_staff_login(
  p_workspace_code TEXT,
  p_username TEXT,
  p_password TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code TEXT := upper(btrim(COALESCE(p_workspace_code, '')));
  v_user_norm TEXT := lower(btrim(COALESCE(p_username, '')));
  v_pass TEXT := btrim(COALESCE(p_password, ''));
  v_ws public.workspaces%ROWTYPE;
  v_app_user public.app_users%ROWTYPE;
  v_meta_all JSONB;
  v_wk TEXT;
  v_mv JSONB;
  v_wrow public.workers%ROWTYPE;
  v_is_leg BOOLEAN := false;
  v_ws_scope TEXT;
  v_token TEXT;
  v_token_hash TEXT;
  v_hashed_pw TEXT;
  v_actor_id TEXT;
  v_actor_type TEXT := 'app_user';
  v_role TEXT;
  v_full_name TEXT;
  v_sess_ver INTEGER := 1;
  v_user_json JSONB;
BEGIN
  IF v_code = '' OR v_user_norm = '' OR v_pass = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_credentials');
  END IF;

  SELECT * INTO v_ws
  FROM public.workspaces w
  WHERE upper(btrim(w.workspace_code)) = v_code
  LIMIT 1;

  IF v_ws.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_credentials');
  END IF;

  IF COALESCE(v_ws.is_active, true) = false THEN
    RETURN jsonb_build_object('ok', false, 'error', 'workspace_suspended');
  END IF;

  SELECT EXISTS(SELECT 1 FROM public.legacy_owner_registry lor WHERE lor.owner_id = v_ws.owner_id) INTO v_is_leg;
  v_ws_scope := CASE WHEN v_is_leg THEN 'legacy' ELSE v_ws.id::text END;

  -- A) Look up in public.app_users
  SELECT * INTO v_app_user
  FROM public.app_users u
  WHERE u.workspace_id = v_ws.id
    AND lower(btrim(u.username)) = v_user_norm
  LIMIT 1;

  IF v_app_user.id IS NOT NULL THEN
    IF COALESCE(v_app_user.is_active, true) = false THEN
      RETURN jsonb_build_object('ok', false, 'error', 'account_blocked');
    END IF;

    IF NOT public._karsync_verify_password(v_pass, v_app_user.password_hash) THEN
      RETURN jsonb_build_object('ok', false, 'error', 'invalid_credentials');
    END IF;

    v_hashed_pw := v_app_user.password_hash;
    IF v_hashed_pw IS NULL OR v_hashed_pw NOT LIKE 'v1:%' THEN
      v_hashed_pw := public._karsync_hash_password(v_pass);
      UPDATE public.app_users SET password_hash = v_hashed_pw, last_login_at = now() WHERE id = v_app_user.id;
    ELSE
      UPDATE public.app_users SET last_login_at = now() WHERE id = v_app_user.id;
    END IF;

    v_actor_id := v_app_user.id::text;
    v_actor_type := 'app_user';
    v_role := COALESCE(v_app_user.role, 'custom');
    v_full_name := v_app_user.full_name;
    v_sess_ver := COALESCE(v_app_user.session_version, 1);

    v_user_json := jsonb_build_object(
      'id', v_app_user.id,
      'workspace_id', v_ws.id,
      'owner_id', v_ws.owner_id,
      'username', v_app_user.username,
      'full_name', v_app_user.full_name,
      'role', v_role,
      'is_active', true,
      'session_version', v_sess_ver,
      'can_edit_past_records', COALESCE(v_app_user.can_edit_past_records, false),
      'permissions', COALESCE(v_app_user.permissions, '[]'::jsonb),
      'password_hash', v_hashed_pw,
      'is_legacy_owner', v_is_leg,
      'via', 'app_user'
    );
  ELSE
    -- B) Fallback to worker login via workspace_settings.worker_metadata
    SELECT setting_value INTO v_meta_all
    FROM public.workspace_settings
    WHERE workspace_scope = v_ws_scope AND setting_key = 'worker_metadata'
    LIMIT 1;

    IF v_meta_all IS NOT NULL AND jsonb_typeof(v_meta_all) = 'object' THEN
      FOR v_wk, v_mv IN SELECT key, value FROM jsonb_each(v_meta_all)
      LOOP
        IF lower(btrim(COALESCE(v_mv->>'username', ''))) = v_user_norm THEN
          IF public._karsync_verify_password(v_pass, COALESCE(v_mv->>'password', '')) THEN
            SELECT * INTO v_wrow FROM public.workers w WHERE w.id = v_wk AND w.deleted_at IS NULL LIMIT 1;
            IF v_wrow.id IS NOT NULL AND COALESCE(v_wrow.is_active, 1) = 0 THEN
              RETURN jsonb_build_object('ok', false, 'error', 'account_blocked');
            END IF;

            v_hashed_pw := COALESCE(v_mv->>'password', '');
            IF v_hashed_pw NOT LIKE 'v1:%' THEN
              v_hashed_pw := public._karsync_hash_password(v_pass);
              v_meta_all := jsonb_set(v_meta_all, ARRAY[v_wk, 'password'], to_jsonb(v_hashed_pw));
              UPDATE public.workspace_settings
              SET setting_value = v_meta_all, updated_at = now()
              WHERE workspace_scope = v_ws_scope AND setting_key = 'worker_metadata';
            END IF;

            v_actor_id := v_wk;
            v_actor_type := 'worker';
            v_role := 'worker';
            v_full_name := COALESCE(v_wrow.name, v_user_norm);
            v_sess_ver := 1;

            v_user_json := jsonb_build_object(
              'id', v_wk,
              'workerId', v_wk,
              'workspace_id', v_ws.id,
              'owner_id', v_ws.owner_id,
              'username', v_user_norm,
              'full_name', v_full_name,
              'role', 'worker',
              'is_active', true,
              'session_version', 1,
              'can_edit_past_records', false,
              'password_hash', v_hashed_pw,
              'is_legacy_owner', v_is_leg,
              'via', 'worker'
            );
            EXIT;
          END IF;
        END IF;
      END LOOP;
    END IF;
  END IF;

  IF v_user_json IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_credentials');
  END IF;

  -- Issue 64-hex random token, store only its SHA-256 hash
  v_token := md5(random()::text || clock_timestamp()::text || v_actor_id)
          || md5(clock_timestamp()::text || random()::text || v_ws.id::text);
  v_token_hash := encode(sha256(convert_to(v_token, 'UTF8')), 'hex');

  INSERT INTO public.app_user_sessions (
    token_hash, user_id, workspace_id, owner_id, actor_type, role, session_version, expires_at
  ) VALUES (
    v_token_hash, v_actor_id, v_ws.id, v_ws.owner_id, v_actor_type, v_role, v_sess_ver, now() + interval '30 days'
  );

  RETURN jsonb_build_object(
    'ok', true,
    'session_token', v_token,
    'workspace', jsonb_build_object(
      'id', v_ws.id,
      'name', v_ws.name,
      'workspace_code', v_ws.workspace_code,
      'owner_id', v_ws.owner_id,
      'plan_tier', COALESCE(v_ws.plan_tier, 'basic'),
      'is_active', COALESCE(v_ws.is_active, true),
      'max_users_limit', COALESCE(v_ws.max_users_limit, 5)
    ),
    'user', v_user_json
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.karsync_validate_session(
  p_session_token TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_res RECORD;
  v_ws public.workspaces%ROWTYPE;
  v_u public.app_users%ROWTYPE;
BEGIN
  SELECT * INTO v_res FROM public._karsync_resolve_session(p_session_token);
  IF NOT COALESCE(v_res.ok, false) THEN
    RETURN jsonb_build_object('ok', false, 'error', COALESCE(v_res.err, 'revoked'));
  END IF;

  SELECT * INTO v_ws FROM public.workspaces w WHERE w.id = v_res.workspace_id LIMIT 1;
  SELECT * INTO v_u FROM public.app_users u WHERE u.id::text = v_res.actor_id LIMIT 1;

  RETURN jsonb_build_object(
    'ok', true,
    'workspace', CASE WHEN v_ws.id IS NOT NULL THEN jsonb_build_object(
      'id', v_ws.id,
      'name', v_ws.name,
      'workspace_code', v_ws.workspace_code,
      'plan_tier', COALESCE(v_ws.plan_tier, 'basic'),
      'is_active', COALESCE(v_ws.is_active, true)
    ) ELSE NULL END,
    'user', CASE WHEN v_u.id IS NOT NULL THEN jsonb_build_object(
      'id', v_u.id,
      'role', v_u.role,
      'full_name', v_u.full_name,
      'is_active', v_u.is_active,
      'session_version', v_u.session_version,
      'can_edit_past_records', v_u.can_edit_past_records,
      'permissions', COALESCE(v_u.permissions, '[]'::jsonb),
      'is_legacy_owner', v_res.is_legacy
    ) ELSE jsonb_build_object(
      'id', v_res.actor_id,
      'role', v_res.role,
      'is_legacy_owner', v_res.is_legacy
    ) END
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.karsync_revoke_user_sessions(
  p_target_user_id TEXT,
  p_session_token TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_res RECORD;
  v_revoked INTEGER := 0;
BEGIN
  SELECT * INTO v_res FROM public._karsync_resolve_session(p_session_token);
  IF NOT COALESCE(v_res.ok, false) OR COALESCE(v_res.role, '') <> 'admin' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'forbidden');
  END IF;

  UPDATE public.app_user_sessions
  SET revoked_at = now()
  WHERE user_id = p_target_user_id
    AND (workspace_id = v_res.workspace_id OR owner_id = v_res.owner_id)
    AND revoked_at IS NULL;

  GET DIAGNOSTICS v_revoked = ROW_COUNT;
  RETURN jsonb_build_object('ok', true, 'revoked_count', v_revoked);
END;
$$;

-- -----------------------------------------------------------------------------
-- 10. Delta Sync Probe, Pull & Push Batch (with Financial Guard LWW)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.karsync_sync_probe(
  p_session_token TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_res RECORD;
  v_tables JSONB := '{}'::jsonb;
  v_settings JSONB := '{}'::jsonb;
  v_tbl TEXT;
  v_cnt BIGINT;
  v_max TIMESTAMPTZ;
  v_sr RECORD;
BEGIN
  SELECT * INTO v_res FROM public._karsync_resolve_session(p_session_token);
  IF NOT COALESCE(v_res.ok, false) THEN
    RETURN jsonb_build_object('ok', false, 'error', COALESCE(v_res.err, 'unauthenticated'));
  END IF;

  FOREACH v_tbl IN ARRAY ARRAY[
    'workers','attendance_logs','payments','expenses','loans',
    'cheques','chequebooks','contracts','treasury_incomes','account_transfers','tasks'
  ]
  LOOP
    IF v_res.is_legacy THEN
      EXECUTE format(
        'SELECT count(*), max(updated_at) FROM public.%I WHERE owner_id = $1 OR owner_id IS NULL',
        v_tbl
      ) INTO v_cnt, v_max USING v_res.owner_id;
    ELSE
      EXECUTE format(
        'SELECT count(*), max(updated_at) FROM public.%I WHERE workspace_id = $1 OR owner_id = $2',
        v_tbl
      ) INTO v_cnt, v_max USING v_res.workspace_id, v_res.owner_id;
    END IF;

    v_tables := jsonb_set(
      v_tables,
      ARRAY[v_tbl],
      jsonb_build_object('count', COALESCE(v_cnt, 0), 'max_updated_at', v_max)
    );
  END LOOP;

  FOR v_sr IN
    SELECT setting_key, updated_at
    FROM public.workspace_settings
    WHERE workspace_scope = v_res.workspace_scope
  LOOP
    v_settings := jsonb_set(v_settings, ARRAY[v_sr.setting_key], to_jsonb(v_sr.updated_at));
  END LOOP;

  RETURN jsonb_build_object(
    'ok', true,
    'workspace_scope', v_res.workspace_scope,
    'is_legacy', v_res.is_legacy,
    'tables', v_tables,
    'settings', v_settings,
    'server_time', now()
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.karsync_pull_deltas(
  p_session_token TEXT DEFAULT NULL,
  p_cursors JSONB DEFAULT '{}'::jsonb,
  p_setting_keys TEXT[] DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_res RECORD;
  v_data JSONB := '{}'::jsonb;
  v_settings JSONB := '{}'::jsonb;
  v_tbl TEXT;
  v_cursor TIMESTAMPTZ;
  v_rows JSONB;
  v_sr RECORD;
BEGIN
  SELECT * INTO v_res FROM public._karsync_resolve_session(p_session_token);
  IF NOT COALESCE(v_res.ok, false) THEN
    RETURN jsonb_build_object('ok', false, 'error', COALESCE(v_res.err, 'unauthenticated'));
  END IF;

  IF p_cursors IS NOT NULL AND jsonb_typeof(p_cursors) = 'object' THEN
    FOR v_tbl IN SELECT key FROM jsonb_each(p_cursors)
    LOOP
      IF v_tbl NOT IN (
        'workers','attendance_logs','payments','expenses','loans',
        'cheques','chequebooks','contracts','treasury_incomes','account_transfers','tasks'
      ) THEN
        CONTINUE;
      END IF;

      v_cursor := public._karsync_safe_ts(p_cursors->>v_tbl, NULL);

      IF v_res.is_legacy THEN
        IF v_tbl IN ('workers','attendance_logs','tasks') THEN
          EXECUTE format(
            'SELECT COALESCE(jsonb_agg(to_jsonb(t)), ''[]''::jsonb)
             FROM public.%I t
             WHERE (t.owner_id = $1 OR t.owner_id IS NULL)
               AND ($2 IS NULL OR t.updated_at >= $2)',
            v_tbl
          ) INTO v_rows USING v_res.owner_id, v_cursor;
        ELSE
          EXECUTE format(
            'SELECT COALESCE(jsonb_agg(
               CASE WHEN t.payload <> ''{}''::jsonb THEN t.payload || jsonb_build_object(''_deleted_at'', t.deleted_at, ''_updated_at'', t.updated_at)
               ELSE to_jsonb(t) END
             ), ''[]''::jsonb)
             FROM public.%I t
             WHERE (t.owner_id = $1 OR t.owner_id IS NULL)
               AND ($2 IS NULL OR t.updated_at >= $2)',
            v_tbl
          ) INTO v_rows USING v_res.owner_id, v_cursor;
        END IF;
      ELSE
        IF v_tbl IN ('workers','attendance_logs','tasks') THEN
          EXECUTE format(
            'SELECT COALESCE(jsonb_agg(to_jsonb(t)), ''[]''::jsonb)
             FROM public.%I t
             WHERE (t.workspace_id = $1 OR t.owner_id = $2)
               AND ($3 IS NULL OR t.updated_at >= $3)',
            v_tbl
          ) INTO v_rows USING v_res.workspace_id, v_res.owner_id, v_cursor;
        ELSE
          EXECUTE format(
            'SELECT COALESCE(jsonb_agg(
               CASE WHEN t.payload <> ''{}''::jsonb THEN t.payload || jsonb_build_object(''_deleted_at'', t.deleted_at, ''_updated_at'', t.updated_at)
               ELSE to_jsonb(t) END
             ), ''[]''::jsonb)
             FROM public.%I t
             WHERE (t.workspace_id = $1 OR t.owner_id = $2)
               AND ($3 IS NULL OR t.updated_at >= $3)',
            v_tbl
          ) INTO v_rows USING v_res.workspace_id, v_res.owner_id, v_cursor;
        END IF;
      END IF;

      v_data := jsonb_set(v_data, ARRAY[v_tbl], COALESCE(v_rows, '[]'::jsonb));
    END LOOP;
  END IF;

  IF p_setting_keys IS NOT NULL AND array_length(p_setting_keys, 1) > 0 THEN
    FOR v_sr IN
      SELECT setting_key, setting_value, updated_at
      FROM public.workspace_settings
      WHERE workspace_scope = v_res.workspace_scope
        AND setting_key = ANY(p_setting_keys)
    LOOP
      v_settings := jsonb_set(
        v_settings,
        ARRAY[v_sr.setting_key],
        jsonb_build_object('value', v_sr.setting_value, 'updated_at', v_sr.updated_at)
      );
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'tables', v_data,
    'settings', v_settings,
    'server_time', now()
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.karsync_push_batch(
  p_session_token TEXT DEFAULT NULL,
  p_mutations JSONB DEFAULT '[]'::jsonb,
  p_settings JSONB DEFAULT '[]'::jsonb
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_res RECORD;
  v_mut JSONB;
  v_set JSONB;
  v_entity TEXT;
  v_op TEXT;
  v_id TEXT;
  v_rec JSONB;
  v_upd TIMESTAMPTZ;
  v_del TIMESTAMPTZ;
  v_is_settled BOOLEAN;
  v_approval TEXT;
  v_existing RECORD;
  v_applied INTEGER := 0;
  v_conflicts JSONB := '[]'::jsonb;
  v_protected_tables TEXT[] := ARRAY[
    'attendance_logs','payments','expenses','loans','cheques','contracts','treasury_incomes','account_transfers'
  ];
  v_skey TEXT;
  v_sval JSONB;
  v_meta_clean JSONB;
  v_mk TEXT;
  v_mv JSONB;
  v_mpw TEXT;
BEGIN
  SELECT * INTO v_res FROM public._karsync_resolve_session(p_session_token);
  IF NOT COALESCE(v_res.ok, false) THEN
    RETURN jsonb_build_object('ok', false, 'error', COALESCE(v_res.err, 'unauthenticated'));
  END IF;

  -- Process row mutations
  IF p_mutations IS NOT NULL AND jsonb_typeof(p_mutations) = 'array' THEN
    FOR v_mut IN SELECT value FROM jsonb_array_elements(p_mutations)
    LOOP
      v_entity := v_mut->>'entity';
      v_op := COALESCE(v_mut->>'op', 'upsert');
      v_id := NULLIF(COALESCE(v_mut->>'recordId', v_mut->'data'->>'id', ''), '');
      v_rec := COALESCE(v_mut->'data', '{}'::jsonb);
      IF v_id IS NULL OR v_entity NOT IN (
        'workers','attendance_logs','payments','expenses','loans',
        'cheques','chequebooks','contracts','treasury_incomes','account_transfers','tasks'
      ) THEN
        CONTINUE;
      END IF;

      v_upd := public._karsync_safe_ts(COALESCE(v_mut->>'updatedAt', v_rec->>'updatedAt', v_rec->>'updated_at'), now());
      IF v_op = 'delete' THEN
        v_del := COALESCE(public._karsync_safe_ts(COALESCE(v_rec->>'deletedAt', v_rec->>'deleted_at'), now()), now());
      ELSE
        v_del := CASE
          WHEN v_rec->>'deletedAt' IS NOT NULL AND v_rec->>'deletedAt' <> '' THEN public._karsync_safe_ts(v_rec->>'deletedAt', NULL)
          WHEN v_rec->>'deleted_at' IS NOT NULL AND v_rec->>'deleted_at' <> '' THEN public._karsync_safe_ts(v_rec->>'deleted_at', NULL)
          ELSE NULL
        END;
      END IF;

      v_is_settled := lower(COALESCE(v_rec->>'isSettled', v_rec->>'is_settled', 'false')) IN ('true','1');
      v_approval := NULLIF(COALESCE(v_rec->>'approval_status', v_rec->>'status', ''), '');

      -- Financial Guard LWW on protected financial/attendance tables
      IF v_entity = ANY(v_protected_tables) THEN
        EXECUTE format(
          'SELECT id, updated_at, is_settled, approval_status, payload FROM public.%I WHERE id = $1 LIMIT 1',
          v_entity
        ) INTO v_existing USING v_id;

        IF v_existing.id IS NOT NULL THEN
          IF (COALESCE(v_existing.is_settled, false) = true OR COALESCE(v_existing.approval_status, '') = 'approved')
             AND (
               (v_op = 'delete' AND v_upd <= COALESCE(v_existing.updated_at, now()))
               OR (NOT v_is_settled AND COALESCE(v_existing.is_settled, false) = true AND lower(COALESCE(v_rec->>'isAmended', 'false')) <> 'true' AND v_upd < COALESCE(v_existing.updated_at, now()))
               OR (COALESCE(v_approval, '') <> 'approved' AND COALESCE(v_existing.approval_status, '') = 'approved' AND lower(COALESCE(v_rec->>'isAmended', 'false')) <> 'true' AND v_upd < COALESCE(v_existing.updated_at, now()))
             )
          THEN
            v_conflicts := v_conflicts || jsonb_build_array(jsonb_build_object(
              'entity', v_entity,
              'id', v_id,
              'reason', 'settled_or_approved_protected',
              'server_record', v_existing.payload
            ));
            IF v_res.workspace_id IS NOT NULL THEN
              INSERT INTO public.audit_logs (
                workspace_id, action_type, entity_type, entity_id, details, created_at
              ) VALUES (
                v_res.workspace_id, 'SYNC_CONFLICT_PROTECTED', v_entity, v_id,
                jsonb_build_object('reason', 'settled_or_approved_protected', 'actor_id', v_res.actor_id, 'incoming_updated_at', v_upd, 'server_updated_at', v_existing.updated_at),
                now()
              );
            END IF;
            CONTINUE;
          END IF;
        END IF;
      END IF;

      -- Soft-delete or upsert
      IF v_tbl_is_envelope(v_entity) THEN
        -- Envelope tables: payments, expenses, loans, cheques, chequebooks, contracts, treasury_incomes, account_transfers
        IF v_op = 'delete' THEN
          EXECUTE format(
            'UPDATE public.%I SET deleted_at = $2, updated_at = $3, payload = payload || jsonb_build_object(''deletedAt'', $2, ''updatedAt'', $3) WHERE id = $1',
            v_entity
          ) USING v_id, v_del, v_upd;
        ELSE
          EXECUTE format(
            'INSERT INTO public.%I (
               id, workspace_id, owner_id, project_id, worker_id, type, status, amount,
               record_date, is_settled, approval_status, deleted_at, updated_at, payload
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
             ON CONFLICT (id) DO UPDATE SET
               workspace_id = COALESCE(EXCLUDED.workspace_id, public.%I.workspace_id),
               owner_id = COALESCE(EXCLUDED.owner_id, public.%I.owner_id),
               project_id = EXCLUDED.project_id,
               worker_id = EXCLUDED.worker_id,
               type = EXCLUDED.type,
               status = EXCLUDED.status,
               amount = EXCLUDED.amount,
               record_date = EXCLUDED.record_date,
               is_settled = EXCLUDED.is_settled,
               approval_status = EXCLUDED.approval_status,
               deleted_at = EXCLUDED.deleted_at,
               updated_at = EXCLUDED.updated_at,
               payload = EXCLUDED.payload
             WHERE EXCLUDED.updated_at >= COALESCE(public.%I.updated_at, ''1970-01-01''::timestamptz)',
            v_entity, v_entity, v_entity, v_entity
          ) USING
            v_id, v_res.workspace_id, v_res.owner_id,
            NULLIF(COALESCE(v_rec->>'projectId', v_rec->>'project_id', ''), ''),
            NULLIF(COALESCE(v_rec->>'workerId', v_rec->>'worker_id', v_rec->>'personId', ''), ''),
            NULLIF(COALESCE(v_rec->>'type', ''), ''),
            NULLIF(COALESCE(v_rec->>'status', v_rec->>'paymentStatus', ''), ''),
            COALESCE(NULLIF(regexp_replace(COALESCE(v_rec->>'amount', v_rec->>'principalAmount', v_rec->>'totalEstimatedAmount', '0'), '[^0-9.-]', '', 'g'), '')::numeric, 0),
            NULLIF(COALESCE(v_rec->>'date', v_rec->>'expenseDate', v_rec->>'dueDate', v_rec->>'startDate', ''), ''),
            v_is_settled, v_approval, v_del, v_upd, v_rec;
        END IF;
      ELSIF v_entity = 'workers' THEN
        IF v_op = 'delete' THEN
          UPDATE public.workers SET deleted_at = v_del, updated_at = v_upd WHERE id = v_id;
        ELSE
          INSERT INTO public.workers (
            id, workspace_id, owner_id, user_id, project_id, name, phone, role,
            daily_rate, overtime_hourly_rate, is_active, deleted_at, updated_at, payload
          ) VALUES (
            v_id, v_res.workspace_id, v_res.owner_id, v_res.owner_id,
            NULLIF(COALESCE(v_rec->>'projectId', v_rec->>'project_id', ''), ''),
            COALESCE(v_rec->>'name', ''), COALESCE(v_rec->>'phone', ''), COALESCE(v_rec->>'role', ''),
            COALESCE(NULLIF(v_rec->>'dailyRate', '')::numeric, NULLIF(v_rec->>'daily_rate', '')::numeric, 0),
            COALESCE(NULLIF(v_rec->>'overtimeHourlyRate', '')::numeric, NULLIF(v_rec->>'overtime_hourly_rate', '')::numeric, 0),
            CASE WHEN lower(COALESCE(v_rec->>'isActive', v_rec->>'is_active', '1')) IN ('0','false') THEN 0 ELSE 1 END,
            v_del, v_upd, v_rec
          ) ON CONFLICT (id) DO UPDATE SET
            workspace_id = COALESCE(EXCLUDED.workspace_id, public.workers.workspace_id),
            owner_id = COALESCE(EXCLUDED.owner_id, public.workers.owner_id),
            project_id = EXCLUDED.project_id,
            name = EXCLUDED.name,
            phone = EXCLUDED.phone,
            role = EXCLUDED.role,
            daily_rate = EXCLUDED.daily_rate,
            overtime_hourly_rate = EXCLUDED.overtime_hourly_rate,
            is_active = EXCLUDED.is_active,
            deleted_at = EXCLUDED.deleted_at,
            updated_at = EXCLUDED.updated_at,
            payload = EXCLUDED.payload
          WHERE EXCLUDED.updated_at >= COALESCE(public.workers.updated_at, '1970-01-01'::timestamptz);
        END IF;
      ELSIF v_entity = 'attendance_logs' THEN
        IF v_op = 'delete' THEN
          UPDATE public.attendance_logs SET deleted_at = v_del, updated_at = v_upd WHERE id = v_id;
        ELSE
          INSERT INTO public.attendance_logs (
            id, workspace_id, owner_id, user_id, project_id, worker_id, date, type,
            overtime_hours, calculated_daily_wage, calculated_overtime_wage, total_day_pay,
            notes, is_settled, settlement_receipt_id, approval_status, deleted_at, updated_at, payload
          ) VALUES (
            v_id, v_res.workspace_id, v_res.owner_id, v_res.owner_id,
            NULLIF(COALESCE(v_rec->>'projectId', v_rec->>'project_id', ''), ''),
            NULLIF(COALESCE(v_rec->>'workerId', v_rec->>'worker_id', ''), ''),
            NULLIF(v_rec->>'date', '')::date,
            COALESCE(v_rec->>'type', 'full'),
            COALESCE(NULLIF(v_rec->>'overtimeHours', '')::numeric, NULLIF(v_rec->>'overtime_hours', '')::numeric, 0),
            COALESCE(NULLIF(v_rec->>'calculatedDailyWage', '')::numeric, NULLIF(v_rec->>'calculated_daily_wage', '')::numeric, 0),
            COALESCE(NULLIF(v_rec->>'calculatedOvertimeWage', '')::numeric, NULLIF(v_rec->>'calculated_overtime_wage', '')::numeric, 0),
            COALESCE(NULLIF(v_rec->>'totalDayPay', '')::numeric, NULLIF(v_rec->>'total_day_pay', '')::numeric, 0),
            COALESCE(v_rec->>'notes', ''),
            v_is_settled,
            NULLIF(COALESCE(v_rec->>'settlementReceiptId', v_rec->>'settlement_receipt_id', ''), ''),
            v_approval, v_del, v_upd, v_rec
          ) ON CONFLICT (id) DO UPDATE SET
            workspace_id = COALESCE(EXCLUDED.workspace_id, public.attendance_logs.workspace_id),
            owner_id = COALESCE(EXCLUDED.owner_id, public.attendance_logs.owner_id),
            project_id = EXCLUDED.project_id,
            worker_id = EXCLUDED.worker_id,
            date = EXCLUDED.date,
            type = EXCLUDED.type,
            overtime_hours = EXCLUDED.overtime_hours,
            calculated_daily_wage = EXCLUDED.calculated_daily_wage,
            calculated_overtime_wage = EXCLUDED.calculated_overtime_wage,
            total_day_pay = EXCLUDED.total_day_pay,
            notes = EXCLUDED.notes,
            is_settled = EXCLUDED.is_settled,
            settlement_receipt_id = EXCLUDED.settlement_receipt_id,
            approval_status = EXCLUDED.approval_status,
            deleted_at = EXCLUDED.deleted_at,
            updated_at = EXCLUDED.updated_at,
            payload = EXCLUDED.payload
          WHERE EXCLUDED.updated_at >= COALESCE(public.attendance_logs.updated_at, '1970-01-01'::timestamptz);
        END IF;
      ELSIF v_entity = 'tasks' THEN
        IF v_op = 'delete' THEN
          EXECUTE 'UPDATE public.tasks SET deleted_at = $2, updated_at = $3 WHERE id::text = $1'
            USING v_id, v_del, v_upd;
        ELSE
          EXECUTE 'INSERT INTO public.tasks (
            id, workspace_id, owner_id, project_id, title, description, status, priority,
            due_date, start_date, estimated_hours, group_name, group_id, deleted_at, updated_at, payload
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
          ON CONFLICT (id) DO UPDATE SET
            workspace_id = COALESCE(EXCLUDED.workspace_id, public.tasks.workspace_id),
            owner_id = COALESCE(EXCLUDED.owner_id, public.tasks.owner_id),
            project_id = EXCLUDED.project_id,
            title = EXCLUDED.title,
            description = EXCLUDED.description,
            status = EXCLUDED.status,
            priority = EXCLUDED.priority,
            due_date = EXCLUDED.due_date,
            start_date = EXCLUDED.start_date,
            estimated_hours = EXCLUDED.estimated_hours,
            group_name = EXCLUDED.group_name,
            group_id = EXCLUDED.group_id,
            deleted_at = EXCLUDED.deleted_at,
            updated_at = EXCLUDED.updated_at,
            payload = EXCLUDED.payload'
          USING
            COALESCE(public._karsync_safe_uuid(v_id)::text, v_id),
            v_res.workspace_id, v_res.owner_id,
            NULLIF(v_rec->>'project_id', ''),
            COALESCE(v_rec->>'title', ''),
            v_rec->>'description',
            COALESCE(v_rec->>'status', 'not_started'),
            COALESCE(v_rec->>'priority', 'medium'),
            NULLIF(v_rec->>'due_date', '')::date,
            NULLIF(v_rec->>'start_date', '')::date,
            NULLIF(v_rec->>'estimated_hours', '')::numeric,
            v_rec->>'group_name',
            v_rec->>'group_id',
            v_del, v_upd, v_rec;
        END IF;
      END IF;

      v_applied := v_applied + 1;
    END LOOP;
  END IF;

  -- Process workspace_settings updates
  IF p_settings IS NOT NULL AND jsonb_typeof(p_settings) = 'array' THEN
    FOR v_set IN SELECT value FROM jsonb_array_elements(p_settings)
    LOOP
      v_skey := regexp_replace(COALESCE(v_set->>'setting_key', ''), '^app_', '');
      v_sval := COALESCE(v_set->'setting_value', 'null'::jsonb);
      v_upd := public._karsync_safe_ts(v_set->>'updated_at', now());

      IF v_skey = '' THEN CONTINUE; END IF;

      -- Ensure worker_metadata passwords are always hashed before storage
      IF v_skey = 'worker_metadata' AND jsonb_typeof(v_sval) = 'object' THEN
        v_meta_clean := '{}'::jsonb;
        FOR v_mk, v_mv IN SELECT key, value FROM jsonb_each(v_sval)
        LOOP
          IF jsonb_typeof(v_mv) = 'object' AND v_mv ? 'password' THEN
            v_mpw := btrim(COALESCE(v_mv->>'password', ''));
            IF v_mpw <> '' AND v_mpw NOT LIKE 'v1:%' THEN
              v_mv := jsonb_set(v_mv, '{password}', to_jsonb(public._karsync_hash_password(v_mpw)));
            END IF;
          END IF;
          v_meta_clean := jsonb_set(v_meta_clean, ARRAY[v_mk], v_mv);
        END LOOP;
        v_sval := v_meta_clean;
      END IF;

      INSERT INTO public.workspace_settings (
        workspace_scope, setting_key, workspace_id, owner_id, setting_value, updated_at
      ) VALUES (
        v_res.workspace_scope, v_skey, v_res.workspace_id, v_res.owner_id, v_sval, v_upd
      ) ON CONFLICT (workspace_scope, setting_key) DO UPDATE SET
        setting_value = EXCLUDED.setting_value,
        updated_at = EXCLUDED.updated_at
      WHERE EXCLUDED.updated_at >= public.workspace_settings.updated_at;

      v_applied := v_applied + 1;
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'applied_count', v_applied,
    'conflicts', v_conflicts,
    'server_time', now()
  );
END;
$$;

-- Small helper function referenced inside karsync_push_batch
CREATE OR REPLACE FUNCTION public.v_tbl_is_envelope(p_name TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT p_name IN ('payments','expenses','loans','cheques','chequebooks','contracts','treasury_incomes','account_transfers');
$$;

-- -----------------------------------------------------------------------------
-- 11. Upgrade worker_portal_login to read row-level payments + workspace_settings
--     (with seamless fallback to legacy public.settings JSON blobs)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.worker_portal_login(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hash        TEXT;
  v_token_id    UUID;
  v_worker_id   TEXT;
  v_worker      public.workers%ROWTYPE;
  v_meta_all    JSONB;
  v_proj_map    JSONB;
  v_meta        JSONB;
  v_group_id    TEXT;
  v_is_sup      BOOLEAN := FALSE;
  v_ids         TEXT[];
  v_members     JSONB := '[]'::jsonb;
  v_logs        JSONB := '[]'::jsonb;
  v_payments    JSONB := '[]'::jsonb;
  v_pay_row_arr JSONB := '[]'::jsonb;
  v_pay_leg_arr JSONB := '[]'::jsonb;
  v_group       JSONB := NULL;
  v_projects    JSONB := '[]'::jsonb;
  v_project_ids TEXT[];
  v_pay_all     JSONB;
  v_groups_all  JSONB;
  v_proj_all    JSONB;
  v_scope       TEXT := 'legacy';
BEGIN
  IF p_token IS NULL OR length(p_token) < 32 OR length(p_token) > 128 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_token');
  END IF;

  v_hash := encode(sha256(convert_to(p_token, 'utf8')), 'hex');

  SELECT t.id, t.worker_id
    INTO v_token_id, v_worker_id
    FROM public.worker_access_tokens t
   WHERE t.token_hash = v_hash
     AND t.revoked_at IS NULL
     AND (t.expires_at IS NULL OR t.expires_at > now());

  IF v_token_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_token');
  END IF;

  SELECT * INTO v_worker
    FROM public.workers w
   WHERE w.id = v_worker_id
     AND w.deleted_at IS NULL;

  IF v_worker.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_token');
  END IF;

  IF COALESCE(to_jsonb(v_worker) ->> 'is_active', '1') IN ('0', 'false') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'account_blocked');
  END IF;

  UPDATE public.worker_access_tokens SET last_used_at = now() WHERE id = v_token_id;

  -- Determine workspace_scope for this worker
  IF v_worker.workspace_id IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.legacy_owner_registry lor WHERE lor.workspace_id = v_worker.workspace_id OR lor.owner_id = v_worker.owner_id) THEN
      v_scope := 'legacy';
    ELSE
      v_scope := v_worker.workspace_id::text;
    END IF;
  END IF;

  -- Read config from workspace_settings first, fallback to legacy settings JSON
  SELECT setting_value INTO v_meta_all FROM public.workspace_settings WHERE workspace_scope = v_scope AND setting_key = 'worker_metadata' LIMIT 1;
  IF v_meta_all IS NULL THEN
    v_meta_all := COALESCE(public._karsync_setting_json('app_worker_metadata'), '{}'::jsonb);
  END IF;

  SELECT setting_value INTO v_proj_map FROM public.workspace_settings WHERE workspace_scope = v_scope AND setting_key = 'worker_projects' LIMIT 1;
  IF v_proj_map IS NULL THEN
    v_proj_map := COALESCE(public._karsync_setting_json('app_worker_projects'), '{}'::jsonb);
  END IF;

  v_meta     := COALESCE(v_meta_all -> v_worker.id, '{}'::jsonb);
  v_group_id := NULLIF(v_meta ->> 'groupId', '');

  v_is_sup := COALESCE(
    v_group_id IS NOT NULL AND (
         COALESCE(v_meta ->> 'teamRole', '') = 'Master'
      OR lower(COALESCE(v_worker.role, '')) LIKE '%master%'
      OR COALESCE(v_worker.role, '') LIKE '%سرپرست%'
      OR COALESCE(v_worker.role, '') LIKE '%استادکار%'
    ), FALSE);

  v_ids := ARRAY[v_worker.id];

  IF v_is_sup THEN
    SELECT COALESCE(array_agg(w2.id), ARRAY[]::TEXT[])
      INTO v_ids
      FROM public.workers w2
     WHERE w2.deleted_at IS NULL
       AND (w2.id = v_worker.id OR (v_meta_all -> w2.id ->> 'groupId') = v_group_id);
    IF NOT (v_worker.id = ANY (v_ids)) THEN
      v_ids := array_append(v_ids, v_worker.id);
    END IF;
  END IF;

  SELECT COALESCE(jsonb_agg(
           (to_jsonb(w3) - 'user_id' - 'owner_id' - 'payload')
           || jsonb_build_object(
                'meta', COALESCE(v_meta_all -> w3.id, '{}'::jsonb) - 'username' - 'password',
                'project_id_resolved', COALESCE(to_jsonb(w3) ->> 'project_id', v_proj_map ->> w3.id)
              )
         ), '[]'::jsonb)
    INTO v_members
    FROM public.workers w3
   WHERE w3.id = ANY (v_ids)
     AND w3.deleted_at IS NULL;

  SELECT COALESCE(jsonb_agg(to_jsonb(l) - 'user_id' - 'owner_id'), '[]'::jsonb)
    INTO v_logs
    FROM public.attendance_logs l
   WHERE l.worker_id = ANY (v_ids)
     AND l.deleted_at IS NULL;

  -- Payments: read from row-level public.payments FIRST, merged with fallback app_payments
  SELECT COALESCE(jsonb_agg(
           CASE WHEN p.payload <> '{}'::jsonb THEN p.payload ELSE to_jsonb(p) END
         ), '[]'::jsonb)
    INTO v_pay_row_arr
    FROM public.payments p
   WHERE p.worker_id = ANY (v_ids)
     AND p.deleted_at IS NULL
     AND COALESCE(p.status, '') <> 'deleted';

  v_pay_all := public._karsync_setting_json('app_payments');
  IF v_pay_all IS NOT NULL AND jsonb_typeof(v_pay_all) = 'array' THEN
    SELECT COALESCE(jsonb_agg(p), '[]'::jsonb)
      INTO v_pay_leg_arr
      FROM jsonb_array_elements(v_pay_all) AS p
     WHERE COALESCE(p ->> 'workerId', p ->> 'worker_id') = ANY (v_ids)
       AND p ->> 'deletedAt' IS NULL
       AND COALESCE(p ->> 'status', '') <> 'deleted';
  END IF;

  -- Deduplicate payments by id (row-level wins)
  SELECT COALESCE(jsonb_agg(rec), '[]'::jsonb)
    INTO v_payments
    FROM (
      SELECT DISTINCT ON (elem->>'id') elem AS rec
      FROM (
        SELECT value AS elem, 1 AS prio FROM jsonb_array_elements(v_pay_row_arr)
        UNION ALL
        SELECT value AS elem, 2 AS prio FROM jsonb_array_elements(v_pay_leg_arr)
      ) combined
      WHERE elem->>'id' IS NOT NULL
      ORDER BY elem->>'id', prio ASC
    ) deduped;

  IF v_group_id IS NOT NULL THEN
    SELECT setting_value INTO v_groups_all FROM public.workspace_settings WHERE workspace_scope = v_scope AND setting_key = 'groups' LIMIT 1;
    IF v_groups_all IS NULL THEN
      v_groups_all := public._karsync_setting_json('app_groups');
    END IF;
    IF v_groups_all IS NOT NULL AND jsonb_typeof(v_groups_all) = 'array' THEN
      SELECT g INTO v_group
      FROM jsonb_array_elements(v_groups_all) AS g
      WHERE g ->> 'id' = v_group_id AND g ->> 'deletedAt' IS NULL
      LIMIT 1;
    END IF;
  END IF;

  SELECT COALESCE(array_agg(DISTINCT x), ARRAY[]::TEXT[])
    INTO v_project_ids
    FROM (
      SELECT COALESCE(to_jsonb(w4) ->> 'project_id', v_proj_map ->> w4.id) AS x
        FROM public.workers w4 WHERE w4.id = ANY (v_ids)
      UNION
      SELECT to_jsonb(l2) ->> 'project_id'
        FROM public.attendance_logs l2 WHERE l2.worker_id = ANY (v_ids)
    ) q
   WHERE x IS NOT NULL;

  SELECT setting_value INTO v_proj_all FROM public.workspace_settings WHERE workspace_scope = v_scope AND setting_key = 'projects' LIMIT 1;
  IF v_proj_all IS NULL THEN
    v_proj_all := public._karsync_setting_json('app_projects');
  END IF;
  IF v_proj_all IS NOT NULL AND jsonb_typeof(v_proj_all) = 'array' THEN
    SELECT COALESCE(jsonb_agg(
             jsonb_build_object(
               'id', pr ->> 'id',
               'name', pr ->> 'name',
               'currency', COALESCE(pr ->> 'currency', 'IQD'),
               'standardWorkHours', COALESCE(pr ->> 'standardWorkHours', pr ->> 'standard_work_hours'),
               'overtimeMultiplier', COALESCE(pr ->> 'overtimeMultiplier', pr ->> 'overtime_multiplier'),
               'status', COALESCE(pr ->> 'status', 'active')
             )), '[]'::jsonb)
      INTO v_projects
      FROM jsonb_array_elements(v_proj_all) AS pr
     WHERE pr ->> 'id' = ANY (v_project_ids);
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'worker_id', v_worker.id,
    'is_supervisor', v_is_sup,
    'workers', v_members,
    'logs', v_logs,
    'payments', v_payments,
    'group', v_group,
    'projects', v_projects
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 12. Ensure expense-receipts Storage Bucket (5MB limit, images only)
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'expense-receipts',
  'expense-receipts',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = true,
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

DO $$
BEGIN
  DROP POLICY IF EXISTS "KarSync upload receipts scoped" ON storage.objects;
  CREATE POLICY "KarSync upload receipts scoped"
    ON storage.objects FOR INSERT
    TO anon, authenticated
    WITH CHECK (
      bucket_id = 'expense-receipts'
      AND (
        name LIKE 'receipt_%'
        OR name LIKE 'cheque_%'
        OR name LIKE '%/receipt_%'
        OR name LIKE '%/cheque_%'
      )
    );

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'objects' AND policyname = 'Allow public read of expense receipts'
  ) THEN
    CREATE POLICY "Allow public read of expense receipts"
      ON storage.objects FOR SELECT
      TO public
      USING (bucket_id = 'expense-receipts');
  END IF;
END $$;

-- Grant execute permissions on new v1.0.0 RPCs
REVOKE ALL ON FUNCTION public.karsync_staff_login(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.karsync_staff_login(TEXT, TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.karsync_validate_session(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.karsync_validate_session(TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.karsync_revoke_user_sessions(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.karsync_revoke_user_sessions(TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.karsync_sync_probe(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.karsync_sync_probe(TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.karsync_pull_deltas(TEXT, JSONB, TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.karsync_pull_deltas(TEXT, JSONB, TEXT[]) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.karsync_push_batch(TEXT, JSONB, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.karsync_push_batch(TEXT, JSONB, JSONB) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.worker_portal_login(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.worker_portal_login(TEXT) TO anon, authenticated;

-- Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';
