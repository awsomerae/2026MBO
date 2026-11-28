-- ============================================================================
-- 2026년 에이치엘비셀 온라인 MBO 인사평가 시스템
-- 01_schema_and_rls.sql
--
-- 보안 원칙:
-- 1. 모든 테이블에 ENABLE ROW LEVEL SECURITY (Deny-by-default) 적용
-- 2. 피평가자 작성(mbo_items)과 평가자 채점(mbo_evaluations) 물리적 분리
-- 3. 점수 계산(score), 가중치 합계 검증, 제출 잠금(draft만 수정 가능)을 DB 트리거/RLS에서 강제
-- 4. 관리자 변경 및 평가 조회 행위를 audit_logs에 자동/강제 기록
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 0. 설정 상수 함수 (달성도 상한값)
-- 기본 1.0000 (100%). 추후 120% 등으로 상향 시 이 함수의 반환값만 수정하세요.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_max_achievement_rate()
RETURNS numeric
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT 1.0000::numeric;
$$;

-- ----------------------------------------------------------------------------
-- 1. 테이블 정의 (7개 핵심 테이블)
-- ----------------------------------------------------------------------------

-- 1.1 사용자 프로필 (auth.users와 1:1)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text UNIQUE NOT NULL,
  name text NOT NULL,
  is_ceo boolean NOT NULL DEFAULT false,
  is_admin boolean NOT NULL DEFAULT false,
  must_change_password boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 1.2 평가 대상 팀 (6개 팀)
CREATE TABLE IF NOT EXISTS public.teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  name text UNIQUE NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 1.3 사용자-팀 소속 (1:N 겸직 지원)
CREATE TABLE IF NOT EXISTS public.team_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('leader', 'member')),
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, team_id)
);

-- 사용자당 주 소속(is_primary = true)은 최대 1개만 허용
CREATE UNIQUE INDEX IF NOT EXISTS uq_team_memberships_primary_user
  ON public.team_memberships (user_id)
  WHERE is_primary = true;

-- 1.4 MBO 시트 헤더 (팀 시트 / 개인 시트 2원화)
CREATE TABLE IF NOT EXISTS public.mbo_sheets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  eval_year integer NOT NULL DEFAULT 2026,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope IN ('team', 'personal')),
  owner_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  evaluator_id uuid NOT NULL REFERENCES public.profiles(id),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted')),
  submitted_at timestamptz,
  rejection_reason text,
  rejected_at timestamptz,
  rejected_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 팀당 1개 팀 시트, (연도, 팀, 개인)당 1개 개인 시트
CREATE UNIQUE INDEX IF NOT EXISTS uq_mbo_sheets_team
  ON public.mbo_sheets (eval_year, team_id)
  WHERE scope = 'team';

CREATE UNIQUE INDEX IF NOT EXISTS uq_mbo_sheets_personal
  ON public.mbo_sheets (eval_year, team_id, owner_id)
  WHERE scope = 'personal';

CREATE INDEX IF NOT EXISTS idx_mbo_sheets_owner ON public.mbo_sheets (owner_id);
CREATE INDEX IF NOT EXISTS idx_mbo_sheets_evaluator ON public.mbo_sheets (evaluator_id);
CREATE INDEX IF NOT EXISTS idx_mbo_sheets_team ON public.mbo_sheets (team_id);

-- 1.5 MBO 목표 항목 (피평가자 작성 테이블 — 동적 N개 행)
CREATE TABLE IF NOT EXISTS public.mbo_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sheet_id uuid NOT NULL REFERENCES public.mbo_sheets(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN ('team', 'collab', 'personal')),
  item_no integer NOT NULL CHECK (item_no >= 1),
  goal text NOT NULL DEFAULT '',
  plan text NOT NULL DEFAULT '',
  h1_result text NOT NULL DEFAULT '',
  h2_result text NOT NULL DEFAULT '',
  weight numeric(6,4) NOT NULL DEFAULT 0 CHECK (weight >= 0 AND weight <= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mbo_items_sheet_cat_no
  ON public.mbo_items (sheet_id, category, item_no);

-- 1.6 MBO 평가 채점 테이블 (평가자 전용 — 피평가자 SELECT 원천 차단)
CREATE TABLE IF NOT EXISTS public.mbo_evaluations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id uuid UNIQUE NOT NULL REFERENCES public.mbo_items(id) ON DELETE CASCADE,
  sheet_id uuid NOT NULL REFERENCES public.mbo_sheets(id) ON DELETE CASCADE,
  evaluator_id uuid NOT NULL REFERENCES public.profiles(id),
  achievement_rate numeric(6,4) CHECK (achievement_rate IS NULL OR achievement_rate >= 0),
  score numeric(7,2),
  evaluator_comment text,
  eval_status text NOT NULL DEFAULT 'draft' CHECK (eval_status IN ('draft', 'submitted')),
  submitted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mbo_evaluations_sheet ON public.mbo_evaluations (sheet_id);
CREATE INDEX IF NOT EXISTS idx_mbo_evaluations_evaluator ON public.mbo_evaluations (evaluator_id);

-- 1.7 감사 로그 테이블 (관리자 수정·조회 및 주요 상태 변경 추적)
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_email text,
  actor_name text,
  action text NOT NULL,
  table_name text NOT NULL,
  record_id text,
  target_user_id uuid,
  old_data jsonb,
  new_data jsonb,
  details jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id ON public.audit_logs (actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_table_name ON public.audit_logs (table_name);

-- ----------------------------------------------------------------------------
-- 2. RLS 무한재귀 방지용 SECURITY DEFINER 헬퍼 함수
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT p.is_admin FROM public.profiles p WHERE p.id = auth.uid()),
    false
  );
$$;

CREATE OR REPLACE FUNCTION public.is_ceo()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT p.is_ceo FROM public.profiles p WHERE p.id = auth.uid()),
    false
  );
$$;

CREATE OR REPLACE FUNCTION public.is_team_member(p_team_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.team_memberships tm
    WHERE tm.user_id = auth.uid()
      AND tm.team_id = p_team_id
  );
$$;

CREATE OR REPLACE FUNCTION public.is_team_leader(p_team_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.team_memberships tm
    WHERE tm.user_id = auth.uid()
      AND tm.team_id = p_team_id
      AND tm.role = 'leader'
  );
