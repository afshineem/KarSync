-- =============================================================================
-- KarSync v1.0.x — Fix Audit Logs Sync RPC + Backfill Missing Logs Since 2026-10-10
-- File: supabase/migrations/20261228_fix_audit_logs_and_backfill.sql
--
-- ROOT CAUSE:
--   `auditLogger.js` switched to `supabase.rpc('insert_audit_log', ...)` on 2026-10-10,
--   but `20261010_audit_logs_insert_rpc.sql` was never executed in Supabase.
--   Therefore every cloud audit log insert silently failed (ERROR 42883) for ~3 months.
--
-- WHAT THIS SCRIPT DOES (100% Idempotent — Safe to Re-run):
--   1. Creates `public.insert_audit_log(...)` (SECURITY DEFINER) with exact client signature.
--   2. Creates `public.karsync_fetch_audit_logs(...)` so both Owner JWT & Staff Session Token
--      can read synced audit logs reliably even after Step 2 RLS lockdown.
--   3. Ensures owner SELECT RLS policy & index exist on `public.audit_logs`.
--   4. Backfills missing audit log entries since 2026-10-10 from existing Supabase tables:
--      attendance_logs, payments, expenses, loans, cheques, contracts,
--      treasury_incomes, account_transfers.
--      Uses deterministic UUIDs via md5('backfill:<entity>:<id>')::uuid so re-runs never duplicate.
-- =============================================================================

-- 1. Create / Replace insert_audit_log RPC (matches src/services/auditLogger.js)
CREATE OR REPLACE FUNCTION public.insert_audit_log(
  p_id            UUID,
  p_workspace_id  UUID,
  p_user_id       UUID,
  p_user_name     TEXT,
  p_project_id    UUID,
  p_action_type   TEXT,
  p_entity_type   TEXT,
  p_entity_id     TEXT,
  p_details       JSONB,
  p_created_at    TIMESTAMPTZ
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := p_user_id;
BEGIN
  -- Workspace must exist
  IF p_workspace_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.workspaces WHERE id = p_workspace_id) THEN
    RAISE EXCEPTION 'invalid workspace';
  END IF;

  -- If user_id is not a member of that workspace in app_users, keep the log with NULL FK
  IF v_user_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.app_users WHERE id = v_user_id AND workspace_id = p_workspace_id
  ) THEN
    v_user_id := NULL;
  END IF;

  INSERT INTO public.audit_logs (
    id, workspace_id, user_id, user_name, project_id,
    action_type, entity_type, entity_id, details, created_at
  ) VALUES (
    COALESCE(p_id, gen_random_uuid()),
    p_workspace_id,
    v_user_id,
    COALESCE(NULLIF(btrim(p_user_name), ''), 'کاربر سیستم'),
    p_project_id,
    COALESCE(NULLIF(btrim(p_action_type), ''), 'UNKNOWN_ACTION'),
    COALESCE(NULLIF(btrim(p_entity_type), ''), 'general'),
    p_entity_id,
    COALESCE(p_details, '{}'::jsonb),
    COALESCE(p_created_at, now())
  )
  ON CONFLICT (id) DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION public.insert_audit_log(UUID, UUID, UUID, TEXT, UUID, TEXT, TEXT, TEXT, JSONB, TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.insert_audit_log(UUID, UUID, UUID, TEXT, UUID, TEXT, TEXT, TEXT, JSONB, TIMESTAMPTZ) TO anon, authenticated;

-- 2. Create / Replace secure reader RPC (supports Owner JWT OR 30-day Staff Session Token)
CREATE OR REPLACE FUNCTION public.karsync_fetch_audit_logs(
  p_session_token TEXT DEFAULT NULL,
  p_limit INTEGER DEFAULT 200
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_res RECORD;
  v_rows JSONB;
  v_safe_limit INTEGER := GREATEST(1, LEAST(COALESCE(p_limit, 200), 500));
BEGIN
  IF to_regprocedure('public._karsync_resolve_session(text)') IS NOT NULL THEN
    SELECT * INTO v_res FROM public._karsync_resolve_session(p_session_token);
    IF NOT COALESCE(v_res.ok, false) THEN
      RETURN jsonb_build_object('ok', false, 'error', COALESCE(v_res.err, 'unauthenticated'));
    END IF;
  ELSE
    RETURN jsonb_build_object('ok', false, 'error', 'session_resolver_missing');
  END IF;

  IF v_res.workspace_id IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'logs', '[]'::jsonb);
  END IF;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT
      id, workspace_id, user_id, user_name, project_id,
      action_type, entity_type, entity_id, details, created_at
    FROM public.audit_logs
    WHERE workspace_id = v_res.workspace_id
    ORDER BY created_at DESC
    LIMIT v_safe_limit
  ) t;

  RETURN jsonb_build_object('ok', true, 'logs', v_rows);
