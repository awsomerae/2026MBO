// ============================================================================
// 2026년 에이치엘비셀 온라인 MBO 인사평가 시스템
// js/auth.js
//
// - 로그인 및 세션 검사
// - must_change_password = true 인 경우 대시보드/관리자 페이지 진입 강제 차단
// - 비밀번호 변경 모달 (최초 강제 변경 및 상시 변경)
// ============================================================================

(function () {
  'use strict';

  const { sb, showToast, escapeHtml } = window.MBO;

  async function getCurrentUserContext() {
    const { data: sessionRes, error: sessErr } = await sb.auth.getSession();
    if (sessErr || !sessionRes?.session) {
      return null;
    }

    const user = sessionRes.session.user;
    const { data: profile, error: profErr } = await sb
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .single();

    if (profErr || !profile) {
      return null;
    }

    const { data: memberships, error: memErr } = await sb
      .from('team_memberships')
      .select('id, team_id, role, is_primary, teams(id, code, name, sort_order)')
      .eq('user_id', user.id);

    if (memErr) {
      console.error('소속 정보 조회 실패:', memErr);
    }

    const sortedMemberships = (memberships || []).slice().sort((a, b) => {
      if (a.is_primary !== b.is_primary) return a.is_primary ? -1 : 1;
      return (a.teams?.sort_order ?? 99) - (b.teams?.sort_order ?? 99);
    });

    return {
      session: sessionRes.session,
      user,
      profile,
      memberships: sortedMemberships,
    };
  }

  async function requireAuth({ adminOnly = false } = {}) {
    const ctx = await getCurrentUserContext();
    if (!ctx) {
      window.location.replace('index.html');
      return null;
    }

    // 최초 비밀번호 미변경 사용자는 대시보드/관리자 페이지 진입 원천 차단
    if (ctx.profile.must_change_password) {
      window.location.replace('index.html?force_pw=1');
      return null;
    }

    if (adminOnly && !ctx.profile.is_admin) {
      alert('관리자 권한이 없습니다.');
      window.location.replace('dashboard.html');
      return null;
    }

    return ctx;
  }

  async function signOut() {
    await sb.auth.signOut();
    window.location.replace('index.html');
  }

  function formatMembershipSummary(profile, memberships) {
    if (profile.is_ceo) return '대표이사';
    if (!memberships || memberships.length === 0) return '소속 미배정';
    return memberships
      .map((m) => {
        const teamName = m.teams?.name || '';
        const roleLabel = m.role === 'leader' ? '팀장' : '팀원';
        const tag = memberships.length > 1 ? (m.is_primary ? '·주' : '·겸직') : '';
        return `${teamName} ${roleLabel}${tag}`;
      })
      .join(' / ');
  }

  function openChangePasswordModal({ forced = false, profile = null, onSuccess = null } = {}) {
    const existing = document.getElementById('pw-change-backdrop');
    if (existing) existing.remove();

    const backdrop = document.createElement('div');
    backdrop.id = 'pw-change-backdrop';
    backdrop.className = 'modal-backdrop';
    backdrop.style.zIndex = '220';

    backdrop.innerHTML = `
      <div class="modal-dialog" style="max-width:440px;">
        <div class="modal-header">
          <div>
            <h3 class="modal-title">${forced ? '최초 로그인 비밀번호 변경 필수' : '비밀번호 변경'}</h3>
            <div class="modal-subtitle">
              ${forced
                ? `${escapeHtml(profile?.name || '')} 님, 초기 비밀번호(000000)를 변경해야 시스템에 입장할 수 있습니다.`
                : '새 비밀번호를 입력해 주세요.'}
            </div>
          </div>
          ${forced ? '' : '<button type="button" class="modal-close" id="pw-close-x">&times;</button>'}
        </div>
        <form id="pw-change-form">
          <div class="modal-body">
            ${forced ? '<div class="alert alert-warning">보안을 위해 6자 이상의 새 비밀번호로 변경해 주세요. (000000 사용 불가)</div>' : ''}
            <div id="pw-error-box" class="alert alert-danger hidden"></div>
            <div class="form-group">
              <label class="form-label" for="pw-new">새 비밀번호 (6자 이상)</label>
              <input id="pw-new" type="password" class="form-control" required minlength="6" autocomplete="new-password" placeholder="새 비밀번호 입력">
            </div>
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" for="pw-confirm">새 비밀번호 확인</label>
              <input id="pw-confirm" type="password" class="form-control" required minlength="6" autocomplete="new-password" placeholder="새 비밀번호 재입력">
            </div>
          </div>
          <div class="modal-footer" style="justify-content:flex-end;">
            ${forced
              ? '<button type="button" class="btn btn-outline" id="pw-logout-btn">로그아웃</button>'
              : '<button type="button" class="btn btn-outline" id="pw-cancel-btn">취소</button>'}
            <button type="submit" class="btn btn-primary" id="pw-submit-btn">비밀번호 변경 저장</button>
          </div>
        </form>
      </div>
    `;

    document.body.appendChild(backdrop);

    const errBox = backdrop.querySelector('#pw-error-box');
    const submitBtn = backdrop.querySelector('#pw-submit-btn');

    if (!forced) {
      backdrop.querySelector('#pw-close-x')?.addEventListener('click', () => backdrop.remove());
      backdrop.querySelector('#pw-cancel-btn')?.addEventListener('click', () => backdrop.remove());
    } else {
      backdrop.querySelector('#pw-logout-btn')?.addEventListener('click', signOut);
    }

    backdrop.querySelector('#pw-change-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      errBox.classList.add('hidden');
      const pw1 = backdrop.querySelector('#pw-new').value;
      const pw2 = backdrop.querySelector('#pw-confirm').value;

      if (pw1.length < 6) {
        errBox.textContent = '비밀번호는 최소 6자 이상이어야 합니다.';
        errBox.classList.remove('hidden');
        return;
      }
      if (forced && pw1 === '000000') {
        errBox.textContent = '초기 비밀번호(000000)와 다른 비밀번호를 입력해 주세요.';
        errBox.classList.remove('hidden');
        return;
      }
      if (pw1 !== pw2) {
        errBox.textContent = '새 비밀번호와 확인 비밀번호가 일치하지 않습니다.';
        errBox.classList.remove('hidden');
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = '변경 중...';

      try {
        const { data: userRes, error: authErr } = await sb.auth.updateUser({ password: pw1 });
        if (authErr) throw authErr;

        const uid = userRes?.user?.id || profile?.id;
        if (uid) {
          const { error: profErr } = await sb
            .from('profiles')
            .update({ must_change_password: false })
            .eq('id', uid);
          if (profErr) throw profErr;
        }

        showToast('비밀번호가 성공적으로 변경되었습니다.', 'success');
        backdrop.remove();
        if (typeof onSuccess === 'function') onSuccess();
      } catch (err) {
        errBox.textContent = err?.message || '비밀번호 변경 중 오류가 발생했습니다.';
        errBox.classList.remove('hidden');
        submitBtn.disabled = false;
        submitBtn.textContent = '비밀번호 변경 저장';
      }
    });
  }

  // index.html 로그인 페이지 초기화
  async function initLoginPage() {
    const form = document.getElementById('login-form');
    if (!form) return;

    const existingCtx = await getCurrentUserContext();
    if (existingCtx) {
      if (existingCtx.profile.must_change_password) {
        openChangePasswordModal({
          forced: true,
          profile: existingCtx.profile,
          onSuccess: () => window.location.replace('dashboard.html'),
        });
      } else {
        window.location.replace('dashboard.html');
      }
      return;
    }

    const errBox = document.getElementById('login-error');
    const loginBtn = document.getElementById('login-btn');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errBox.classList.add('hidden');
      const email = document.getElementById('login-email').value.trim().toLowerCase();
      const password = document.getElementById('login-password').value;

      loginBtn.disabled = true;
      loginBtn.textContent = '로그인 중...';

      try {
        const { data, error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;

        const { data: profile, error: profErr } = await sb
          .from('profiles')
          .select('*')
          .eq('id', data.user.id)
          .single();

        if (profErr || !profile) {
          throw new Error('프로필 정보를 찾을 수 없습니다. 관리자에게 문의하세요.');
        }

        if (profile.must_change_password) {
          loginBtn.disabled = false;
          loginBtn.textContent = '로그인';
          openChangePasswordModal({
            forced: true,
            profile,
            onSuccess: () => window.location.replace('dashboard.html'),
          });
        } else {
          window.location.replace('dashboard.html');
        }
      } catch (err) {
        let msg = err?.message || '로그인에 실패했습니다.';
        if (msg.includes('Invalid login credentials')) {
          msg = '이메일 또는 비밀번호가 올바르지 않습니다.';
        }
        errBox.textContent = msg;
        errBox.classList.remove('hidden');
        loginBtn.disabled = false;
        loginBtn.textContent = '로그인';
      }
    });
  }

  window.MBOAuth = {
    getCurrentUserContext,
    requireAuth,
    signOut,
    formatMembershipSummary,
    openChangePasswordModal,
    initLoginPage,
  };
})();