$$;

CREATE OR REPLACE FUNCTION public.can_view_profile(p_profile_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p_profile_id = auth.uid()
    OR public.is_admin()
    OR public.is_ceo()
    OR EXISTS (
      SELECT 1
      FROM public.team_memberships tm_me
      JOIN public.team_memberships tm_target ON tm_target.team_id = tm_me.team_id
      WHERE tm_me.user_id = auth.uid()
        AND tm_target.user_id = p_profile_id
    )
    OR EXISTS (
      SELECT 1
      FROM public.mbo_sheets s
      WHERE (s.owner_id = auth.uid() AND s.evaluator_id = p_profile_id)
         OR (s.evaluator_id = auth.uid() AND s.owner_id = p_profile_id)
    );
$$;

CREATE OR REPLACE FUNCTION public.can_view_sheet(p_sheet_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.mbo_sheets s
    WHERE s.id = p_sheet_id
      AND (
        public.is_admin()
        OR public.is_ceo()
        OR s.owner_id = auth.uid()
        OR s.evaluator_id = auth.uid()
        OR (s.scope = 'team' AND public.is_team_member(s.team_id))
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.is_sheet_draft_owner(p_sheet_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.mbo_sheets s
    WHERE s.id = p_sheet_id
      AND s.owner_id = auth.uid()
      AND s.status = 'draft'
  );
$$;

-- ----------------------------------------------------------------------------
-- 3. updated_at 자동 갱신 & 비즈니스 규칙 강제 트리거
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.fn_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

DROP TRIGGER IF EXISTS trg_team_memberships_updated_at ON public.team_memberships;
CREATE TRIGGER trg_team_memberships_updated_at
  BEFORE UPDATE ON public.team_memberships
  FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

DROP TRIGGER IF EXISTS trg_mbo_sheets_updated_at ON public.mbo_sheets;
CREATE TRIGGER trg_mbo_sheets_updated_at
  BEFORE UPDATE ON public.mbo_sheets
  FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

DROP TRIGGER IF EXISTS trg_mbo_items_updated_at ON public.mbo_items;
CREATE TRIGGER trg_mbo_items_updated_at
  BEFORE UPDATE ON public.mbo_items
  FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

DROP TRIGGER IF EXISTS trg_mbo_evaluations_updated_at ON public.mbo_evaluations;
CREATE TRIGGER trg_mbo_evaluations_updated_at
  BEFORE UPDATE ON public.mbo_evaluations
  FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

-- 3.1 profiles 권한 상승 방지 트리거
CREATE OR REPLACE FUNCTION public.fn_guard_profiles_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.email IS DISTINCT FROM OLD.email
       OR NEW.name IS DISTINCT FROM OLD.name
       OR NEW.is_ceo IS DISTINCT FROM OLD.is_ceo
       OR NEW.is_admin IS DISTINCT FROM OLD.is_admin THEN
      RAISE EXCEPTION '일반 사용자는 프로필 권한 또는 계정 정보를 변경할 수 없습니다.';
    END IF;
    -- 일반 사용자는 최초 비밀번호 변경 완료(true -> false)만 가능
    IF OLD.must_change_password = false AND NEW.must_change_password = true THEN
      RAISE EXCEPTION '비밀번호 변경 강제 플래그를 되돌릴 수 없습니다.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profiles_update ON public.profiles;
CREATE TRIGGER trg_guard_profiles_update
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.fn_guard_profiles_update();

-- 3.2 mbo_sheets 제출 잠금 및 가중치 합계 검증 트리거
CREATE OR REPLACE FUNCTION public.fn_guard_mbo_sheets()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_team_weight numeric;
  v_collab_weight numeric;
  v_personal_weight numeric;
  v_team_cnt integer;
  v_collab_cnt integer;
  v_personal_cnt integer;
  v_empty_goal_cnt integer;
  v_allow_reject text;
BEGIN
  v_allow_reject := COALESCE(current_setting('app.allow_sheet_reject', true), '');

  IF TG_OP = 'UPDATE' AND auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    IF OLD.status = 'submitted' AND v_allow_reject <> 'on' THEN
      RAISE EXCEPTION '제출 완료된 시트는 수정할 수 없습니다. 평가자 반려 또는 관리자 잠금 해제가 필요합니다.';
    END IF;

    IF v_allow_reject <> 'on' THEN
      IF NEW.team_id IS DISTINCT FROM OLD.team_id
         OR NEW.scope IS DISTINCT FROM OLD.scope
         OR NEW.owner_id IS DISTINCT FROM OLD.owner_id
         OR NEW.evaluator_id IS DISTINCT FROM OLD.evaluator_id
         OR NEW.eval_year IS DISTINCT FROM OLD.eval_year
         OR NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason
         OR NEW.rejected_at IS DISTINCT FROM OLD.rejected_at
         OR NEW.rejected_by IS DISTINCT FROM OLD.rejected_by THEN
        RAISE EXCEPTION '작성자는 시트 메타정보 또는 반려 사유를 변경할 수 없습니다.';
      END IF;
    END IF;
  END IF;

  -- 제출 상태로 전환 시 영역별 가중치 합계 및 목표 입력 필수 검증
  IF NEW.status = 'submitted' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'submitted') THEN
    SELECT COUNT(*)
    INTO v_empty_goal_cnt
    FROM public.mbo_items
    WHERE sheet_id = NEW.id
      AND length(trim(COALESCE(goal, ''))) = 0;

    IF v_empty_goal_cnt > 0 THEN
      RAISE EXCEPTION '목표 내용이 비어 있는 행이 있어 제출할 수 없습니다.';
    END IF;

    IF NEW.scope = 'team' THEN
      SELECT
        COALESCE(SUM(weight) FILTER (WHERE category = 'team'), 0),
        COALESCE(SUM(weight) FILTER (WHERE category = 'collab'), 0),
        COUNT(*) FILTER (WHERE category = 'team'),
        COUNT(*) FILTER (WHERE category = 'collab')
      INTO v_team_weight, v_collab_weight, v_team_cnt, v_collab_cnt
      FROM public.mbo_items
      WHERE sheet_id = NEW.id;

      IF v_team_cnt = 0 OR ROUND(v_team_weight, 4) <> 0.5000 THEN
        RAISE EXCEPTION '팀목표 가중치 합계는 정확히 0.50(50%%)이어야 합니다. 현재 합계: %', ROUND(v_team_weight * 100, 2);
      END IF;

      IF v_collab_cnt = 0 OR ROUND(v_collab_weight, 4) <> 0.2000 THEN
        RAISE EXCEPTION '협업목표 가중치 합계는 정확히 0.20(20%%)이어야 합니다. 현재 합계: %', ROUND(v_collab_weight * 100, 2);
      END IF;
    ELSIF NEW.scope = 'personal' THEN
      SELECT
        COALESCE(SUM(weight) FILTER (WHERE category = 'personal'), 0),
        COUNT(*) FILTER (WHERE category = 'personal')
      INTO v_personal_weight, v_personal_cnt
      FROM public.mbo_items
      WHERE sheet_id = NEW.id;

      IF v_personal_cnt = 0 OR ROUND(v_personal_weight, 4) <> 0.3000 THEN
        RAISE EXCEPTION '개인목표 가중치 합계는 정확히 0.30(30%%)이어야 합니다. 현재 합계: %', ROUND(v_personal_weight * 100, 2);
      END IF;
    END IF;

    NEW.submitted_at := COALESCE(NEW.submitted_at, now());
    -- 재제출 시 이전 반려 안내 정리
    NEW.rejection_reason := NULL;
    NEW.rejected_at := NULL;
    NEW.rejected_by := NULL;
  ELSIF NEW.status = 'draft' AND (TG_OP = 'UPDATE' AND OLD.status = 'submitted') THEN
    NEW.submitted_at := NULL;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_mbo_sheets ON public.mbo_sheets;
CREATE TRIGGER trg_guard_mbo_sheets
  BEFORE INSERT OR UPDATE ON public.mbo_sheets
  FOR EACH ROW EXECUTE FUNCTION public.fn_guard_mbo_sheets();

-- 3.3 mbo_items 정합성 및 제출 잠금 트리거
CREATE OR REPLACE FUNCTION public.fn_guard_mbo_items()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sheet public.mbo_sheets%ROWTYPE;
  v_target_sheet_id uuid;
BEGIN
  v_target_sheet_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.sheet_id ELSE NEW.sheet_id END;

  SELECT * INTO v_sheet FROM public.mbo_sheets WHERE id = v_target_sheet_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION '유효하지 않은 MBO 시트입니다.';
  END IF;

  IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    IF v_sheet.status <> 'draft' THEN
      RAISE EXCEPTION '제출된 MBO 시트의 목표 항목은 수정하거나 삭제할 수 없습니다.';
    END IF;
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    IF TG_OP = 'UPDATE' AND NEW.sheet_id IS DISTINCT FROM OLD.sheet_id THEN
      RAISE EXCEPTION '항목의 소속 시트는 변경할 수 없습니다.';
    END IF;

    IF v_sheet.scope = 'team' AND NEW.category NOT IN ('team', 'collab') THEN
      RAISE EXCEPTION '팀 시트에는 팀목표(team)와 협업목표(collab)만 등록할 수 있습니다.';
    END IF;

    IF v_sheet.scope = 'personal' AND NEW.category <> 'personal' THEN
      RAISE EXCEPTION '개인 시트에는 개인목표(personal)만 등록할 수 있습니다.';
    END IF;

    RETURN NEW;
  END IF;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_mbo_items ON public.mbo_items;
CREATE TRIGGER trg_guard_mbo_items
  BEFORE INSERT OR UPDATE OR DELETE ON public.mbo_items
  FOR EACH ROW EXECUTE FUNCTION public.fn_guard_mbo_items();

-- 3.4 mbo_evaluations 점수 강제 계산 및 제출 잠금 트리거
CREATE OR REPLACE FUNCTION public.fn_guard_mbo_evaluations()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item public.mbo_items%ROWTYPE;
  v_sheet public.mbo_sheets%ROWTYPE;
  v_max_rate numeric;
BEGIN
  v_max_rate := public.get_max_achievement_rate();

  IF TG_OP = 'DELETE' THEN
    IF auth.uid() IS NOT NULL AND NOT public.is_admin() AND OLD.eval_status = 'submitted' THEN
      RAISE EXCEPTION '제출 완료된 평가는 삭제할 수 없습니다.';
    END IF;
    RETURN OLD;
  END IF;

  SELECT * INTO v_item FROM public.mbo_items WHERE id = NEW.item_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION '평가 대상 MBO 항목을 찾을 수 없습니다.';
  END IF;

  SELECT * INTO v_sheet FROM public.mbo_sheets WHERE id = v_item.sheet_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION '평가 대상 MBO 시트를 찾을 수 없습니다.';
  END IF;

  -- sheet_id 및 evaluator_id 무결성 동기화
  NEW.sheet_id := v_sheet.id;

  IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    IF v_sheet.evaluator_id <> auth.uid() THEN
      RAISE EXCEPTION '해당 MBO 시트의 지정 평가자만 채점할 수 있습니다.';
    END IF;
    NEW.evaluator_id := v_sheet.evaluator_id;

    IF TG_OP = 'UPDATE' AND OLD.eval_status = 'submitted' THEN
      RAISE EXCEPTION '제출 완료된 평가는 수정할 수 없습니다. 관리자에게 잠금 해제를 요청하세요.';
    END IF;

    IF NEW.eval_status = 'submitted' AND v_sheet.status <> 'submitted' THEN
      RAISE EXCEPTION '피평가자가 시트를 최종 제출한 상태에서만 평가를 제출할 수 있습니다.';
    END IF;
  ELSE
    NEW.evaluator_id := COALESCE(NEW.evaluator_id, v_sheet.evaluator_id);
  END IF;

  IF NEW.achievement_rate IS NOT NULL THEN
    IF NEW.achievement_rate < 0 OR NEW.achievement_rate > v_max_rate THEN
      RAISE EXCEPTION '달성도는 0%% 이상 %%% 이하만 입력할 수 있습니다.', ROUND(v_max_rate * 100, 2);
    END IF;
  END IF;

  IF NEW.eval_status = 'submitted' THEN
    IF NEW.achievement_rate IS NULL THEN
      RAISE EXCEPTION '달성도가 입력되지 않은 항목이 있어 평가를 제출할 수 없습니다.';
    END IF;
    NEW.submitted_at := COALESCE(NEW.submitted_at, now());
  ELSE
    NEW.submitted_at := NULL;
  END IF;

  -- ★ 점수 계산 DB 강제 (클라이언트 전송값 무시)
  IF NEW.achievement_rate IS NULL THEN
    NEW.score := NULL;
  ELSE
    NEW.score := ROUND(v_item.weight * NEW.achievement_rate * 100.0, 2);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_mbo_evaluations ON public.mbo_evaluations;
CREATE TRIGGER trg_guard_mbo_evaluations
  BEFORE INSERT OR UPDATE OR DELETE ON public.mbo_evaluations
  FOR EACH ROW EXECUTE FUNCTION public.fn_guard_mbo_evaluations();

-- 3.5 mbo_items 가중치 변경 시 기존 평가 점수(draft) 자동 재계산
CREATE OR REPLACE FUNCTION public.fn_sync_eval_score_on_item_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.weight IS DISTINCT FROM OLD.weight THEN
    UPDATE public.mbo_evaluations
    SET score = CASE
      WHEN achievement_rate IS NULL THEN NULL
      ELSE ROUND(NEW.weight * achievement_rate * 100.0, 2)
    END
    WHERE item_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_eval_score_on_item_change ON public.mbo_items;
CREATE TRIGGER trg_sync_eval_score_on_item_change
  AFTER UPDATE OF weight ON public.mbo_items
  FOR EACH ROW EXECUTE FUNCTION public.fn_sync_eval_score_on_item_change();

-- 3.5b 시트 평가자 수동 매칭 변경 시 기존 채점 레코드의 evaluator_id 자동 동기화
CREATE OR REPLACE FUNCTION public.fn_sync_evaluator_on_sheet_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.evaluator_id IS DISTINCT FROM OLD.evaluator_id THEN
    UPDATE public.mbo_evaluations
    SET evaluator_id = NEW.evaluator_id
    WHERE sheet_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_evaluator_on_sheet_change ON public.mbo_sheets;
CREATE TRIGGER trg_sync_evaluator_on_sheet_change
  AFTER UPDATE OF evaluator_id ON public.mbo_sheets
  FOR EACH ROW EXECUTE FUNCTION public.fn_sync_evaluator_on_sheet_change();

-- 3.6 평가 제출 시 시트 내 모든 항목 채점 완료 여부 검증 (트랜잭션 커밋 시점 Deferred Trigger)
CREATE OR REPLACE FUNCTION public.fn_verify_eval_submission_complete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_missing_cnt integer;
  v_draft_cnt integer;
BEGIN
  IF NEW.eval_status = 'submitted' THEN
    SELECT COUNT(*)
    INTO v_missing_cnt
    FROM public.mbo_items i
    LEFT JOIN public.mbo_evaluations e ON e.item_id = i.id
    WHERE i.sheet_id = NEW.sheet_id
      AND (e.id IS NULL OR e.achievement_rate IS NULL OR e.eval_status <> 'submitted');

    IF v_missing_cnt > 0 THEN
      RAISE EXCEPTION '시트 내 모든 항목의 달성도를 입력하고 함께 제출해야 합니다. (미완료 항목 %건)', v_missing_cnt;
    END IF;
  ELSE
    SELECT COUNT(*)
    INTO v_draft_cnt
    FROM public.mbo_evaluations e
    WHERE e.sheet_id = NEW.sheet_id
      AND e.eval_status = 'submitted';

    IF v_draft_cnt > 0 AND auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
      RAISE EXCEPTION '이미 제출된 평가와 임시저장 상태가 혼재할 수 없습니다.';
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_verify_eval_submission_complete ON public.mbo_evaluations;
CREATE CONSTRAINT TRIGGER trg_verify_eval_submission_complete
  AFTER INSERT OR UPDATE ON public.mbo_evaluations
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.fn_verify_eval_submission_complete();

-- ----------------------------------------------------------------------------
-- 4. 감사 로그(audit_logs) 자동 기록 트리거
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.fn_audit_log()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid;
  v_actor_email text;
  v_actor_name text;
  v_record_id text;
  v_target_user_id uuid;
  v_old_json jsonb;
  v_new_json jsonb;
BEGIN
  IF COALESCE(current_setting('app.skip_audit', true), '') = 'on' THEN
    RETURN NULL;
  END IF;

  v_actor_id := auth.uid();
  IF v_actor_id IS NOT NULL THEN
    SELECT email, name INTO v_actor_email, v_actor_name
    FROM public.profiles
    WHERE id = v_actor_id;
  ELSE
    v_actor_email := 'system/service_role';
    v_actor_name := 'SYSTEM';
  END IF;

  v_old_json := CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) ELSE NULL END;
  v_new_json := CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) ELSE NULL END;

  v_record_id := COALESCE(v_new_json->>'id', v_old_json->>'id');

  -- 대상 사용자 식별
  IF TG_TABLE_NAME = 'profiles' THEN
    v_target_user_id := COALESCE((v_new_json->>'id')::uuid, (v_old_json->>'id')::uuid);
  ELSIF TG_TABLE_NAME = 'team_memberships' THEN
    v_target_user_id := COALESCE((v_new_json->>'user_id')::uuid, (v_old_json->>'user_id')::uuid);
  ELSIF TG_TABLE_NAME = 'mbo_sheets' THEN
    v_target_user_id := COALESCE((v_new_json->>'owner_id')::uuid, (v_old_json->>'owner_id')::uuid);
  ELSIF TG_TABLE_NAME IN ('mbo_items', 'mbo_evaluations') THEN
    SELECT owner_id INTO v_target_user_id
    FROM public.mbo_sheets
    WHERE id = COALESCE((v_new_json->>'sheet_id')::uuid, (v_old_json->>'sheet_id')::uuid);
  END IF;

  INSERT INTO public.audit_logs (
    actor_id, actor_email, actor_name,
    action, table_name, record_id, target_user_id,
    old_data, new_data
  ) VALUES (
    v_actor_id, v_actor_email, v_actor_name,
    TG_OP, TG_TABLE_NAME, v_record_id, v_target_user_id,
    v_old_json, v_new_json
  );

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_profiles ON public.profiles;
CREATE TRIGGER trg_audit_profiles
  AFTER INSERT OR UPDATE OR DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.fn_audit_log();

