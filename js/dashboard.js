// ============================================================================
// 2026년 에이치엘비셀 온라인 MBO 인사평가 시스템
// js/dashboard.js
// ============================================================================

(function () {
  'use strict';

  const {
    sb,
    EVAL_YEAR,
    EVAL_SCORE_CRITERIA,
    escapeHtml,
    round2,
    round4,
    calcReflectedScore,
    getGradeCriterion,
    renderEvalCriteriaCardHtml,
    formatScore,
    formatDateTime,
    sheetStatusBadge,
    evalStatusBadge,
    showToast,
    showConfirm,
    fetchMaxAchievementRate,
  } = window.MBO;

  const {
    requireAuth,
    signOut,
    formatMembershipSummary,
    openChangePasswordModal,
  } = window.MBOAuth;

  const state = {
    ctx: null,
    maxAchievementRate: 1.0,
    teamsById: new Map(),
    profilesById: new Map(),
    mySheets: [],
    memberReadonlyTeamSheets: [],
    evalTargetSheets: [],
    evalFilterTeamId: 'all',
    activeModal: null,
  };

  async function initDashboard() {
    const ctx = await requireAuth({ adminOnly: false });
    if (!ctx) return;

    state.ctx = ctx;
    state.maxAchievementRate = await fetchMaxAchievementRate();

    // 상단 바 렌더링
    document.getElementById('nav-user-name').textContent = ctx.profile.name;
    document.getElementById('nav-user-role').textContent = formatMembershipSummary(ctx.profile, ctx.memberships);

    if (ctx.profile.is_admin) {
      document.getElementById('btn-admin-link').classList.remove('hidden');
    }

    document.getElementById('btn-logout').addEventListener('click', signOut);
    document.getElementById('btn-change-pw').addEventListener('click', () => {
      openChangePasswordModal({ forced: false, profile: ctx.profile });
    });

    // 모달 이벤트
    document.getElementById('sheet-modal-close').addEventListener('click', closeSheetModal);
    document.getElementById('reject-close-btn').addEventListener('click', closeRejectModal);
    document.getElementById('reject-cancel-btn').addEventListener('click', closeRejectModal);
    document.getElementById('reject-form').addEventListener('submit', handleRejectSubmit);

    await loadDashboardData();
  }

  async function loadDashboardData() {
    const { profile, memberships } = state.ctx;

    const [teamsRes, profilesRes, sheetsRes] = await Promise.all([
      sb.from('teams').select('*').order('sort_order'),
      sb.from('profiles').select('id, email, name, is_ceo, is_admin'),
      sb.from('mbo_sheets').select('*').eq('eval_year', EVAL_YEAR),
    ]);

    if (teamsRes.error) {
      showToast('팀 목록 조회 실패: ' + teamsRes.error.message, 'error');
      return;
    }
    if (sheetsRes.error) {
      showToast('MBO 시트 조회 실패: ' + sheetsRes.error.message, 'error');
      return;
    }

    state.teamsById = new Map((teamsRes.data || []).map((t) => [t.id, t]));
    state.profilesById = new Map((profilesRes.data || []).map((p) => [p.id, p]));

    const allVisibleSheets = sheetsRes.data || [];

    // 1. 내 MBO 작성 시트 (owner_id === me)
    state.mySheets = allVisibleSheets
      .filter((s) => s.owner_id === profile.id)
      .sort((a, b) => {
        const memA = memberships.find((m) => m.team_id === a.team_id);
        const memB = memberships.find((m) => m.team_id === b.team_id);
        if ((memA?.is_primary ? 0 : 1) !== (memB?.is_primary ? 0 : 1)) {
          return memA?.is_primary ? -1 : 1;
        }
        return (state.teamsById.get(a.team_id)?.sort_order ?? 99) - (state.teamsById.get(b.team_id)?.sort_order ?? 99);
      });

    // 2. 팀원인 경우 소속 팀의 팀 시트 읽기 전용 보기 (점수 비표시)
    const memberTeamIds = new Set(
      memberships.filter((m) => m.role === 'member').map((m) => m.team_id),
    );
    state.memberReadonlyTeamSheets = allVisibleSheets.filter(
      (s) => s.scope === 'team' && memberTeamIds.has(s.team_id) && s.owner_id !== profile.id,
    );

    // 3. 내가 평가자로 지정된 시트 (evaluator_id === me)
    const evalTargets = allVisibleSheets
      .filter((s) => s.evaluator_id === profile.id)
      .sort((a, b) => {
        const ta = state.teamsById.get(a.team_id)?.sort_order ?? 99;
        const tb = state.teamsById.get(b.team_id)?.sort_order ?? 99;
        if (ta !== tb) return ta - tb;
        const na = state.profilesById.get(a.owner_id)?.name || '';
        const nb = state.profilesById.get(b.owner_id)?.name || '';
        return na.localeCompare(nb, 'ko');
      });

    // 평가 대상 시트의 항목 수 및 평가 상태 조회 (evaluator_id = me 이므로 RLS 허용됨)
    const evalSummaryBySheet = new Map();
    if (evalTargets.length > 0) {
      const targetIds = evalTargets.map((s) => s.id);
      const [itemsRes, evalsRes] = await Promise.all([
        sb.from('mbo_items').select('id, sheet_id').in('sheet_id', targetIds),
        sb.from('mbo_evaluations').select('id, sheet_id, eval_status, eval_grade').in('sheet_id', targetIds),
      ]);

      const itemsBySheet = new Map();
      for (const it of itemsRes.data || []) {
        itemsBySheet.set(it.sheet_id, (itemsBySheet.get(it.sheet_id) || 0) + 1);
      }

      const evalsBySheet = new Map();
      for (const ev of evalsRes.data || []) {
        if (!evalsBySheet.has(ev.sheet_id)) evalsBySheet.set(ev.sheet_id, []);
        evalsBySheet.get(ev.sheet_id).push(ev);
      }

      for (const s of evalTargets) {
        const totalItems = itemsBySheet.get(s.id) || 0;
        const evalRows = evalsBySheet.get(s.id) || [];
        const submittedCount = evalRows.filter((e) => e.eval_status === 'submitted').length;
        const scoredCount = evalRows.filter((e) => e.eval_grade !== null && e.eval_grade !== undefined).length;
        let evalStatus = 'not_started';
        if (evalRows.length > 0) {
          evalStatus = totalItems > 0 && submittedCount === totalItems ? 'submitted' : 'draft';
        }
        evalSummaryBySheet.set(s.id, { totalItems, scoredCount, evalStatus });
      }
    }

    state.evalTargetSheets = evalTargets.map((s) => ({
      ...s,
      evalSummary: evalSummaryBySheet.get(s.id) || { totalItems: 0, scoredCount: 0, evalStatus: 'not_started' },
    }));

    renderMyMboSection();
    renderEvaluationSection();
  }

  function renderMyMboSection() {
    const container = document.getElementById('my-mbo-cards');
    const descEl = document.getElementById('my-mbo-desc');
    const { profile, memberships } = state.ctx;

    if (profile.is_ceo && state.mySheets.length === 0) {
      descEl.textContent = '대표이사는 전사 6개 팀 시트 평가자입니다. 아래 평가 대상자 목록에서 팀별 평가를 진행해 주세요.';
      container.innerHTML = `
        <div class="card" style="grid-column: 1 / -1;">
          <div class="card-header">
            <div>
              <h3 class="card-title">대표이사 평가 전용 계정</h3>
              <div class="card-meta">전사 6개 평가 대상 팀의 팀목표(50%) 및 협업목표(20%)를 평가합니다.</div>
            </div>
            <span class="badge badge-ceo">대표이사</span>
          </div>
        </div>
      `;
      return;
    }

    const cards = [];

    for (const sheet of state.mySheets) {
      const team = state.teamsById.get(sheet.team_id);
      const teamName = team?.name || '팀';
      const mem = memberships.find((m) => m.team_id === sheet.team_id);
      const evaluatorName = state.profilesById.get(sheet.evaluator_id)?.name || '지정 평가자';

      let title = '';
      let subtitle = '';
      let roleBadge = '';

      if (sheet.scope === 'team') {
        title = `${teamName} 팀 MBO 시트`;
        subtitle = '팀목표(50%) + 협업목표(20%) 작성 · 평가자: ' + evaluatorName;
        if (memberships.length > 1) {
          roleBadge = mem?.is_primary
            ? '<span class="badge badge-primary">주 소속</span>'
            : '<span class="badge badge-concurrent">겸직</span>';
        }
      } else {
        title = `${teamName} · 내 개인목표`;
        subtitle = '개인목표(30%) 작성 · 평가자: ' + evaluatorName;
      }

      const concurrentNote =
        sheet.scope === 'team' && mem && !mem.is_primary
          ? '<div class="alert alert-info" style="margin:0;padding:8px 10px;font-size:12px;">겸직 팀 시트입니다. 작성·제출은 가능하나, 본인 최종 인사평가는 주 소속 팀 성적만 반영됩니다.</div>'
          : '';

      const rejectBanner = sheet.rejection_reason
        ? `<div class="alert alert-danger" style="margin:0;padding:8px 10px;font-size:12px;"><strong>반려 사유:</strong> ${escapeHtml(sheet.rejection_reason)}</div>`
        : '';

      cards.push(`
        <div class="card card-clickable" data-open-sheet="${sheet.id}" data-mode="write">
          <div class="card-header">
            <div>
              <h3 class="card-title">${escapeHtml(title)}</h3>
              <div class="card-meta">${escapeHtml(subtitle)}</div>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
              ${roleBadge}
              ${sheetStatusBadge(sheet.status, Boolean(sheet.rejection_reason))}
            </div>
          </div>
          ${concurrentNote}
          ${rejectBanner}
          <div class="card-footer">
            <span class="card-meta">${sheet.submitted_at ? '제출: ' + formatDateTime(sheet.submitted_at) : '미제출 (작성·수정 가능)'}</span>
            <button type="button" class="btn btn-primary btn-sm">${sheet.status === 'submitted' ? '제출 내용 보기' : '작성 및 수정'}</button>
          </div>
        </div>
      `);
    }

    // 일반 팀원: 소속 팀의 팀/협업목표 읽기 전용 카드 (평가점수 비표시)
    for (const tSheet of state.memberReadonlyTeamSheets) {
      const team = state.teamsById.get(tSheet.team_id);
      const leaderName = state.profilesById.get(tSheet.owner_id)?.name || '팀장';
      cards.push(`
        <div class="card card-clickable" data-open-sheet="${tSheet.id}" data-mode="readonly">
          <div class="card-header">
            <div>
              <h3 class="card-title">${escapeHtml(team?.name || '')} 팀/협업목표</h3>
              <div class="card-meta">팀목표(50%) + 협업목표(20%) 읽기 전용 · 작성자: ${escapeHtml(leaderName)} 팀장</div>
            </div>
            <div style="display:flex;gap:6px;">
              <span class="badge badge-draft">읽기 전용</span>
              ${sheetStatusBadge(tSheet.status)}
            </div>
          </div>
          <div class="alert alert-info" style="margin:0;padding:8px 10px;font-size:12px;">
            팀·협업 목표 및 반기 실적만 열람할 수 있습니다. (평가 점수는 비공개입니다.)
          </div>
          <div class="card-footer">
            <span class="card-meta">소속 팀 공통 목표</span>
            <button type="button" class="btn btn-outline btn-sm">목표 열람하기</button>
          </div>
        </div>
      `);
    }

    if (cards.length === 0) {
      container.innerHTML = '<div class="alert alert-warning">배정된 MBO 시트가 없습니다. 관리자에게 문의해 주세요.</div>';
    } else {
      container.innerHTML = cards.join('');
      container.querySelectorAll('[data-open-sheet]').forEach((el) => {
        el.addEventListener('click', () => {
          openSheetModal(el.getAttribute('data-open-sheet'), el.getAttribute('data-mode'));
        });
      });
    }
  }

  function renderEvaluationSection() {
    const sec = document.getElementById('sec-evaluations');
    const filterEl = document.getElementById('eval-team-filters');
    const cardsEl = document.getElementById('eval-target-cards');
    const titleEl = document.getElementById('eval-section-title');
    const descEl = document.getElementById('eval-section-desc');

    if (state.evalTargetSheets.length === 0) {
      sec.classList.add('hidden');
      return;
    }

    sec.classList.remove('hidden');
    if (state.ctx.profile.is_ceo) {
      titleEl.textContent = '팀 MBO 평가 대상 목록 (대표이사 평가)';
      descEl.textContent = '6개 팀 시트(팀목표 50% + 협업목표 20%)를 평가합니다. 팀당 1회 평가 시 팀장과 소속 팀원에게 자동 반영됩니다.';
    } else {
      titleEl.textContent = '팀원 개인목표 평가 대상 목록';
      descEl.textContent = '담당 팀 소속 팀원의 개인목표(30%)를 평가합니다. 제출된 시트에 수정이 필요하면 반려할 수 있습니다.';
    }

    // 겸직 팀장 등 담당 팀이 여러 개인 경우 팀 필터 탭/필 제공
    const distinctTeamIds = [...new Set(state.evalTargetSheets.map((s) => s.team_id))];
    if (distinctTeamIds.length > 1 && !state.ctx.profile.is_ceo) {
      const pills = [
        `<button type="button" class="pill-btn ${state.evalFilterTeamId === 'all' ? 'active' : ''}" data-team-filter="all">전체 (${state.evalTargetSheets.length})</button>`,
      ];
      for (const tid of distinctTeamIds) {
        const t = state.teamsById.get(tid);
        const cnt = state.evalTargetSheets.filter((s) => s.team_id === tid).length;
        pills.push(
          `<button type="button" class="pill-btn ${state.evalFilterTeamId === tid ? 'active' : ''}" data-team-filter="${tid}">${escapeHtml(t?.name || '')} (${cnt})</button>`,
        );
      }
      filterEl.innerHTML = pills.join('');
      filterEl.querySelectorAll('[data-team-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.evalFilterTeamId = btn.getAttribute('data-team-filter');
          renderEvaluationSection();
        });
      });
    } else {
      filterEl.innerHTML = '';
      state.evalFilterTeamId = 'all';
    }

    const filtered = state.evalFilterTeamId === 'all'
      ? state.evalTargetSheets
      : state.evalTargetSheets.filter((s) => s.team_id === state.evalFilterTeamId);

    cardsEl.innerHTML = filtered
      .map((s) => {
        const team = state.teamsById.get(s.team_id);
        const owner = state.profilesById.get(s.owner_id);
        const scopeLabel = s.scope === 'team' ? '팀 시트 (팀50%+협업20%)' : '개인 시트 (개인30%)';
        const heading = s.scope === 'team'
          ? `${team?.name || ''} · ${owner?.name || ''} 팀장`
          : `${owner?.name || ''} (${team?.name || ''})`;
        const { totalItems, scoredCount, evalStatus } = s.evalSummary;

        return `
          <div class="card card-clickable" data-eval-sheet="${s.id}">
            <div class="card-header">
              <div>
                <h3 class="card-title">${escapeHtml(heading)}</h3>
                <div class="card-meta">${escapeHtml(scopeLabel)} · ${escapeHtml(owner?.email || '')}</div>
              </div>
              <div style="display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end;">
                ${sheetStatusBadge(s.status, Boolean(s.rejection_reason))}
                ${evalStatusBadge(evalStatus)}
              </div>
            </div>
            <div class="card-meta">
              항목 수: <strong>${totalItems}개</strong> · 채점 입력: <strong>${scoredCount} / ${totalItems}</strong>
            </div>
            <div class="card-footer">
              <span class="card-meta">${s.status === 'submitted' ? '피평가자 제출 완료' : '피평가자 작성 중'}</span>
              <button type="button" class="btn btn-navy btn-sm">${evalStatus === 'submitted' ? '평가 내역 보기' : '평가하기'}</button>
            </div>
          </div>
        `;
      })
      .join('');

    cardsEl.querySelectorAll('[data-eval-sheet]').forEach((el) => {
      el.addEventListener('click', () => {
        openSheetModal(el.getAttribute('data-eval-sheet'), 'evaluate');
      });
    });
  }

  // ==========================================================================
  // 풀스크린(94vw x 92vh) MBO 시트 모달
  // mode: 'write' | 'readonly' | 'evaluate'
  // ==========================================================================
  async function openSheetModal(sheetId, mode) {
    const backdrop = document.getElementById('sheet-modal-backdrop');
    const bodyEl = document.getElementById('sheet-modal-body');
    const footerEl = document.getElementById('sheet-modal-footer');
    const titleEl = document.getElementById('sheet-modal-title');
    const subEl = document.getElementById('sheet-modal-subtitle');

    backdrop.classList.remove('hidden');
    bodyEl.innerHTML = '<p style="padding:20px;color:#64748b;">시트 데이터를 불러오는 중입니다...</p>';
    footerEl.innerHTML = '';

    const { data: sheet, error: sErr } = await sb
      .from('mbo_sheets')
      .select('*')
      .eq('id', sheetId)
      .single();

    if (sErr || !sheet) {
      bodyEl.innerHTML = `<div class="alert alert-danger">시트를 불러올 수 없습니다: ${escapeHtml(sErr?.message || '')}</div>`;
      return;
    }

    const { data: itemsData, error: iErr } = await sb
      .from('mbo_items')
      .select('*')
      .eq('sheet_id', sheetId)
      .order('category')
      .order('item_no');

    if (iErr) {
      bodyEl.innerHTML = `<div class="alert alert-danger">항목 조회 실패: ${escapeHtml(iErr.message)}</div>`;
      return;
    }

    // 평가 모드일 때만 mbo_evaluations 조회 (피평가자/readonly 모드에서는 절대 조회하지 않음!)
    let evalMap = new Map();
    let evalStatus = 'not_started';
    if (mode === 'evaluate') {
      const { data: evalData, error: eErr } = await sb
        .from('mbo_evaluations')
        .select('*')
        .eq('sheet_id', sheetId);

      if (eErr) {
        bodyEl.innerHTML = `<div class="alert alert-danger">평가 데이터 조회 실패: ${escapeHtml(eErr.message)}</div>`;
        return;
      }

      for (const ev of evalData || []) {
        evalMap.set(ev.item_id, ev);
      }

      if ((evalData || []).length > 0) {
        const allSub = (itemsData || []).length > 0 && (itemsData || []).every((it) => evalMap.get(it.id)?.eval_status === 'submitted');
        evalStatus = allSub ? 'submitted' : 'draft';
      }
    }

    const teamName = state.teamsById.get(sheet.team_id)?.name || '';
    const ownerName = state.profilesById.get(sheet.owner_id)?.name || '';
    const evaluatorName = state.profilesById.get(sheet.evaluator_id)?.name || '';

    titleEl.innerHTML = `
      <span>${escapeHtml(teamName)} · ${sheet.scope === 'team' ? '팀 MBO 시트' : `${escapeHtml(ownerName)} 개인목표`}</span>
      ${sheetStatusBadge(sheet.status, Boolean(sheet.rejection_reason))}
      ${mode === 'evaluate' ? evalStatusBadge(evalStatus) : ''}
    `;
    subEl.textContent = `작성자: ${ownerName} | 평가자: ${evaluatorName} | 평가연도: ${sheet.eval_year}년`;

    state.activeModal = {
      sheet,
      mode,
      evalStatus,
      items: (itemsData || []).map((it) => ({
        ...it,
        weight: Number(it.weight || 0),
        self_achievement_pct:
          it.self_achievement_rate !== null && it.self_achievement_rate !== undefined
            ? String(round2(Number(it.self_achievement_rate) * 100))
            : '',
        _eval: evalMap.get(it.id)
          ? {
              eval_grade: evalMap.get(it.id).eval_grade ?? null,
              comment: evalMap.get(it.id).evaluator_comment || '',
              eval_status: evalMap.get(it.id).eval_status,
            }
          : { eval_grade: null, comment: '', eval_status: 'draft' },
      })),
      deletedIds: [],
    };

    renderSheetModalBody();
    renderSheetModalFooter();
  }

  function closeSheetModal() {
    document.getElementById('sheet-modal-backdrop').classList.add('hidden');
    state.activeModal = null;
  }

  function getCategoriesForSheet(sheet) {
    if (sheet.scope === 'team') {
      return [
        { key: 'team', label: '팀목표', targetWeight: 0.50 },
        { key: 'collab', label: '협업목표', targetWeight: 0.20 },
      ];
    }
    return [{ key: 'personal', label: '개인목표', targetWeight: 0.30 }];
  }

  function renderSheetModalBody() {
    const bodyEl = document.getElementById('sheet-modal-body');
    const { sheet, mode, evalStatus, items } = state.activeModal;
    const isEditableWrite = mode === 'write' && sheet.status === 'draft';
    const isEditableEval = mode === 'evaluate' && evalStatus !== 'submitted';
    const maxPct = round2(state.maxAchievementRate * 100);

    const banners = [];
    if (mode === 'write' && sheet.status === 'submitted') {
      banners.push('<div class="alert alert-success">제출 완료된 시트입니다. 제출 후에는 수정할 수 없으며, 수정이 필요한 경우 평가자에게 반려를 요청하세요.</div>');
    }
    if (mode === 'write' && sheet.rejection_reason) {
      banners.push(`<div class="alert alert-danger"><strong>반려 사유 안내:</strong> ${escapeHtml(sheet.rejection_reason)}</div>`);
    }
    if (mode === 'readonly') {
      banners.push('<div class="alert alert-info">소속 팀의 팀목표(50%) 및 협업목표(20%) 읽기 전용 화면입니다. (평가 점수는 비공개)</div>');
    }
    if (mode === 'evaluate' && sheet.status === 'draft') {
      banners.push('<div class="alert alert-warning">피평가자가 아직 MBO를 최종 제출하지 않았습니다(작성중). 최종 제출 이후 평가 확정 및 반려가 가능합니다.</div>');
    }
    if (mode === 'evaluate' && evalStatus === 'submitted') {
      banners.push('<div class="alert alert-success">평가가 최종 제출되어 잠금 상태입니다. 수정이 필요하면 관리자에게 잠금 해제를 요청하세요.</div>');
    }

    const evalCriteriaBanner = mode === 'evaluate' ? renderEvalCriteriaCardHtml() : '';
    const evalSummaryStrip = mode === 'evaluate'
      ? `<div id="eval-live-summary" class="alert alert-info" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;"></div>`
      : '';

    const categories = getCategoriesForSheet(sheet);

    const sectionsHtml = categories
      .map((cat) => {
        const catItems = items.filter((it) => it.category === cat.key);
        const weightSum = round4(catItems.reduce((acc, it) => acc + (Number(it.weight) || 0), 0));
        const targetPct = round2(cat.targetWeight * 100);
        const currentPct = round2(weightSum * 100);
        const isWeightOk = catItems.length > 0 && Math.abs(weightSum - cat.targetWeight) < 0.0001;

        const rowsHtml = catItems.length === 0
          ? `<tr><td colspan="${mode === 'evaluate' ? 9 : (isEditableWrite ? 7 : 6)}" class="center" style="padding:20px;color:#64748b;">등록된 목표 항목이 없습니다.</td></tr>`
          : catItems
              .map((item, idx) => {
                const rowIdx = items.indexOf(item);
                const wPct = round2((Number(item.weight) || 0) * 100);
                const reflected = calcReflectedScore(item.weight, item._eval.eval_grade);
                const previewScore = reflected === null ? '-' : reflected.toFixed(2);
                const selectedCriterion = getGradeCriterion(item._eval.eval_grade);

                const gradeButtonsHtml = EVAL_SCORE_CRITERIA.map((c) => {
                  const isActive = Number(item._eval.eval_grade) === c.grade;
                  return `<button type="button" class="grade-btn ${isActive ? 'active' : ''}" data-grade-btn="${rowIdx}" data-grade-val="${c.grade}" title="${escapeHtml(c.label + ': ' + c.desc)}" ${isEditableEval ? '' : 'disabled'}>${c.grade}</button>`;
                }).join('');

                const evalCols = mode === 'evaluate'
                  ? `
                    <td class="eval-col-bg">
                      <div class="grade-selector" data-grade-group="${rowIdx}">${gradeButtonsHtml}</div>
                      <div class="grade-desc-hint" data-grade-hint="${rowIdx}">
                        ${selectedCriterion ? `${selectedCriterion.label}: ${escapeHtml(selectedCriterion.desc)}` : '1~5점 선택'}
                      </div>
                    </td>
                    <td class="eval-col-bg">
                      <div class="score-display" data-eval-score="${rowIdx}">${previewScore}</div>
                    </td>
                    <td class="eval-col-bg">
                      <textarea class="mbo-textarea" data-eval-comment="${rowIdx}"
                        placeholder="평가 의견/비고 입력"
                        ${isEditableEval ? '' : 'readonly'}>${escapeHtml(item._eval.comment)}</textarea>
                    </td>
                  `
                  : '';

                const actionCol = isEditableWrite
                  ? `<td class="center"><button type="button" class="btn btn-outline-danger btn-sm" data-del-item="${rowIdx}">삭제</button></td>`
                  : '';

                return `
                  <tr>
                    <td class="center" style="font-weight:700;color:#334155;">${idx + 1}</td>
                    <td>
                      <textarea class="mbo-textarea" data-field="goal" data-idx="${rowIdx}" ${isEditableWrite ? '' : 'readonly'}>${escapeHtml(item.goal)}</textarea>
                    </td>
                    <td>
                      <textarea class="mbo-textarea" data-field="plan" data-idx="${rowIdx}" ${isEditableWrite ? '' : 'readonly'}>${escapeHtml(item.plan)}</textarea>
                    </td>
                    <td>
                      <div class="result-stack">
                        <div>
                          <div class="result-tag">전반기 실적</div>
                          <textarea class="mbo-textarea" style="min-height:60px;" data-field="h1_result" data-idx="${rowIdx}" ${isEditableWrite ? '' : 'readonly'}>${escapeHtml(item.h1_result)}</textarea>
                        </div>
                        <div>
                          <div class="result-tag">하반기 실적</div>
                          <textarea class="mbo-textarea" style="min-height:60px;" data-field="h2_result" data-idx="${rowIdx}" ${isEditableWrite ? '' : 'readonly'}>${escapeHtml(item.h2_result)}</textarea>
                        </div>
                      </div>
                    </td>
                    <td>
                      <input type="number" class="mbo-input-num" data-field="weight_pct" data-idx="${rowIdx}"
                        min="0" max="100" step="0.01"
                        value="${wPct}" ${isEditableWrite ? '' : 'readonly'}>
                      <div style="font-size:11px;color:#64748b;text-align:right;margin-top:3px;">% (소수 ${(Number(item.weight) || 0).toFixed(2)})</div>
                    </td>
                    <td>
                      <input type="number" class="mbo-input-num" data-field="self_achievement_pct" data-idx="${rowIdx}"
                        min="0" max="${maxPct}" step="0.1"
                        value="${escapeHtml(item.self_achievement_pct)}"
                        placeholder="0~${maxPct}"
                        ${isEditableWrite ? '' : 'readonly'}>
                      <div style="font-size:11px;color:#64748b;text-align:right;margin-top:3px;">% (피평가자 입력)</div>
                    </td>
                    ${evalCols}
                    ${actionCol}
                  </tr>
                `;
              })
              .join('');

        return `
          <div class="mbo-section-block" data-cat-block="${cat.key}">
            <div class="mbo-section-bar">
              <h3>${escapeHtml(cat.label)} (기준 비중 ${targetPct}%)</h3>
              <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                <span class="weight-pill ${isWeightOk ? 'weight-ok' : 'weight-bad'}" data-weight-pill="${cat.key}">
                  가중치 합계: ${currentPct}% / ${targetPct}% ${isWeightOk ? '✓ 일치' : '⚠ 불일치'}
                </span>
                ${isEditableWrite ? `<button type="button" class="btn btn-primary btn-sm" data-add-cat="${cat.key}">+ 목표 추가</button>` : ''}
              </div>
            </div>
            <div style="overflow-x:auto;">
              <table class="mbo-table">
                <thead>
                  <tr>
                    <th style="width:48px;">No</th>
                    <th style="width:18%;">목표</th>
                    <th style="width:20%;">달성계획</th>
                    <th style="width:22%;">달성현황 (전반기 / 하반기)</th>
                    <th style="width:92px;">가중치(%)</th>
                    <th style="width:96px;">달성도(%)</th>
                    ${mode === 'evaluate'
                      ? '<th class="eval-col-bg" style="width:185px;">평가점수(1~5점)</th><th class="eval-col-bg" style="width:86px;">반영점수</th><th class="eval-col-bg" style="width:15%;">비고/의견</th>'
                      : ''}
                    ${isEditableWrite ? '<th style="width:68px;">삭제</th>' : ''}
                  </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
              </table>
            </div>
          </div>
        `;
      })
      .join('');

    bodyEl.innerHTML = banners.join('') + evalCriteriaBanner + evalSummaryStrip + sectionsHtml;
    bindSheetBodyEvents();
    if (mode === 'evaluate') updateEvalLiveSummary();
  }

  function bindSheetBodyEvents() {
    const bodyEl = document.getElementById('sheet-modal-body');
    const { items, sheet } = state.activeModal;

    bodyEl.querySelectorAll('[data-field]').forEach((el) => {
      el.addEventListener('input', () => {
        const idx = Number(el.getAttribute('data-idx'));
        const field = el.getAttribute('data-field');
        if (field === 'weight_pct') {
          const pct = parseFloat(el.value);
          items[idx].weight = Number.isNaN(pct) ? 0 : round4(pct / 100);
          updateWeightPills(sheet, items);
        } else {
          items[idx][field] = el.value;
        }
      });
    });

    bodyEl.querySelectorAll('[data-add-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cat = btn.getAttribute('data-add-cat');
        items.push({
          id: null,
          sheet_id: sheet.id,
          category: cat,
          item_no: items.filter((i) => i.category === cat).length + 1,
          goal: '',
          plan: '',
          h1_result: '',
          h2_result: '',
          weight: 0,
          self_achievement_pct: '',
          _eval: { eval_grade: null, comment: '', eval_status: 'draft' },
        });
        renderSheetModalBody();
      });
    });

    bodyEl.querySelectorAll('[data-del-item]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-del-item'));
        const removed = items.splice(idx, 1)[0];
        if (removed?.id) state.activeModal.deletedIds.push(removed.id);
        renderSheetModalBody();
      });
    });

    bodyEl.querySelectorAll('[data-grade-btn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-grade-btn'));
        const val = Number(btn.getAttribute('data-grade-val'));
        const nextGrade = Number(items[idx]._eval.eval_grade) === val ? null : val;
        items[idx]._eval.eval_grade = nextGrade;

        bodyEl.querySelectorAll(`[data-grade-btn="${idx}"]`).forEach((b) => {
          b.classList.toggle('active', Number(b.getAttribute('data-grade-val')) === nextGrade);
        });

        const hintEl = bodyEl.querySelector(`[data-grade-hint="${idx}"]`);
        const crit = getGradeCriterion(nextGrade);
        if (hintEl) {
          hintEl.textContent = crit ? `${crit.label}: ${crit.desc}` : '1~5점 선택';
        }

        const scoreEl = bodyEl.querySelector(`[data-eval-score="${idx}"]`);
        const reflected = calcReflectedScore(items[idx].weight, nextGrade);
        if (scoreEl) {
          scoreEl.textContent = reflected === null ? '-' : reflected.toFixed(2);
        }
        updateEvalLiveSummary();
      });
    });

    bodyEl.querySelectorAll('[data-eval-comment]').forEach((el) => {
      el.addEventListener('input', () => {
        const idx = Number(el.getAttribute('data-eval-comment'));
        items[idx]._eval.comment = el.value;
      });
    });
  }

  function updateWeightPills(sheet, items) {
    const bodyEl = document.getElementById('sheet-modal-body');
    for (const cat of getCategoriesForSheet(sheet)) {
      const catItems = items.filter((it) => it.category === cat.key);
      const sum = round4(catItems.reduce((acc, it) => acc + (Number(it.weight) || 0), 0));
      const targetPct = round2(cat.targetWeight * 100);
      const curPct = round2(sum * 100);
      const ok = catItems.length > 0 && Math.abs(sum - cat.targetWeight) < 0.0001;
      const pill = bodyEl.querySelector(`[data-weight-pill="${cat.key}"]`);
      if (pill) {
        pill.className = `weight-pill ${ok ? 'weight-ok' : 'weight-bad'}`;
        pill.textContent = `가중치 합계: ${curPct}% / ${targetPct}% ${ok ? '✓ 일치' : '⚠ 불일치'}`;
      }
    }
  }

  function updateEvalLiveSummary() {
    const summaryEl = document.getElementById('eval-live-summary');
    if (!summaryEl) return;
    const { sheet, items } = state.activeModal;

    const sumCat = (catKey) => {
      const catItems = items.filter((it) => it.category === catKey);
      let scored = 0;
      let total = 0;
      for (const it of catItems) {
        const reflected = calcReflectedScore(it.weight, it._eval.eval_grade);
        if (reflected !== null) {
          total += reflected;
          scored += 1;
        }
      }
      return { total: round2(total), scored, count: catItems.length };
    };

    if (sheet.scope === 'team') {
      const t = sumCat('team');
      const c = sumCat('collab');
      const converted = (t.scored === t.count && c.scored === c.count && t.count > 0 && c.count > 0)
        ? round2((t.total + c.total) / 0.7).toFixed(2)
        : '-';
      summaryEl.innerHTML = `
        <span><strong>실시간 점수 미리보기 (최종 저장 시 DB 재검증):</strong> 팀목표 <strong>${t.total.toFixed(2)}</strong> / 50점 · 협업목표 <strong>${c.total.toFixed(2)}</strong> / 20점</span>
        <span>팀장 100점 환산 ((팀+협업)/0.7): <strong>${converted}점</strong></span>
      `;
    } else {
      const p = sumCat('personal');
      summaryEl.innerHTML = `
        <span><strong>실시간 개인목표 점수 미리보기 (최종 저장 시 DB 재검증):</strong> 개인목표 소계 <strong>${p.total.toFixed(2)}</strong> / 30점</span>
        <span>채점 입력: <strong>${p.scored} / ${p.count}</strong> 항목</span>
      `;
    }
  }

  function renderSheetModalFooter() {
    const footerEl = document.getElementById('sheet-modal-footer');
    const { sheet, mode, evalStatus } = state.activeModal;

    if (mode === 'readonly') {
      footerEl.innerHTML = `
        <span class="card-meta">읽기 전용 모드</span>
        <button type="button" class="btn btn-outline" id="mf-close">닫기</button>
      `;
      footerEl.querySelector('#mf-close').addEventListener('click', closeSheetModal);
      return;
    }

    if (mode === 'write') {
      if (sheet.status === 'submitted') {
        footerEl.innerHTML = `
          <span class="card-meta">제출 완료 (수정 잠금)</span>
          <button type="button" class="btn btn-outline" id="mf-close">닫기</button>
        `;
        footerEl.querySelector('#mf-close').addEventListener('click', closeSheetModal);
      } else {
        footerEl.innerHTML = `
          <span class="card-meta">※ 모든 영역의 가중치 합계가 기준(팀 50%, 협업 20% / 개인 30%)과 일치해야 제출 가능합니다.</span>
          <div style="display:flex;gap:8px;">
            <button type="button" class="btn btn-outline" id="mf-close">닫기</button>
            <button type="button" class="btn btn-primary" id="mf-save-draft">임시저장</button>
            <button type="button" class="btn btn-success" id="mf-submit-sheet">최종제출</button>
          </div>
        `;
        footerEl.querySelector('#mf-close').addEventListener('click', closeSheetModal);
        footerEl.querySelector('#mf-save-draft').addEventListener('click', () => saveMySheet(false));
        footerEl.querySelector('#mf-submit-sheet').addEventListener('click', () => saveMySheet(true));
      }
      return;
    }

    if (mode === 'evaluate') {
      if (evalStatus === 'submitted') {
        footerEl.innerHTML = `
          <span class="card-meta">평가 제출 완료 (수정 잠금)</span>
          <button type="button" class="btn btn-outline" id="mf-close">닫기</button>
        `;
        footerEl.querySelector('#mf-close').addEventListener('click', closeSheetModal);
      } else {
        const canRejectOrSubmit = sheet.status === 'submitted';
        footerEl.innerHTML = `
          <div>
            ${canRejectOrSubmit
              ? '<button type="button" class="btn btn-outline-danger" id="mf-reject">반려 (수정 요청)</button>'
              : '<span class="card-meta">피평가자 최종 제출 후 반려 및 평가 제출이 가능합니다.</span>'}
          </div>
          <div style="display:flex;gap:8px;">
            <button type="button" class="btn btn-outline" id="mf-close">닫기</button>
            <button type="button" class="btn btn-primary" id="mf-eval-draft">임시저장</button>
            <button type="button" class="btn btn-success" id="mf-eval-submit" ${canRejectOrSubmit ? '' : 'disabled'}>평가제출</button>
          </div>
        `;
        footerEl.querySelector('#mf-close').addEventListener('click', closeSheetModal);
        footerEl.querySelector('#mf-reject')?.addEventListener('click', openRejectModal);
        footerEl.querySelector('#mf-eval-draft').addEventListener('click', () => saveEvaluation(false));
        footerEl.querySelector('#mf-eval-submit').addEventListener('click', () => saveEvaluation(true));
      }
    }
  }

  async function saveMySheet(isSubmit) {
    const { sheet, items, deletedIds } = state.activeModal;
    const maxPct = round2(state.maxAchievementRate * 100);

    // 순번 정규화
    const catCounters = { team: 0, collab: 0, personal: 0 };
    for (const it of items) {
      catCounters[it.category] += 1;
      it.item_no = catCounters[it.category];
    }

    for (const it of items) {
      const pctStr = String(it.self_achievement_pct ?? '').trim();
      if (pctStr !== '') {
        const num = Number(pctStr);
        if (Number.isNaN(num) || num < 0 || num > maxPct) {
          showToast(`달성도는 0% 이상 ${maxPct}% 이하만 입력할 수 있습니다.`, 'error');
          return;
        }
      } else if (isSubmit) {
        showToast('모든 항목의 달성도(%)를 입력해야 최종 제출할 수 있습니다.', 'error');
        return;
      }
    }

    if (isSubmit) {
      for (const it of items) {
        if (!String(it.goal || '').trim()) {
          showToast('목표 내용이 비어 있는 행이 있습니다. 목표를 입력하거나 행을 삭제해 주세요.', 'error');
          return;
        }
      }
      for (const cat of getCategoriesForSheet(sheet)) {
        const catItems = items.filter((it) => it.category === cat.key);
        const sum = round4(catItems.reduce((acc, it) => acc + (Number(it.weight) || 0), 0));
        if (catItems.length === 0 || Math.abs(sum - cat.targetWeight) >= 0.0001) {
          showToast(`${cat.label} 가중치 합계가 ${round2(cat.targetWeight * 100)}%여야 제출할 수 있습니다. (현재 ${round2(sum * 100)}%)`, 'error');
          return;
        }
      }

      const confirmed = await showConfirm('제출 후에는 수정할 수 없습니다. 정말 제출하시겠습니까?', 'MBO 최종 제출');
      if (!confirmed) return;
    }

    try {
      if (deletedIds.length > 0) {
        const { error: delErr } = await sb.from('mbo_items').delete().in('id', deletedIds);
        if (delErr) throw delErr;
      }

      const existingRows = items.filter((it) => Boolean(it.id));
      const newRows = items.filter((it) => !it.id);

      const toSelfAchRate = (it) => {
        const s = String(it.self_achievement_pct ?? '').trim();
        return s === '' ? null : round4(Number(s) / 100);
      };

      if (existingRows.length > 0) {
        const payload = existingRows.map((it) => ({
          id: it.id,
          sheet_id: sheet.id,
          category: it.category,
          item_no: it.item_no,
          goal: it.goal,
          plan: it.plan,
          h1_result: it.h1_result,
          h2_result: it.h2_result,
          weight: round4(it.weight),
          self_achievement_rate: toSelfAchRate(it),
        }));
        const { error: upErr } = await sb.from('mbo_items').upsert(payload, { onConflict: 'id' });
        if (upErr) throw upErr;
      }

      if (newRows.length > 0) {
        const payload = newRows.map((it) => ({
          sheet_id: sheet.id,
          category: it.category,
          item_no: it.item_no,
          goal: it.goal,
          plan: it.plan,
          h1_result: it.h1_result,
          h2_result: it.h2_result,
          weight: round4(it.weight),
          self_achievement_rate: toSelfAchRate(it),
        }));
        const { error: insErr } = await sb.from('mbo_items').insert(payload);
        if (insErr) throw insErr;
      }

      if (isSubmit) {
        const { error: subErr } = await sb
          .from('mbo_sheets')
          .update({ status: 'submitted' })
          .eq('id', sheet.id);
        if (subErr) throw subErr;
        showToast('MBO 시트가 최종 제출되었습니다.', 'success');
        closeSheetModal();
      } else {
        showToast('임시저장이 완료되었습니다.', 'success');
        await openSheetModal(sheet.id, 'write');
      }

      await loadDashboardData();
    } catch (err) {
      showToast('저장 실패: ' + (err?.message || '오류가 발생했습니다.'), 'error', 4500);
    }
  }

  async function saveEvaluation(isSubmit) {
    const { sheet, items } = state.activeModal;

    if (items.length === 0) {
      showToast('평가할 항목이 없습니다.', 'error');
      return;
    }

    for (const it of items) {
      const g = it._eval.eval_grade;
      if (g !== null && g !== undefined) {
        const num = Number(g);
        if (!Number.isInteger(num) || num < 1 || num > 5) {
          showToast('평가점수는 1점부터 5점 사이의 정수만 선택할 수 있습니다.', 'error');
          return;
        }
      } else if (isSubmit) {
        showToast('모든 항목의 평가점수(1~5점)를 선택해야 최종 평가를 제출할 수 있습니다.', 'error');
        return;
      }
    }

    if (isSubmit) {
      if (sheet.status !== 'submitted') {
        showToast('피평가자가 MBO를 제출한 후에만 평가를 제출할 수 있습니다.', 'error');
        return;
      }
      const ok = await showConfirm('평가를 최종 제출하면 수정할 수 없습니다. 정말 제출하시겠습니까?', '평가 최종 제출');
      if (!ok) return;
    }

    try {
      const payload = items.map((it) => ({
        item_id: it.id,
        sheet_id: sheet.id,
        evaluator_id: state.ctx.profile.id,
        eval_grade: it._eval.eval_grade === null || it._eval.eval_grade === undefined ? null : Number(it._eval.eval_grade),
        evaluator_comment: it._eval.comment || '',
        eval_status: isSubmit ? 'submitted' : 'draft',
      }));

      const { error } = await sb
        .from('mbo_evaluations')
        .upsert(payload, { onConflict: 'item_id' });

      if (error) throw error;

      if (isSubmit) {
        showToast('평가가 최종 제출되었습니다.', 'success');
        closeSheetModal();
      } else {
        showToast('평가 내역이 임시저장되었습니다.', 'success');
        await openSheetModal(sheet.id, 'evaluate');
      }

      await loadDashboardData();
    } catch (err) {
      showToast('평가 저장 실패: ' + (err?.message || '오류가 발생했습니다.'), 'error', 4500);
    }
  }

  function openRejectModal() {
    document.getElementById('reject-reason-input').value = '';
    document.getElementById('reject-modal-backdrop').classList.remove('hidden');
  }

  function closeRejectModal() {
    document.getElementById('reject-modal-backdrop').classList.add('hidden');
  }

  async function handleRejectSubmit(e) {
    e.preventDefault();
    const reason = document.getElementById('reject-reason-input').value.trim();
    if (!reason) {
      showToast('반려 사유를 입력해 주세요.', 'error');
      return;
    }
    const { sheet } = state.activeModal;
    const btn = document.getElementById('reject-submit-btn');
    btn.disabled = true;

    try {
      const { error } = await sb.rpc('reject_mbo_sheet', {
        p_sheet_id: sheet.id,
        p_reason: reason,
      });
      if (error) throw error;

      showToast('시트가 반려되어 작성중(draft) 상태로 전환되었습니다.', 'success');
      closeRejectModal();
      closeSheetModal();
      await loadDashboardData();
    } catch (err) {
      showToast('반려 처리 실패: ' + (err?.message || ''), 'error', 4500);
    } finally {
      btn.disabled = false;
    }
  }

  window.addEventListener('DOMContentLoaded', initDashboard);
})();