END;
$$;

REVOKE ALL ON FUNCTION public.karsync_fetch_audit_logs(TEXT, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.karsync_fetch_audit_logs(TEXT, INTEGER) TO anon, authenticated;

-- 3. Ensure SELECT policy & index on public.audit_logs
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can access audit logs in their workspace" ON public.audit_logs;
DROP POLICY IF EXISTS "Users can view audit logs" ON public.audit_logs;

CREATE POLICY "Users can view audit logs" ON public.audit_logs
  FOR SELECT TO authenticated
  USING (
    workspace_id IN (
      SELECT id FROM public.workspaces WHERE owner_id::text = auth.uid()::text
    )
    OR workspace_id IN (
      SELECT workspace_id FROM public.app_users WHERE id::text = auth.uid()::text
    )
  );

CREATE INDEX IF NOT EXISTS audit_logs_workspace_created_idx
  ON public.audit_logs (workspace_id, created_at DESC);

-- 4. Idempotent Backfill of Missing Audit Logs Since 2026-10-10
DO $$
DECLARE
  v_since TIMESTAMPTZ := '2026-10-10T00:00:00Z'::timestamptz;
  v_default_ws UUID;
  v_owner_name TEXT;
  v_inserted INTEGER := 0;
  v_cnt INTEGER := 0;
BEGIN
  -- Resolve primary/fallback workspace & display name
  SELECT id INTO v_default_ws
  FROM public.workspaces
  ORDER BY created_at ASC
  LIMIT 1;

  IF v_default_ws IS NULL THEN
    RAISE NOTICE 'No workspace found; skipping audit_logs backfill.';
    RETURN;
  END IF;

  SELECT full_name INTO v_owner_name
  FROM public.app_users
  WHERE workspace_id = v_default_ws AND role IN ('admin', 'owner')
  ORDER BY created_at ASC
  LIMIT 1;
  v_owner_name := COALESCE(NULLIF(btrim(v_owner_name), ''), 'سیستم (بازیابی تاریخچه)');

  -- 4.1 Attendance logs
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'attendance_logs') THEN
    INSERT INTO public.audit_logs (
      id, workspace_id, user_id, user_name, project_id,
      action_type, entity_type, entity_id, details, created_at
    )
    SELECT
      md5('backfill:attendance_logs:' || al.id)::uuid,
      COALESCE(
        al.workspace_id,
        (SELECT lor.workspace_id FROM public.legacy_owner_registry lor WHERE lor.owner_id = COALESCE(al.owner_id, al.user_id) LIMIT 1),
        (SELECT ws.id FROM public.workspaces ws WHERE ws.owner_id = COALESCE(al.owner_id, al.user_id) ORDER BY ws.created_at ASC LIMIT 1),
        v_default_ws
      ),
      NULL,
      v_owner_name,
      NULL,
      'CREATE_ATTENDANCE',
      'attendance',
      al.id,
      jsonb_build_object(
        'description', 'ثبت کارکرد ' || COALESCE(NULLIF(btrim(w.name), ''), 'پرسنل') || ' در تاریخ ' || COALESCE(al.date::text, ''),
        'date', al.date::text,
        'workerId', al.worker_id,
        'workerName', COALESCE(w.name, ''),
        'totalDayPay', COALESCE(al.total_day_pay, 0),
        'backfilled', true
      ),
      GREATEST(COALESCE(al.updated_at, al.date::timestamptz, now()), v_since)
    FROM public.attendance_logs al
    LEFT JOIN public.workers w ON w.id = al.worker_id
    WHERE al.deleted_at IS NULL
      AND (
        al.date >= '2026-10-10'::date
        OR COALESCE(al.updated_at, '1970-01-01'::timestamptz) >= v_since
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.audit_logs existing
        WHERE existing.entity_id = al.id AND existing.entity_type IN ('attendance', 'attendance_logs')
      )
    ON CONFLICT (id) DO NOTHING;

    GET DIAGNOSTICS v_cnt = ROW_COUNT;
    v_inserted := v_inserted + v_cnt;
  END IF;

  -- 4.2 Payments & Settlements
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'payments') THEN
    INSERT INTO public.audit_logs (
      id, workspace_id, user_id, user_name, project_id,
      action_type, entity_type, entity_id, details, created_at
    )
    SELECT
      md5('backfill:payments:' || p.id)::uuid,
      COALESCE(
        p.workspace_id,
        (SELECT lor.workspace_id FROM public.legacy_owner_registry lor WHERE lor.owner_id = p.owner_id LIMIT 1),
        (SELECT ws.id FROM public.workspaces ws WHERE ws.owner_id = p.owner_id ORDER BY ws.created_at ASC LIMIT 1),
        v_default_ws
      ),
      NULL,
      v_owner_name,
      NULL,
      CASE WHEN p.type = 'settlement' THEN 'SETTLEMENT_CREATED' ELSE 'CREATE_PAYMENT' END,
      'payment',
      p.id,
      jsonb_build_object(
        'description',
          CASE
            WHEN p.type = 'settlement' THEN 'ثبت تسویه‌حساب '
            WHEN p.type = 'loan_repayment' THEN 'ثبت بازپرداخت وام '
            ELSE 'ثبت پرداختی / مساعده '
          END
          || COALESCE(NULLIF(btrim(w.name), ''), NULLIF(btrim(p.payload->>'workerName'), ''), 'پرسنل')
          || ' به مبلغ ' || COALESCE(p.amount::text, '0')
          || CASE WHEN COALESCE(p.record_date, '') <> '' THEN ' در تاریخ ' || p.record_date ELSE '' END,
        'amount', COALESCE(p.amount, 0),
        'type', COALESCE(p.type, 'advance'),
        'date', COALESCE(p.record_date, p.payload->>'date', ''),
        'workerId', p.worker_id,
        'backfilled', true
      ),
      COALESCE(p.updated_at, p.created_at, now())
    FROM public.payments p
    LEFT JOIN public.workers w ON w.id = p.worker_id
    WHERE p.deleted_at IS NULL
      AND COALESCE(p.updated_at, p.created_at, '1970-01-01'::timestamptz) >= v_since
      AND NOT EXISTS (
        SELECT 1 FROM public.audit_logs existing
        WHERE existing.entity_id = p.id AND existing.entity_type IN ('payment', 'payments')
      )
    ON CONFLICT (id) DO NOTHING;

    GET DIAGNOSTICS v_cnt = ROW_COUNT;
    v_inserted := v_inserted + v_cnt;
  END IF;

  -- 4.3 Expenses
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'expenses') THEN
    INSERT INTO public.audit_logs (
      id, workspace_id, user_id, user_name, project_id,
      action_type, entity_type, entity_id, details, created_at
    )
    SELECT
      md5('backfill:expenses:' || e.id)::uuid,
      COALESCE(
        e.workspace_id,
        (SELECT lor.workspace_id FROM public.legacy_owner_registry lor WHERE lor.owner_id = COALESCE(e.owner_id, e.user_id) LIMIT 1),
        (SELECT ws.id FROM public.workspaces ws WHERE ws.owner_id = COALESCE(e.owner_id, e.user_id) ORDER BY ws.created_at ASC LIMIT 1),
        v_default_ws
      ),
      NULL,
      v_owner_name,
      NULL,
      'CREATE_EXPENSE',
      'expense',
      e.id,
      jsonb_build_object(
        'description',
          'ثبت هزینه: ' || COALESCE(NULLIF(btrim(e.payload->>'title'), ''), 'هزینه')
          || ' به مبلغ ' || COALESCE(e.amount::text, '0')
          || CASE WHEN COALESCE(e.record_date, '') <> '' THEN ' در تاریخ ' || e.record_date ELSE '' END,
        'amount', COALESCE(e.amount, 0),
        'date', COALESCE(e.record_date, ''),
        'backfilled', true
      ),
      COALESCE(e.updated_at, e.created_at, now())
    FROM public.expenses e
    WHERE e.deleted_at IS NULL
      AND COALESCE(e.updated_at, e.created_at, '1970-01-01'::timestamptz) >= v_since
      AND NOT EXISTS (
        SELECT 1 FROM public.audit_logs existing
        WHERE existing.entity_id = e.id AND existing.entity_type IN ('expense', 'expenses')
      )
    ON CONFLICT (id) DO NOTHING;

    GET DIAGNOSTICS v_cnt = ROW_COUNT;
    v_inserted := v_inserted + v_cnt;
  END IF;

  -- 4.4 Staff Loans
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'loans') THEN
    INSERT INTO public.audit_logs (
      id, workspace_id, user_id, user_name, project_id,
      action_type, entity_type, entity_id, details, created_at
    )
    SELECT
      md5('backfill:loans:' || l.id)::uuid,
      COALESCE(
        l.workspace_id,
        (SELECT lor.workspace_id FROM public.legacy_owner_registry lor WHERE lor.owner_id = l.owner_id LIMIT 1),
        (SELECT ws.id FROM public.workspaces ws WHERE ws.owner_id = l.owner_id ORDER BY ws.created_at ASC LIMIT 1),
        v_default_ws
      ),
      NULL,
      v_owner_name,
      NULL,
      'CREATE_LOAN',
      'loan',
      l.id,
      jsonb_build_object(
        'description',
          'ثبت وام برای ' || COALESCE(NULLIF(btrim(w.name), ''), NULLIF(btrim(l.payload->>'workerName'), ''), 'پرسنل')
          || ' به مبلغ ' || COALESCE(l.amount::text, '0'),
        'amount', COALESCE(l.amount, 0),
        'workerId', l.worker_id,
        'backfilled', true
      ),
      COALESCE(l.updated_at, l.created_at, now())
    FROM public.loans l
    LEFT JOIN public.workers w ON w.id = l.worker_id
    WHERE l.deleted_at IS NULL
      AND COALESCE(l.updated_at, l.created_at, '1970-01-01'::timestamptz) >= v_since
      AND NOT EXISTS (
        SELECT 1 FROM public.audit_logs existing
        WHERE existing.entity_id = l.id AND existing.entity_type IN ('loan', 'loans')
      )
    ON CONFLICT (id) DO NOTHING;

    GET DIAGNOSTICS v_cnt = ROW_COUNT;
    v_inserted := v_inserted + v_cnt;
  END IF;

  -- 4.5 Cheques
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'cheques') THEN
    INSERT INTO public.audit_logs (
      id, workspace_id, user_id, user_name, project_id,
      action_type, entity_type, entity_id, details, created_at
    )
    SELECT
      md5('backfill:cheques:' || c.id)::uuid,
      COALESCE(
        c.workspace_id,
        (SELECT lor.workspace_id FROM public.legacy_owner_registry lor WHERE lor.owner_id = c.owner_id LIMIT 1),
        (SELECT ws.id FROM public.workspaces ws WHERE ws.owner_id = c.owner_id ORDER BY ws.created_at ASC LIMIT 1),
        v_default_ws
      ),
      NULL,
      v_owner_name,
      NULL,
      'CREATE_CHEQUE',
      'cheque',
      c.id,
      jsonb_build_object(
        'description',
          'ثبت چک شماره ' || COALESCE(NULLIF(btrim(c.payload->>'chequeNumber'), ''), '-')
          || ' به مبلغ ' || COALESCE(c.amount::text, '0'),
        'amount', COALESCE(c.amount, 0),
        'backfilled', true
      ),
      COALESCE(c.updated_at, c.created_at, now())
    FROM public.cheques c
    WHERE c.deleted_at IS NULL
      AND COALESCE(c.updated_at, c.created_at, '1970-01-01'::timestamptz) >= v_since
      AND NOT EXISTS (
        SELECT 1 FROM public.audit_logs existing
        WHERE existing.entity_id = c.id AND existing.entity_type IN ('cheque', 'cheques')
      )
    ON CONFLICT (id) DO NOTHING;

    GET DIAGNOSTICS v_cnt = ROW_COUNT;
    v_inserted := v_inserted + v_cnt;
  END IF;

  -- 4.6 Contracts
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'contracts') THEN
    INSERT INTO public.audit_logs (
      id, workspace_id, user_id, user_name, project_id,
      action_type, entity_type, entity_id, details, created_at
    )
    SELECT
      md5('backfill:contracts:' || ct.id)::uuid,
      COALESCE(
        ct.workspace_id,
        (SELECT lor.workspace_id FROM public.legacy_owner_registry lor WHERE lor.owner_id = ct.owner_id LIMIT 1),
        (SELECT ws.id FROM public.workspaces ws WHERE ws.owner_id = ct.owner_id ORDER BY ws.created_at ASC LIMIT 1),
        v_default_ws
      ),
      NULL,
      v_owner_name,
      NULL,
      'CREATE_CONTRACT',
      'contract',
      ct.id,
      jsonb_build_object(
        'description',
          'ثبت قرارداد: ' || COALESCE(NULLIF(btrim(ct.payload->>'title'), ''), NULLIF(btrim(ct.payload->>'contractNumber'), ''), 'قرارداد'),
        'amount', COALESCE(ct.amount, 0),
        'backfilled', true
      ),
      COALESCE(ct.updated_at, ct.created_at, now())
    FROM public.contracts ct
    WHERE ct.deleted_at IS NULL
      AND COALESCE(ct.updated_at, ct.created_at, '1970-01-01'::timestamptz) >= v_since
      AND NOT EXISTS (
        SELECT 1 FROM public.audit_logs existing
        WHERE existing.entity_id = ct.id AND existing.entity_type IN ('contract', 'contracts')
      )
    ON CONFLICT (id) DO NOTHING;

    GET DIAGNOSTICS v_cnt = ROW_COUNT;
    v_inserted := v_inserted + v_cnt;
  END IF;

  -- 4.7 Treasury Incomes
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'treasury_incomes') THEN
    INSERT INTO public.audit_logs (
      id, workspace_id, user_id, user_name, project_id,
      action_type, entity_type, entity_id, details, created_at
    )
    SELECT
      md5('backfill:treasury_incomes:' || ti.id)::uuid,
      COALESCE(
        ti.workspace_id,
        (SELECT lor.workspace_id FROM public.legacy_owner_registry lor WHERE lor.owner_id = ti.owner_id LIMIT 1),
        (SELECT ws.id FROM public.workspaces ws WHERE ws.owner_id = ti.owner_id ORDER BY ws.created_at ASC LIMIT 1),
        v_default_ws
      ),
      NULL,
      v_owner_name,
      NULL,
      'CREATE_INCOME',
      'income',
      ti.id,
      jsonb_build_object(
        'description',
          'ثبت واریزی / درآمد: ' || COALESCE(NULLIF(btrim(ti.payload->>'title'), ''), 'درآمد')
          || ' به مبلغ ' || COALESCE(ti.amount::text, '0'),
        'amount', COALESCE(ti.amount, 0),
        'backfilled', true
      ),
      COALESCE(ti.updated_at, ti.created_at, now())
    FROM public.treasury_incomes ti
    WHERE ti.deleted_at IS NULL
      AND COALESCE(ti.updated_at, ti.created_at, '1970-01-01'::timestamptz) >= v_since
      AND NOT EXISTS (
        SELECT 1 FROM public.audit_logs existing
        WHERE existing.entity_id = ti.id AND existing.entity_type IN ('income', 'treasury_incomes')
      )
    ON CONFLICT (id) DO NOTHING;

    GET DIAGNOSTICS v_cnt = ROW_COUNT;
    v_inserted := v_inserted + v_cnt;
  END IF;

  -- 4.8 Account Transfers
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'account_transfers') THEN
    INSERT INTO public.audit_logs (
      id, workspace_id, user_id, user_name, project_id,
      action_type, entity_type, entity_id, details, created_at
    )
    SELECT
      md5('backfill:account_transfers:' || tr.id)::uuid,
      COALESCE(
        tr.workspace_id,
        (SELECT lor.workspace_id FROM public.legacy_owner_registry lor WHERE lor.owner_id = tr.owner_id LIMIT 1),
        (SELECT ws.id FROM public.workspaces ws WHERE ws.owner_id = tr.owner_id ORDER BY ws.created_at ASC LIMIT 1),
        v_default_ws
      ),
      NULL,
      v_owner_name,
      NULL,
      'CREATE_TRANSFER',
      'transfer',
      tr.id,
      jsonb_build_object(
        'description', 'ثبت انتقال بین حساب به مبلغ ' || COALESCE(tr.amount::text, '0'),
        'amount', COALESCE(tr.amount, 0),
        'backfilled', true
      ),
      COALESCE(tr.updated_at, tr.created_at, now())
    FROM public.account_transfers tr
    WHERE tr.deleted_at IS NULL
      AND COALESCE(tr.updated_at, tr.created_at, '1970-01-01'::timestamptz) >= v_since
      AND NOT EXISTS (
        SELECT 1 FROM public.audit_logs existing
        WHERE existing.entity_id = tr.id AND existing.entity_type IN ('transfer', 'account_transfers')
      )
    ON CONFLICT (id) DO NOTHING;

    GET DIAGNOSTICS v_cnt = ROW_COUNT;
    v_inserted := v_inserted + v_cnt;
  END IF;

  RAISE NOTICE 'KarSync audit_logs backfill complete: % new rows inserted.', v_inserted;
END $$;

NOTIFY pgrst, 'reload schema';