DROP TRIGGER IF EXISTS trg_audit_team_memberships ON public.team_memberships;
CREATE TRIGGER trg_audit_team_memberships
  AFTER INSERT OR UPDATE OR DELETE ON public.team_memberships
  FOR EACH ROW EXECUTE FUNCTION public.fn_audit_log();

DROP TRIGGER IF EXISTS trg_audit_mbo_sheets ON public.mbo_sheets;
CREATE TRIGGER trg_audit_mbo_sheets
  AFTER INSERT OR UPDATE OR DELETE ON public.mbo_sheets
  FOR EACH ROW EXECUTE FUNCTION public.fn_audit_log();

DROP TRIGGER IF EXISTS trg_audit_mbo_items ON public.mbo_items;
CREATE TRIGGER trg_audit_mbo_items
  AFTER INSERT OR UPDATE OR DELETE ON public.mbo_items
  FOR EACH ROW EXECUTE FUNCTION public.fn_audit_log();

DROP TRIGGER IF EXISTS trg_audit_mbo_evaluations ON public.mbo_evaluations;
CREATE TRIGGER trg_audit_mbo_evaluations
  AFTER INSERT OR UPDATE OR DELETE ON public.mbo_evaluations
  FOR EACH ROW EXECUTE FUNCTION public.fn_audit_log();

