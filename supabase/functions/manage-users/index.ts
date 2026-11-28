// 2026년 에이치엘비셀 온라인 MBO 인사평가 시스템
// supabase/functions/manage-users/index.ts
//
// 관리자(profiles.is_admin = true) JWT 검증 후:
//   - create_user    : 신규 계정 생성 (기본 비밀번호 000000, must_change_password = true)
//   - delete_user    : 계정 삭제 (평가자 지정 여부 확인 후 삭제)
//   - reset_password : 비밀번호 초기화 (기본 000000, must_change_password = true)
//
// 보안 원칙:
//   - SUPABASE_SERVICE_ROLE_KEY 는 Supabase Edge Function Secrets 에서만 읽습니다.
//   - 요청 헤더의 Bearer JWT 를 auth.getUser() 로 검증하고, profiles.is_admin = true 를 재확인합니다.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'POST 메서드만 지원합니다.' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: '서버 환경변수(SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY)가 설정되지 않았습니다.' }, 500);
  }

  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return jsonResponse({ error: '인증 토큰(Authorization Bearer)이 필요합니다.' }, 401);
  }
  const jwt = authHeader.slice(7).trim();

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // 1. JWT 검증
  const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(jwt);
  if (userErr || !userData?.user) {
    return jsonResponse({ error: '유효하지 않거나 만료된 인증 토큰입니다.' }, 401);
  }

  const callerId = userData.user.id;

  // 2. 관리자 권한(is_admin = true) 검증
  const { data: callerProfile, error: callerErr } = await supabaseAdmin
    .from('profiles')
    .select('id, email, name, is_admin')
    .eq('id', callerId)
    .single();

  if (callerErr || !callerProfile || !callerProfile.is_admin) {
    return jsonResponse({ error: '관리자(is_admin) 권한이 필요합니다.' }, 403);
  }

  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
  } catch {
    return jsonResponse({ error: '올바른 JSON 본문이 아닙니다.' }, 400);
  }

  const action = String(payload.action || '');

  // 감사 로그 기록 헬퍼 (app.skip_audit 트리거와 별도로 관리자 행위 주체 명시 기록)
  async function writeAudit(
    auditAction: string,
    tableName: string,
    recordId: string | null,
    targetUserId: string | null,
    oldData: Record<string, unknown> | null,
    newData: Record<string, unknown> | null,
    details: Record<string, unknown> | null = null,
  ) {
    await supabaseAdmin.from('audit_logs').insert({
      actor_id: callerProfile.id,
      actor_email: callerProfile.email,
      actor_name: callerProfile.name,
      action: auditAction,
      table_name: tableName,
      record_id: recordId,
      target_user_id: targetUserId,
      old_data: oldData,
      new_data: newData,
      details,
    });
  }

  // ==========================================================================
  // ACTION 1: 신규 계정 생성 (create_user)
  // ==========================================================================
  if (action === 'create_user') {
    const email = String(payload.email || '').trim().toLowerCase();
    const name = String(payload.name || '').trim();
    const password = String(payload.password || '000000');
    const isCeo = Boolean(payload.is_ceo);
    const isAdmin = Boolean(payload.is_admin);
    const mustChangePassword = payload.must_change_password !== undefined
      ? Boolean(payload.must_change_password)
      : true;
    const memberships = Array.isArray(payload.memberships)
      ? (payload.memberships as Array<{ team_id: string; role: string; is_primary?: boolean }>)
      : [];

    if (!email || !email.includes('@')) {
      return jsonResponse({ error: '올바른 이메일 주소를 입력해 주세요.' }, 400);
    }
    if (!name) {
      return jsonResponse({ error: '성명을 입력해 주세요.' }, 400);
    }
    if (password.length < 6) {
      return jsonResponse({ error: '초기 비밀번호는 최소 6자 이상이어야 합니다.' }, 400);
    }

    const primaryCount = memberships.filter((m) => Boolean(m.is_primary)).length;
    if (primaryCount > 1) {
      return jsonResponse({ error: '주 소속(is_primary) 팀은 1개만 지정할 수 있습니다.' }, 400);
    }

    // 이메일 중복 체크
    const { data: existingProfile } = await supabaseAdmin
      .from('profiles')
      .select('id')
      .ilike('email', email)
      .maybeSingle();

    if (existingProfile) {
      return jsonResponse({ error: `이미 등록된 이메일입니다: ${email}` }, 409);
    }

    // Auth 계정 생성
    const { data: createdAuth, error: createAuthErr } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { name },
    });

    if (createAuthErr || !createdAuth?.user) {
      return jsonResponse({ error: `Auth 계정 생성 실패: ${createAuthErr?.message || '알 수 없는 오류'}` }, 400);
    }

    const newUserId = createdAuth.user.id;

    // profiles 생성 (트리거 중복 감사 대신 명시 기록 위해 skip_audit 미사용 또는 profiles insert)
    const { data: newProfile, error: profErr } = await supabaseAdmin
      .from('profiles')
      .insert({
        id: newUserId,
        email,
        name,
        is_ceo: isCeo,
        is_admin: isAdmin,
        must_change_password: mustChangePassword,
      })
      .select()
      .single();

    if (profErr) {
      // 롤백: 생성된 auth 유저 삭제
      await supabaseAdmin.auth.admin.deleteUser(newUserId);
      return jsonResponse({ error: `프로필 생성 실패: ${profErr.message}` }, 400);
    }

    // 팀 소속 등록 + 팀원인 경우 개인 MBO 시트 자동 생성
    if (memberships.length > 0) {
      const rows = memberships.map((m) => ({
        user_id: newUserId,
        team_id: m.team_id,
        role: m.role === 'leader' ? 'leader' : 'member',
        is_primary: Boolean(m.is_primary),
      }));

      const { error: memErr } = await supabaseAdmin.from('team_memberships').insert(rows);
      if (memErr) {
        await supabaseAdmin.auth.admin.deleteUser(newUserId);
        return jsonResponse({ error: `팀 소속 등록 실패: ${memErr.message}` }, 400);
      }

      // 주 소속(또는 첫 소속)이 member인 경우 2026년 개인 MBO 시트 자동 생성
      for (const m of rows) {
        if (m.role === 'member') {
          const { data: leaderRow } = await supabaseAdmin
            .from('team_memberships')
            .select('user_id')
            .eq('team_id', m.team_id)
            .eq('role', 'leader')
            .limit(1)
            .maybeSingle();

          const evaluatorId = leaderRow?.user_id || callerProfile.id;
          await supabaseAdmin.from('mbo_sheets').upsert(
            {
              eval_year: 2026,
              team_id: m.team_id,
              scope: 'personal',
              owner_id: newUserId,
              evaluator_id: evaluatorId,
              status: 'draft',
            },
            { onConflict: 'eval_year,team_id,owner_id', ignoreDuplicates: true },
          );
        }
      }
    }

    await writeAudit(
      'ADMIN_CREATE_USER',
      'profiles',
      newUserId,
      newUserId,
      null,
      newProfile as Record<string, unknown>,
      { memberships, must_change_password: mustChangePassword },
    );

    return jsonResponse({ ok: true, user: newProfile });
  }

  // ==========================================================================
  // ACTION 2: 비밀번호 초기화 (reset_password)
  // ==========================================================================
  if (action === 'reset_password') {
    const userId = String(payload.user_id || '').trim();
    const newPassword = String(payload.new_password || '000000');
    const mustChangePassword = payload.must_change_password !== undefined
      ? Boolean(payload.must_change_password)
      : true;

    if (!userId) {
      return jsonResponse({ error: '대상 user_id가 필요합니다.' }, 400);
    }
    if (newPassword.length < 6) {
      return jsonResponse({ error: '비밀번호는 최소 6자 이상이어야 합니다.' }, 400);
    }

    const { data: targetProfile, error: targetErr } = await supabaseAdmin
      .from('profiles')
      .select('id, email, name, must_change_password')
      .eq('id', userId)
      .single();

    if (targetErr || !targetProfile) {
      return jsonResponse({ error: '대상 사용자를 찾을 수 없습니다.' }, 404);
    }

    const { error: resetErr } = await supabaseAdmin.auth.admin.updateUserById(userId, {
      password: newPassword,
    });

    if (resetErr) {
      return jsonResponse({ error: `비밀번호 초기화 실패: ${resetErr.message}` }, 400);
    }

    const { error: updProfErr } = await supabaseAdmin
      .from('profiles')
      .update({ must_change_password: mustChangePassword })
      .eq('id', userId);

    if (updProfErr) {
      return jsonResponse({ error: `must_change_password 갱신 실패: ${updProfErr.message}` }, 400);
    }

    await writeAudit(
      'ADMIN_RESET_PASSWORD',
      'profiles',
      userId,
      userId,
      { must_change_password: targetProfile.must_change_password },
      { must_change_password: mustChangePassword },
      { target_email: targetProfile.email, target_name: targetProfile.name },
    );

    return jsonResponse({
      ok: true,
      message: `${targetProfile.name} 님의 비밀번호가 초기화되었습니다.`,
    });
  }

  // ==========================================================================
  // ACTION 3: 계정 삭제 (delete_user)
  // ==========================================================================
  if (action === 'delete_user') {
    const userId = String(payload.user_id || '').trim();
    if (!userId) {
      return jsonResponse({ error: '삭제할 user_id가 필요합니다.' }, 400);
    }
    if (userId === callerProfile.id) {
      return jsonResponse({ error: '현재 로그인한 관리자 본인 계정은 삭제할 수 없습니다.' }, 400);
    }

    const { data: targetProfile, error: targetErr } = await supabaseAdmin
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single();

    if (targetErr || !targetProfile) {
      return jsonResponse({ error: '삭제 대상 계정을 찾을 수 없습니다.' }, 404);
    }

    // 평가자로 지정된 시트가 남아 있으면 먼저 평가자 변경 안내
    const { count: evalSheetCount, error: evalCheckErr } = await supabaseAdmin
      .from('mbo_sheets')
      .select('id', { count: 'exact', head: true })
      .eq('evaluator_id', userId);

    if (evalCheckErr) {
      return jsonResponse({ error: `연관 시트 확인 실패: ${evalCheckErr.message}` }, 400);
    }
    if ((evalSheetCount || 0) > 0) {
      return jsonResponse(
        {
          error: `${targetProfile.name} 님이 평가자로 지정된 MBO 시트가 ${evalSheetCount}건 있습니다. 먼저 평가자 매칭을 변경한 후 삭제해 주세요.`,
        },
        409,
      );
    }

    // mbo_evaluations.evaluator_id 로 참조된 채점 이력이 있는 경우 방어
    const { count: evalRecordCount } = await supabaseAdmin
      .from('mbo_evaluations')
      .select('id', { count: 'exact', head: true })
      .eq('evaluator_id', userId);

    if ((evalRecordCount || 0) > 0) {
      return jsonResponse(
        {
          error: `${targetProfile.name} 님이 작성한 채점 기록(${evalRecordCount}건)이 존재하여 삭제할 수 없습니다.`,
        },
        409,
      );
    }

    const { error: delErr } = await supabaseAdmin.auth.admin.deleteUser(userId);
    if (delErr) {
      return jsonResponse({ error: `계정 삭제 실패: ${delErr.message}` }, 400);
    }

    await writeAudit(
      'ADMIN_DELETE_USER',
      'profiles',
      userId,
      userId,
      targetProfile as Record<string, unknown>,
      null,
      { deleted_email: targetProfile.email, deleted_name: targetProfile.name },
    );

    return jsonResponse({
      ok: true,
      message: `${targetProfile.name} (${targetProfile.email}) 계정이 삭제되었습니다.`,
    });
  }

  return jsonResponse({ error: `지원하지 않는 action입니다: ${action}` }, 400);
});