-- ----------------------------------------------------------------------------
-- 5. 워크플로우 RPC 함수 (반려, 관리자 잠금해제, 관리자 조회 감사)
-- ----------------------------------------------------------------------------

-- 5.1 평가자/관리자 시트 반려 (submitted -> draft)
CREATE OR REPLACE FUNCTION public.reject_mbo_sheet(
  p_sheet_id uuid,
  p_reason text
)
RETURNS public.mbo_sheets
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sheet public.mbo_sheets%ROWTYPE;
  v_eval_submitted_cnt integer;
  v_actor_email text;
  v_actor_name text;
  v_reason text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION '인증이 필요합니다.';
  END IF;

  v_reason := trim(COALESCE(p_reason, ''));
  IF length(v_reason) = 0 THEN
    RAISE EXCEPTION '반려 사유를 반드시 입력해 주세요.';
  END IF;

  SELECT * INTO v_sheet FROM public.mbo_sheets WHERE id = p_sheet_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION '대상 시트를 찾을 수 없습니다.';
  END IF;

  IF NOT (public.is_admin() OR v_sheet.evaluator_id = auth.uid()) THEN
    RAISE EXCEPTION '해당 시트의 평가자 또는 관리자만 반려할 수 있습니다.';
  END IF;

  IF v_sheet.status <> 'submitted' THEN
    RAISE EXCEPTION '제출된 상태(submitted)의 시트만 반려할 수 있습니다.';
  END IF;

  SELECT COUNT(*)
  INTO v_eval_submitted_cnt
  FROM public.mbo_evaluations
  WHERE sheet_id = p_sheet_id AND eval_status = 'submitted';

  IF v_eval_submitted_cnt > 0 AND NOT public.is_admin() THEN
    RAISE EXCEPTION '이미 최종 제출된 평가가 있어 반려할 수 없습니다. 관리자에게 잠금 해제를 요청하세요.';
  END IF;

  PERFORM set_config('app.allow_sheet_reject', 'on', true);

  UPDATE public.mbo_sheets
  SET status = 'draft',
      submitted_at = NULL,
      rejection_reason = v_reason,
      rejected_at = now(),
      rejected_by = auth.uid()
  WHERE id = p_sheet_id
  RETURNING * INTO v_sheet;

  SELECT email, name INTO v_actor_email, v_actor_name
  FROM public.profiles WHERE id = auth.uid();

  INSERT INTO public.audit_logs (
    actor_id, actor_email, actor_name,
    action, table_name, record_id, target_user_id, details
  ) VALUES (
    auth.uid(), v_actor_email, v_actor_name,
    'REJECT_SHEET', 'mbo_sheets', p_sheet_id::text, v_sheet.owner_id,
    jsonb_build_object('reason', v_reason, 'scope', v_sheet.scope, 'team_id', v_sheet.team_id)
  );

  RETURN v_sheet;
END;
$$;

-- 5.2 관리자 전용 잠금 해제 (작성 시트 / 평가 시트 / 둘 다)
CREATE OR REPLACE FUNCTION public.admin_unlock_sheet(
  p_sheet_id uuid,
  p_target text DEFAULT 'both',
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sheet public.mbo_sheets%ROWTYPE;
  v_actor_email text;
  v_actor_name text;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION '관리자 권한이 필요합니다.';
  END IF;

  IF p_target NOT IN ('sheet', 'evaluation', 'both') THEN
    RAISE EXCEPTION '유효하지 않은 잠금 해제 대상입니다.';
  END IF;

  SELECT * INTO v_sheet FROM public.mbo_sheets WHERE id = p_sheet_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION '시트를 찾을 수 없습니다.';
  END IF;

  IF p_target IN ('sheet', 'both') THEN
    UPDATE public.mbo_sheets
    SET status = 'draft',
        submitted_at = NULL,
        rejection_reason = COALESCE(NULLIF(trim(COALESCE(p_reason, '')), ''), rejection_reason),
        rejected_at = CASE WHEN NULLIF(trim(COALESCE(p_reason, '')), '') IS NOT NULL THEN now() ELSE rejected_at END,
        rejected_by = CASE WHEN NULLIF(trim(COALESCE(p_reason, '')), '') IS NOT NULL THEN auth.uid() ELSE rejected_by END
    WHERE id = p_sheet_id;
  END IF;

  IF p_target IN ('evaluation', 'both') THEN
    UPDATE public.mbo_evaluations
    SET eval_status = 'draft',
        submitted_at = NULL
    WHERE sheet_id = p_sheet_id
      AND eval_status = 'submitted';
  END IF;

  SELECT email, name INTO v_actor_email, v_actor_name
  FROM public.profiles WHERE id = auth.uid();

  INSERT INTO public.audit_logs (
    actor_id, actor_email, actor_name,
    action, table_name, record_id, target_user_id, details
  ) VALUES (
    auth.uid(), v_actor_email, v_actor_name,
    'ADMIN_UNLOCK', 'mbo_sheets', p_sheet_id::text, v_sheet.owner_id,
    jsonb_build_object('target', p_target, 'reason', p_reason)
  );

  RETURN jsonb_build_object('ok', true, 'sheet_id', p_sheet_id, 'target', p_target);
END;
$$;

-- 5.3 관리자 평가 조회 감사 기록 RPC
CREATE OR REPLACE FUNCTION public.admin_log_eval_view(
  p_sheet_id uuid DEFAULT NULL,
  p_context text DEFAULT 'admin_view'
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_email text;
  v_actor_name text;
  v_owner_id uuid;
  v_team_id uuid;
  v_scope text;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION '관리자 권한이 필요합니다.';
  END IF;

  SELECT email, name INTO v_actor_email, v_actor_name
  FROM public.profiles WHERE id = auth.uid();

  IF p_sheet_id IS NOT NULL THEN
    SELECT owner_id, team_id, scope
    INTO v_owner_id, v_team_id, v_scope
    FROM public.mbo_sheets WHERE id = p_sheet_id;
  END IF;

  INSERT INTO public.audit_logs (
    actor_id, actor_email, actor_name,
    action, table_name, record_id, target_user_id, details
  ) VALUES (
    auth.uid(), v_actor_email, v_actor_name,
    'ADMIN_VIEW_EVAL',
    CASE WHEN p_sheet_id IS NOT NULL THEN 'mbo_evaluations' ELSE 'v_final_scores' END,
    p_sheet_id::text,
    v_owner_id,
    jsonb_build_object(
      'context', p_context,
      'team_id', v_team_id,
      'scope', v_scope,
      'is_self_eval_record', (v_owner_id = auth.uid())
    )
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. 최종 점수 집계 뷰 (v_team_scores, v_final_scores)
-- ★ security_invoker = true 로 설정하여 뷰 호출 시에도 RLS 강제 적용!
-- ★ 관리자 및 대표이사만 결과 조회 가능 (일반 사용자는 0건 반환)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE VIEW public.v_team_scores
WITH (security_invoker = true) AS
SELECT
  s.eval_year,
  t.id AS team_id,
  t.code AS team_code,
  t.name AS team_name,
  t.sort_order,
  s.id AS team_sheet_id,
  s.owner_id AS leader_id,
  lp.name AS leader_name,
  s.evaluator_id,
  ep.name AS evaluator_name,
  s.status AS sheet_status,
  s.submitted_at AS sheet_submitted_at,
  COALESCE(
    CASE
      WHEN COUNT(e.id) = 0 THEN 'not_started'
      WHEN COUNT(i.id) > 0 AND COUNT(e.id) FILTER (WHERE e.eval_status = 'submitted') = COUNT(i.id) THEN 'submitted'
      ELSE 'draft'
    END,
    'not_started'
  ) AS eval_status,
  MAX(e.submitted_at) FILTER (WHERE e.eval_status = 'submitted') AS eval_submitted_at,
  CASE
    WHEN COUNT(e.score) FILTER (WHERE i.category = 'team') > 0
    THEN ROUND(SUM(e.score) FILTER (WHERE i.category = 'team'), 2)
    ELSE NULL
  END AS team_score,
  CASE
    WHEN COUNT(e.score) FILTER (WHERE i.category = 'collab') > 0
    THEN ROUND(SUM(e.score) FILTER (WHERE i.category = 'collab'), 2)
    ELSE NULL
  END AS collab_score,
  CASE
    WHEN COUNT(i.id) FILTER (WHERE i.category = 'team') > 0
     AND COUNT(e.score) FILTER (WHERE i.category = 'team') = COUNT(i.id) FILTER (WHERE i.category = 'team')
     AND COUNT(i.id) FILTER (WHERE i.category = 'collab') > 0
     AND COUNT(e.score) FILTER (WHERE i.category = 'collab') = COUNT(i.id) FILTER (WHERE i.category = 'collab')
    THEN ROUND(
      (
        COALESCE(SUM(e.score) FILTER (WHERE i.category = 'team'), 0)
        + COALESCE(SUM(e.score) FILTER (WHERE i.category = 'collab'), 0)
      ) / 0.7,
      2
    )
    ELSE NULL
  END AS team_converted_100,
  COUNT(i.id) FILTER (WHERE i.category = 'team') AS team_total_items,
  COUNT(e.score) FILTER (WHERE i.category = 'team') AS team_scored_items,
  COUNT(i.id) FILTER (WHERE i.category = 'collab') AS collab_total_items,
  COUNT(e.score) FILTER (WHERE i.category = 'collab') AS collab_scored_items,
  COUNT(i.id) AS total_items,
  COUNT(e.score) AS scored_items
FROM public.teams t
JOIN public.mbo_sheets s
  ON s.team_id = t.id AND s.scope = 'team'
JOIN public.profiles lp ON lp.id = s.owner_id
JOIN public.profiles ep ON ep.id = s.evaluator_id
LEFT JOIN public.mbo_items i ON i.sheet_id = s.id
LEFT JOIN public.mbo_evaluations e ON e.item_id = i.id
WHERE public.is_admin() OR public.is_ceo()
GROUP BY
  s.eval_year, t.id, t.code, t.name, t.sort_order,
  s.id, s.owner_id, lp.name, s.evaluator_id, ep.name, s.status, s.submitted_at;

CREATE OR REPLACE VIEW public.v_final_scores
WITH (security_invoker = true) AS
WITH primary_membership AS (
  SELECT
    tm.user_id,
    tm.team_id,
    tm.role,
    t.name AS team_name,
    t.sort_order AS team_sort
  FROM public.team_memberships tm
  JOIN public.teams t ON t.id = tm.team_id
  WHERE tm.is_primary = true
),
all_memberships_agg AS (
  SELECT
    tm.user_id,
    string_agg(
      t.name || CASE WHEN tm.is_primary THEN '(주)' ELSE '(겸직)' END,
      ', '
      ORDER BY tm.is_primary DESC, t.sort_order
    ) AS all_teams_display
  FROM public.team_memberships tm
  JOIN public.teams t ON t.id = tm.team_id
  GROUP BY tm.user_id
),
personal_agg AS (
  SELECT
    s.eval_year,
    s.owner_id,
    s.team_id,
    s.id AS personal_sheet_id,
    s.status AS personal_sheet_status,
    s.evaluator_id AS personal_evaluator_id,
    ep.name AS personal_evaluator_name,
    COALESCE(
      CASE
        WHEN COUNT(e.id) = 0 THEN 'not_started'
        WHEN COUNT(i.id) > 0 AND COUNT(e.id) FILTER (WHERE e.eval_status = 'submitted') = COUNT(i.id) THEN 'submitted'
        ELSE 'draft'
      END,
      'not_started'
    ) AS personal_eval_status,
    CASE
      WHEN COUNT(e.score) FILTER (WHERE i.category = 'personal') > 0
      THEN ROUND(SUM(e.score) FILTER (WHERE i.category = 'personal'), 2)
      ELSE NULL
    END AS personal_score,
    COUNT(i.id) AS personal_total_items,
    COUNT(e.score) AS personal_scored_items
  FROM public.mbo_sheets s
  JOIN public.profiles ep ON ep.id = s.evaluator_id
  LEFT JOIN public.mbo_items i ON i.sheet_id = s.id AND i.category = 'personal'
  LEFT JOIN public.mbo_evaluations e ON e.item_id = i.id
  WHERE s.scope = 'personal'
  GROUP BY s.eval_year, s.owner_id, s.team_id, s.id, s.status, s.evaluator_id, ep.name
)
SELECT
  COALESCE(ts.eval_year, pa.eval_year, 2026) AS eval_year,
  p.id AS user_id,
  p.name AS user_name,
  p.email,
  p.is_ceo,
  p.is_admin,
  CASE
    WHEN p.is_ceo THEN '대표이사'
    WHEN pm.role = 'leader' THEN '팀장'
    WHEN pm.role = 'member' THEN '팀원'
    ELSE '미지정'
  END AS role_label,
  pm.role AS membership_role,
  pm.team_id AS primary_team_id,
  CASE
    WHEN p.is_ceo THEN '대표이사'
    ELSE COALESCE(pm.team_name, '미배정')
  END AS primary_team_name,
  CASE
    WHEN p.is_ceo THEN 0
    ELSE COALESCE(pm.team_sort, 999)
  END AS primary_team_sort,
  COALESCE(ama.all_teams_display, CASE WHEN p.is_ceo THEN '전사 총괄' ELSE '-' END) AS all_teams_display,
  ts.team_sheet_id,
  ts.sheet_status AS team_sheet_status,
  ts.eval_status AS team_eval_status,
  pa.personal_sheet_id,
  pa.personal_sheet_status,
  pa.personal_eval_status,
  pa.personal_evaluator_name,
  ts.team_score,
  ts.collab_score,
  CASE
    WHEN p.is_ceo OR pm.role = 'leader' THEN NULL
    ELSE pa.personal_score
  END AS personal_score,
  ts.team_converted_100,
  CASE
    -- 대표이사: 평가 대상 제외
    WHEN p.is_ceo THEN NULL
    -- 팀장(겸직 정래호 포함): 주 소속(is_primary=true) 팀의 팀+협업 전체 항목 채점 완료 시 0.7로 나누어 100점 환산
    WHEN pm.role = 'leader' THEN ts.team_converted_100
    -- 일반 팀원: 팀/협업 + 개인 전체 항목 채점 완료 시 팀(50) + 협업(20) + 개인(30) = 100점 만점
    WHEN pm.role = 'member' THEN
      CASE
        WHEN ts.team_converted_100 IS NOT NULL
         AND pa.personal_total_items > 0
         AND pa.personal_scored_items = pa.personal_total_items
        THEN ROUND(ts.team_score + ts.collab_score + pa.personal_score, 2)
        ELSE NULL
      END
    ELSE NULL
  END AS final_score
FROM public.profiles p
LEFT JOIN primary_membership pm ON pm.user_id = p.id
LEFT JOIN all_memberships_agg ama ON ama.user_id = p.id
LEFT JOIN public.v_team_scores ts ON ts.team_id = pm.team_id
LEFT JOIN personal_agg pa ON pa.owner_id = p.id AND pa.team_id = pm.team_id
WHERE public.is_admin() OR public.is_ceo();

-- ----------------------------------------------------------------------------
-- 7. Row Level Security (RLS) 정책 — 기본 거부(Deny-by-default)
-- ----------------------------------------------------------------------------

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mbo_sheets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mbo_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mbo_evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- 7.1 profiles
DROP POLICY IF EXISTS "profiles_select_policy" ON public.profiles;
CREATE POLICY "profiles_select_policy" ON public.profiles
  FOR SELECT TO authenticated
  USING (public.can_view_profile(id));

DROP POLICY IF EXISTS "profiles_insert_admin" ON public.profiles;
CREATE POLICY "profiles_insert_admin" ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "profiles_update_self_or_admin" ON public.profiles;
CREATE POLICY "profiles_update_self_or_admin" ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid() OR public.is_admin())
  WITH CHECK (id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "profiles_delete_admin" ON public.profiles;
CREATE POLICY "profiles_delete_admin" ON public.profiles
  FOR DELETE TO authenticated
  USING (public.is_admin());

-- 7.2 teams
DROP POLICY IF EXISTS "teams_select_authenticated" ON public.teams;
CREATE POLICY "teams_select_authenticated" ON public.teams
  FOR SELECT TO authenticated
  USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "teams_write_admin" ON public.teams;
CREATE POLICY "teams_write_admin" ON public.teams
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 7.3 team_memberships
DROP POLICY IF EXISTS "team_memberships_select_policy" ON public.team_memberships;
CREATE POLICY "team_memberships_select_policy" ON public.team_memberships
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_admin()
    OR public.is_ceo()
    OR public.is_team_leader(team_id)
  );

DROP POLICY IF EXISTS "team_memberships_insert_admin" ON public.team_memberships;
CREATE POLICY "team_memberships_insert_admin" ON public.team_memberships
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "team_memberships_update_admin" ON public.team_memberships;
CREATE POLICY "team_memberships_update_admin" ON public.team_memberships
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "team_memberships_delete_admin" ON public.team_memberships;
CREATE POLICY "team_memberships_delete_admin" ON public.team_memberships
  FOR DELETE TO authenticated
  USING (public.is_admin());

-- 7.4 mbo_sheets
DROP POLICY IF EXISTS "mbo_sheets_select_policy" ON public.mbo_sheets;
CREATE POLICY "mbo_sheets_select_policy" ON public.mbo_sheets
  FOR SELECT TO authenticated
  USING (public.can_view_sheet(id));

DROP POLICY IF EXISTS "mbo_sheets_insert_admin" ON public.mbo_sheets;
CREATE POLICY "mbo_sheets_insert_admin" ON public.mbo_sheets
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());

-- ★ 수정 잠금 강제: 일반 작성자는 status = 'draft' 상태에서만 수정 가능 (submitted 이후 DB 차단)
DROP POLICY IF EXISTS "mbo_sheets_update_policy" ON public.mbo_sheets;
CREATE POLICY "mbo_sheets_update_policy" ON public.mbo_sheets
  FOR UPDATE TO authenticated
  USING ((owner_id = auth.uid() AND status = 'draft') OR public.is_admin())
  WITH CHECK ((owner_id = auth.uid() AND status IN ('draft', 'submitted')) OR public.is_admin());

DROP POLICY IF EXISTS "mbo_sheets_delete_admin" ON public.mbo_sheets;
CREATE POLICY "mbo_sheets_delete_admin" ON public.mbo_sheets
  FOR DELETE TO authenticated
  USING (public.is_admin());

-- 7.5 mbo_items
DROP POLICY IF EXISTS "mbo_items_select_policy" ON public.mbo_items;
CREATE POLICY "mbo_items_select_policy" ON public.mbo_items
  FOR SELECT TO authenticated
  USING (public.can_view_sheet(sheet_id));

DROP POLICY IF EXISTS "mbo_items_insert_policy" ON public.mbo_items;
CREATE POLICY "mbo_items_insert_policy" ON public.mbo_items
  FOR INSERT TO authenticated
  WITH CHECK (public.is_sheet_draft_owner(sheet_id) OR public.is_admin());

DROP POLICY IF EXISTS "mbo_items_update_policy" ON public.mbo_items;
CREATE POLICY "mbo_items_update_policy" ON public.mbo_items
  FOR UPDATE TO authenticated
  USING (public.is_sheet_draft_owner(sheet_id) OR public.is_admin())
  WITH CHECK (public.is_sheet_draft_owner(sheet_id) OR public.is_admin());

DROP POLICY IF EXISTS "mbo_items_delete_policy" ON public.mbo_items;
CREATE POLICY "mbo_items_delete_policy" ON public.mbo_items
  FOR DELETE TO authenticated
  USING (public.is_sheet_draft_owner(sheet_id) OR public.is_admin());

-- 7.6 mbo_evaluations (★ 피평가자 본인 SELECT 원천 차단!)
DROP POLICY IF EXISTS "mbo_evaluations_select_policy" ON public.mbo_evaluations;
CREATE POLICY "mbo_evaluations_select_policy" ON public.mbo_evaluations
  FOR SELECT TO authenticated
  USING (
    evaluator_id = auth.uid()
    OR public.is_ceo()
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "mbo_evaluations_insert_policy" ON public.mbo_evaluations;
CREATE POLICY "mbo_evaluations_insert_policy" ON public.mbo_evaluations
  FOR INSERT TO authenticated
  WITH CHECK (
    (
      evaluator_id = auth.uid()
      AND EXISTS (
        SELECT 1 FROM public.mbo_sheets s
        WHERE s.id = mbo_evaluations.sheet_id
          AND s.evaluator_id = auth.uid()
      )
    )
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "mbo_evaluations_update_policy" ON public.mbo_evaluations;
CREATE POLICY "mbo_evaluations_update_policy" ON public.mbo_evaluations
  FOR UPDATE TO authenticated
  USING (
    (
      evaluator_id = auth.uid()
      AND eval_status = 'draft'
      AND EXISTS (
        SELECT 1 FROM public.mbo_sheets s
        WHERE s.id = mbo_evaluations.sheet_id
          AND s.evaluator_id = auth.uid()
      )
    )
    OR public.is_admin()
  )
  WITH CHECK (
    (
      evaluator_id = auth.uid()
      AND eval_status IN ('draft', 'submitted')
      AND EXISTS (
        SELECT 1 FROM public.mbo_sheets s
        WHERE s.id = mbo_evaluations.sheet_id
          AND s.evaluator_id = auth.uid()
      )
    )
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "mbo_evaluations_delete_policy" ON public.mbo_evaluations;
CREATE POLICY "mbo_evaluations_delete_policy" ON public.mbo_evaluations
  FOR DELETE TO authenticated
  USING (
    (evaluator_id = auth.uid() AND eval_status = 'draft')
    OR public.is_admin()
  );

-- 7.7 audit_logs (관리자 SELECT만 허용, 일반 클라이언트 쓰기 전면 차단)
DROP POLICY IF EXISTS "audit_logs_select_admin" ON public.audit_logs;
CREATE POLICY "audit_logs_select_admin" ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- ----------------------------------------------------------------------------
-- 8. 권한 부여 (anon 차단, authenticated 최소 권한)
-- ----------------------------------------------------------------------------
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON public.v_team_scores FROM anon;
REVOKE ALL ON public.v_final_scores FROM anon;

GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.teams TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.team_memberships TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mbo_sheets TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mbo_items TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mbo_evaluations TO authenticated;
GRANT SELECT ON public.audit_logs TO authenticated;
GRANT SELECT ON public.v_team_scores TO authenticated;
GRANT SELECT ON public.v_final_scores TO authenticated;

GRANT EXECUTE ON FUNCTION public.get_max_achievement_rate() TO authenticated;
GRANT EXECUTE ON FUNCTION public.reject_mbo_sheet(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_unlock_sheet(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_log_eval_view(uuid, text) TO authenticated;

-- Edge Function 및 초기 시드 스크립트(service_role) 권한 보장
GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT ALL ON ALL FUNCTIONS IN SCHEMA public TO service_role;
