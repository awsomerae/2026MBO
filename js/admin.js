// ============================================================================
// 2026년 에이치엘비셀 온라인 MBO 인사평가 시스템
// js/admin.js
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
    renderEvalCriteriaCardHtml,
    formatScore,
    formatDateTime,
    sheetStatusBadge,
    evalStatusBadge,
    showToast,
    showConfirm,
    downloadCsv,
    downloadExcelHtml,
    fetchMaxAchievementRate,
  } = window.MBO;

  const { requireAuth, signOut } = window.MBOAuth;

  const state = {
    ctx: null,
    maxAchievementRate: 1.0,
    teams: [],
    profiles: [],
    memberships: [],
    sheets: [],
    teamScores: [],
    finalScores: [],
    auditLogs: [],
    activeTab: 'scores',
    adminModal: null,
    memEditUserId: null,
    memDraftRows: [],
  };

  async function initAdminPage() {
    const ctx = await requireAuth({ adminOnly: true });
    if (!ctx) return;

    state.ctx = ctx;
    state.maxAchievementRate = await fetchMaxAchievementRate();

    document.getElementById('admin-user-name').textContent = ctx.profile.name;
    document.getElementById('admin-logout-btn').addEventListener('click', signOut);

    // 탭 전환
    document.querySelectorAll('#admin-tabs .tab-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const tab = btn.getAttribute('data-tab');
        state.activeTab = tab;
        document.querySelectorAll('#admin-tabs .tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('hidden', p.id !== `tab-${tab}`));

        if (tab === 'scores') await loadScoresTab(true);
        if (tab === 'sheets') await loadSheetsTab();
        if (tab === 'users') await loadUsersTab();
        if (tab === 'audit') await loadAuditTab();
      });
    });

    // 탭 1 이벤트
    document.getElementById('btn-refresh-scores').addEventListener('click', () => loadScoresTab(true));
    document.getElementById('btn-export-csv').addEventListener('click', () => exportScores('csv'));
    document.getElementById('btn-export-xls').addEventListener('click', () => exportScores('xls'));

    // 탭 2 이벤트
    document.getElementById('admin-sheet-team-filter').addEventListener('change', renderSheetsTable);
    document.getElementById('admin-sheet-scope-filter').addEventListener('change', renderSheetsTable);
    document.getElementById('admin-sheet-modal-close').addEventListener('click', closeAdminSheetModal);

    // 탭 3 이벤트
    document.getElementById('create-user-form').addEventListener('submit', handleCreateUser);
    document.getElementById('mem-modal-close').addEventListener('click', closeMembershipModal);
    document.getElementById('mem-modal-cancel').addEventListener('click', closeMembershipModal);
    document.getElementById('mem-modal-save').addEventListener('click', saveMembershipChanges);

    // 탭 4 이벤트
    document.getElementById('audit-action-filter').addEventListener('change', loadAuditTab);
    document.getElementById('btn-refresh-audit').addEventListener('click', loadAuditTab);
    document.getElementById('audit-detail-close').addEventListener('click', () => {
      document.getElementById('audit-detail-backdrop').classList.add('hidden');
    });
    document.getElementById('audit-detail-ok').addEventListener('click', () => {
      document.getElementById('audit-detail-backdrop').classList.add('hidden');
    });

    await loadReferenceData();
    await loadScoresTab(true);
  }

  async function loadReferenceData() {
    const [teamsRes, profilesRes, memRes] = await Promise.all([
      sb.from('teams').select('*').order('sort_order'),
      sb.from('profiles').select('*').order('name'),
      sb.from('team_memberships').select('*'),
    ]);

    state.teams = teamsRes.data || [];
    state.profiles = profilesRes.data || [];
    state.memberships = memRes.data || [];

    // 필터 & 신규 계정 팀 셀렉트 채우기
    const teamFilter = document.getElementById('admin-sheet-team-filter');
    teamFilter.innerHTML =
      '<option value="all">전체 팀</option>' +
      state.teams.map((t) => `<option value="${t.id}">${escapeHtml(t.name)}</option>`).join('');

    const cuTeam = document.getElementById('cu-team');
    cuTeam.innerHTML =
      state.teams.map((t) => `<option value="${t.id}">${escapeHtml(t.name)}</option>`).join('') +
      '<option value="">소속 없음</option>';
  }

  // ==========================================================================
  // 탭 1: 전체 현황 및 최종 점수표
  // ==========================================================================
  async function loadScoresTab(logAudit = false) {
    if (logAudit) {
      await sb.rpc('admin_log_eval_view', {
        p_sheet_id: null,
        p_context: 'admin_tab1_final_scores',
      });
    }

    const [teamRes, finalRes] = await Promise.all([
      sb.from('v_team_scores').select('*').eq('eval_year', EVAL_YEAR).order('sort_order'),
      sb.from('v_final_scores').select('*').eq('eval_year', EVAL_YEAR).order('primary_team_sort').order('user_name'),
    ]);

    if (teamRes.error) {
      showToast('팀 점수 집계 조회 실패: ' + teamRes.error.message, 'error');
      return;
    }
    if (finalRes.error) {
      showToast('최종 점수표 조회 실패: ' + finalRes.error.message, 'error');
      return;
    }

    state.teamScores = teamRes.data || [];
    state.finalScores = finalRes.data || [];

    renderScoresKpi();
    renderTeamScoresTable();
    renderFinalScoresTable();
  }

  function renderScoresKpi() {
    const teamsSubmitted = state.teamScores.filter((t) => t.sheet_status === 'submitted').length;
    const teamsEvaluated = state.teamScores.filter((t) => t.eval_status === 'submitted').length;
    const members = state.finalScores.filter((u) => u.membership_role === 'member');
    const membersSubmitted = members.filter((u) => u.personal_sheet_status === 'submitted').length;
    const membersEvaluated = members.filter((u) => u.personal_eval_status === 'submitted').length;

    document.getElementById('scores-kpi').innerHTML = `
      <div class="stat-card">
        <div class="stat-label">팀 시트 제출 현황</div>
        <div class="stat-value">${teamsSubmitted} / ${state.teamScores.length}</div>
        <div class="stat-sub">전체 ${state.teamScores.length}개 팀 시트</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">대표이사 팀 평가 완료</div>
        <div class="stat-value">${teamsEvaluated} / ${state.teamScores.length}</div>
        <div class="stat-sub">팀목표(50) + 협업목표(20)</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">팀원 개인 시트 제출</div>
        <div class="stat-value">${membersSubmitted} / ${members.length}</div>
        <div class="stat-sub">개인목표(30%) 작성 현황</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">팀원 개인 평가 완료</div>
        <div class="stat-value">${membersEvaluated} / ${members.length}</div>
        <div class="stat-sub">전체 인원 ${state.finalScores.length}명 기준</div>
      </div>
    `;
  }

  function renderTeamScoresTable() {
    const tbody = document.getElementById('team-scores-tbody');
    tbody.innerHTML = state.teamScores
      .map(
        (t) => `
        <tr>
          <td><strong>${escapeHtml(t.team_name)}</strong></td>
          <td>${escapeHtml(t.leader_name)}</td>
          <td>${sheetStatusBadge(t.sheet_status)}</td>
          <td>${evalStatusBadge(t.eval_status)}</td>
          <td class="num">${formatScore(t.team_score)}</td>
          <td class="num">${formatScore(t.collab_score)}</td>
          <td class="num"><strong>${formatScore(t.team_converted_100)}</strong></td>
          <td class="center">${t.scored_items} / ${t.total_items}</td>
        </tr>
      `,
      )
      .join('');
  }

  function renderFinalScoresTable() {
    const tbody = document.getElementById('final-scores-tbody');
    tbody.innerHTML = state.finalScores
      .map((u) => {
        const isLeader = u.membership_role === 'leader';
        const roleBadge = u.is_ceo
          ? '<span class="badge badge-ceo">대표이사</span>'
          : isLeader
            ? '<span class="badge badge-primary">팀장 (100% 치환)</span>'
            : '<span class="badge badge-draft">팀원</span>';

        return `
          <tr>
            <td>
              <strong>${escapeHtml(u.user_name)}</strong>
              ${u.is_admin ? '<span class="badge badge-admin" style="margin-left:4px;">관리자</span>' : ''}
            </td>
            <td>
              <div>${escapeHtml(u.primary_team_name)}</div>
              ${u.all_teams_display && u.all_teams_display.includes('겸직')
                ? `<div style="font-size:11px;color:#6d28d9;">${escapeHtml(u.all_teams_display)} (평가: 주 소속만 반영)</div>`
                : ''}
            </td>
            <td>${roleBadge}</td>
            <td>${u.is_ceo ? '-' : sheetStatusBadge(u.team_sheet_status)}</td>
            <td>${u.is_ceo ? '-' : evalStatusBadge(u.team_eval_status)}</td>
            <td>${u.membership_role === 'member' ? sheetStatusBadge(u.personal_sheet_status) : '-'}</td>
            <td>${u.membership_role === 'member' ? evalStatusBadge(u.personal_eval_status) : '-'}</td>
            <td class="num">${u.is_ceo ? '-' : formatScore(u.team_score)}</td>
            <td class="num">${u.is_ceo ? '-' : formatScore(u.collab_score)}</td>
            <td class="num">${u.membership_role === 'member' ? formatScore(u.personal_score) : '-'}</td>
            <td class="num"><strong style="font-size:14px;color:#0f2942;">${u.is_ceo ? '해당없음' : formatScore(u.final_score)}</strong></td>
          </tr>
        `;
      })
      .join('');
  }

  async function exportScores(kind) {
    await sb.rpc('admin_log_eval_view', {
      p_sheet_id: null,
      p_context: `admin_export_${kind}`,
    });

    const headers = [
      '성명',
      '이메일',
      '주 소속 팀',
      '전체 소속(겸직포함)',
      '역할',
      '팀시트 상태',
      '팀평가 상태',
      '개인시트 상태',
      '개인평가 상태',
      '팀점수(50)',
      '협업점수(20)',
      '개인점수(30)',
      '최종 환산점수(100)',
    ];

    const mapStatus = (s) => (s === 'submitted' ? '제출완료' : s === 'draft' ? '작성/평가중' : s ? '미평가' : '-');

    const rows = state.finalScores.map((u) => [
      u.user_name,
      u.email,
      u.primary_team_name,
      u.all_teams_display,
      u.role_label,
      u.is_ceo ? '-' : mapStatus(u.team_sheet_status),
      u.is_ceo ? '-' : mapStatus(u.team_eval_status),
      u.membership_role === 'member' ? mapStatus(u.personal_sheet_status) : '-',
      u.membership_role === 'member' ? mapStatus(u.personal_eval_status) : '-',
      u.is_ceo ? '-' : formatScore(u.team_score),
      u.is_ceo ? '-' : formatScore(u.collab_score),
      u.membership_role === 'member' ? formatScore(u.personal_score) : '-',
      u.is_ceo ? '해당없음' : formatScore(u.final_score),
    ]);

    const dateStr = new Date().toISOString().slice(0, 10);
    if (kind === 'csv') {
      downloadCsv(`2026_HLB셀_MBO_최종점수표_${dateStr}.csv`, headers, rows);
    } else {
      downloadExcelHtml(`2026_HLB셀_MBO_최종점수표_${dateStr}.xls`, '2026년 MBO 최종점수표', headers, rows);
    }
    showToast('점수표 파일 다운로드가 시작되었습니다.', 'success');
  }

  // ==========================================================================
  // 탭 2: 시트 조회·수정·잠금 해제
  // ==========================================================================
  async function loadSheetsTab() {
    await loadReferenceData();
    const [sheetsRes, itemsRes, evalsRes] = await Promise.all([
      sb.from('mbo_sheets').select('*').eq('eval_year', EVAL_YEAR),
      sb.from('mbo_items').select('id, sheet_id'),
      sb.from('mbo_evaluations').select('id, sheet_id, eval_status, eval_grade'),
    ]);

    if (sheetsRes.error) {
      showToast('시트 목록 조회 실패: ' + sheetsRes.error.message, 'error');
      return;
    }

    const teamsMap = new Map(state.teams.map((t) => [t.id, t]));
    const itemCountMap = new Map();
    for (const it of itemsRes.data || []) {
      itemCountMap.set(it.sheet_id, (itemCountMap.get(it.sheet_id) || 0) + 1);
    }

    const evalsMap = new Map();
    for (const ev of evalsRes.data || []) {
      if (!evalsMap.has(ev.sheet_id)) evalsMap.set(ev.sheet_id, []);
      evalsMap.get(ev.sheet_id).push(ev);
    }

    state.sheets = (sheetsRes.data || [])
      .map((s) => {
        const totalItems = itemCountMap.get(s.id) || 0;
        const evalRows = evalsMap.get(s.id) || [];
        const submittedEval = evalRows.filter((e) => e.eval_status === 'submitted').length;
        const scoredEval = evalRows.filter((e) => e.eval_grade !== null && e.eval_grade !== undefined).length;
        let evalStatus = 'not_started';
        if (evalRows.length > 0) {
          evalStatus = totalItems > 0 && submittedEval === totalItems ? 'submitted' : 'draft';
        }
        return {
          ...s,
          _teamSort: teamsMap.get(s.team_id)?.sort_order ?? 99,
          _totalItems: totalItems,
          _scoredEval: scoredEval,
          _evalStatus: evalStatus,
        };
      })
      .sort((a, b) => {
        if (a._teamSort !== b._teamSort) return a._teamSort - b._teamSort;
        if (a.scope !== b.scope) return a.scope === 'team' ? -1 : 1;
        return 0;
      });

    renderSheetsTable();
  }

  function renderSheetsTable() {
    const teamFilter = document.getElementById('admin-sheet-team-filter').value;
    const scopeFilter = document.getElementById('admin-sheet-scope-filter').value;
    const teamsMap = new Map(state.teams.map((t) => [t.id, t]));
    const profMap = new Map(state.profiles.map((p) => [p.id, p]));

    const filtered = state.sheets.filter((s) => {
      if (teamFilter !== 'all' && s.team_id !== teamFilter) return false;
      if (scopeFilter !== 'all' && s.scope !== scopeFilter) return false;
      return true;
    });

    const tbody = document.getElementById('admin-sheets-tbody');
    tbody.innerHTML = filtered
      .map((s) => {
        const team = teamsMap.get(s.team_id);
        const owner = profMap.get(s.owner_id);
        const evaluator = profMap.get(s.evaluator_id);
        const isLockedSheet = s.status === 'submitted';
        const isLockedEval = s._evalStatus === 'submitted';

        return `
          <tr>
            <td><strong>${escapeHtml(team?.name || '')}</strong></td>
            <td>${s.scope === 'team' ? '<span class="badge badge-primary">팀 시트</span>' : '<span class="badge badge-draft">개인 시트</span>'}</td>
            <td>${escapeHtml(owner?.name || '')}</td>
            <td>${escapeHtml(evaluator?.name || '')}</td>
            <td>${sheetStatusBadge(s.status, Boolean(s.rejection_reason))}</td>
            <td>${evalStatusBadge(s._evalStatus)}</td>
            <td class="center">${s._totalItems}항목 / 채점 ${s._scoredEval}</td>
            <td>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" class="btn btn-navy btn-sm" data-admin-open="${s.id}">열기·수정</button>
                <button type="button" class="btn btn-outline btn-sm" data-unlock-sheet="${s.id}" ${isLockedSheet ? '' : 'disabled'}>작성잠금해제</button>
                <button type="button" class="btn btn-outline btn-sm" data-unlock-eval="${s.id}" ${isLockedEval ? '' : 'disabled'}>평가잠금해제</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('[data-admin-open]').forEach((btn) => {
      btn.addEventListener('click', () => openAdminSheetModal(btn.getAttribute('data-admin-open')));
    });

    tbody.querySelectorAll('[data-unlock-sheet]').forEach((btn) => {
      btn.addEventListener('click', () => unlockSheet(btn.getAttribute('data-unlock-sheet'), 'sheet'));
    });

    tbody.querySelectorAll('[data-unlock-eval]').forEach((btn) => {
      btn.addEventListener('click', () => unlockSheet(btn.getAttribute('data-unlock-eval'), 'evaluation'));
    });
  }

  async function unlockSheet(sheetId, target) {
    const label = target === 'sheet' ? '작성 시트' : target === 'evaluation' ? '평가 채점' : '작성 및 평가';
    const ok = await showConfirm(`${label} 잠금을 해제(submitted → draft)하시겠습니까?`, '관리자 잠금 해제');
    if (!ok) return;

    const { error } = await sb.rpc('admin_unlock_sheet', {
      p_sheet_id: sheetId,
      p_target: target,
      p_reason: '관리자 잠금 해제',
    });
    if (error) {
      showToast('잠금 해제 실패: ' + error.message, 'error');
      return;
    }
    showToast(`${label} 잠금이 해제되었습니다.`, 'success');
    await loadSheetsTab();
  }

  async function openAdminSheetModal(sheetId) {
    const backdrop = document.getElementById('admin-sheet-modal-backdrop');
    const bodyEl = document.getElementById('admin-sheet-modal-body');
    const footerEl = document.getElementById('admin-sheet-modal-footer');
    const titleEl = document.getElementById('admin-sheet-modal-title');
    const subEl = document.getElementById('admin-sheet-modal-subtitle');

    backdrop.classList.remove('hidden');
    bodyEl.innerHTML = '<p style="padding:20px;color:#64748b;">시트 및 평가 데이터를 불러오는 중입니다...</p>';
    footerEl.innerHTML = '';

    // 관리자 평가 조회 감사 로그 기록
    await sb.rpc('admin_log_eval_view', {
      p_sheet_id: sheetId,
      p_context: 'admin_tab2_sheet_modal',
    });

    const [sheetRes, itemsRes, evalsRes] = await Promise.all([
      sb.from('mbo_sheets').select('*').eq('id', sheetId).single(),
      sb.from('mbo_items').select('*').eq('sheet_id', sheetId).order('category').order('item_no'),
      sb.from('mbo_evaluations').select('*').eq('sheet_id', sheetId),
    ]);

    if (sheetRes.error || !sheetRes.data) {
      bodyEl.innerHTML = `<div class="alert alert-danger">시트 로드 실패: ${escapeHtml(sheetRes.error?.message || '')}</div>`;
      return;
    }

    const sheet = sheetRes.data;
    const evalMap = new Map((evalsRes.data || []).map((e) => [e.item_id, e]));
    const items = (itemsRes.data || []).map((it) => {
      const ev = evalMap.get(it.id);
      return {
        ...it,
        weight: Number(it.weight || 0),
        self_achievement_pct:
          it.self_achievement_rate !== null && it.self_achievement_rate !== undefined
            ? String(round2(Number(it.self_achievement_rate) * 100))
            : '',
        _eval: {
          existsInDb: Boolean(ev),
          eval_grade: ev?.eval_grade ?? null,
          comment: ev?.evaluator_comment || '',
          eval_status: ev?.eval_status || 'draft',
        },
      };
    });

    const evalStatus =
      (evalsRes.data || []).length > 0 &&
      items.length > 0 &&
      items.every((it) => it._eval.eval_status === 'submitted')
        ? 'submitted'
        : (evalsRes.data || []).length > 0
          ? 'draft'
          : 'not_started';

    const teamsMap = new Map(state.teams.map((t) => [t.id, t]));
    const profMap = new Map(state.profiles.map((p) => [p.id, p]));
    const teamName = teamsMap.get(sheet.team_id)?.name || '';
    const ownerName = profMap.get(sheet.owner_id)?.name || '';
    const evalName = profMap.get(sheet.evaluator_id)?.name || '';

    titleEl.innerHTML = `
      <span>[관리자 편집] ${escapeHtml(teamName)} · ${sheet.scope === 'team' ? '팀 시트' : `${escapeHtml(ownerName)} 개인 시트`}</span>
      ${sheetStatusBadge(sheet.status)}
      ${evalStatusBadge(evalStatus)}
    `;
    subEl.textContent = `작성자: ${ownerName} | 평가자: ${evalName} | 모든 수정 사항은 audit_logs에 자동 기록됩니다.`;

    state.adminModal = {
      sheet,
      evalStatus,
      items,
      deletedIds: [],
    };

    renderAdminModalBody();
    renderAdminModalFooter();
  }

  function closeAdminSheetModal() {
    document.getElementById('admin-sheet-modal-backdrop').classList.add('hidden');
    state.adminModal = null;
  }

  function getAdminCategories(sheet) {
    if (sheet.scope === 'team') {
      return [
        { key: 'team', label: '팀목표', targetWeight: 0.50 },
        { key: 'collab', label: '협업목표', targetWeight: 0.20 },
      ];
    }
    return [{ key: 'personal', label: '개인목표', targetWeight: 0.30 }];
  }

  function renderAdminModalBody() {
    const bodyEl = document.getElementById('admin-sheet-modal-body');
    const { sheet, evalStatus, items } = state.adminModal;
    const maxPct = round2(state.maxAchievementRate * 100);

    const statusControls = `
      <div class="card" style="margin-bottom:16px;padding:14px 18px;">
        <div class="form-row" style="align-items:end;">
          <div class="form-group" style="margin:0;">
            <label class="form-label">시트 작성 상태 (mbo_sheets.status)</label>
            <select id="adm-sheet-status" class="form-control">
              <option value="draft" ${sheet.status === 'draft' ? 'selected' : ''}>작성중 (draft)</option>
              <option value="submitted" ${sheet.status === 'submitted' ? 'selected' : ''}>제출완료 (submitted)</option>
            </select>
          </div>
          <div class="form-group" style="margin:0;">
            <label class="form-label">평가 상태 (mbo_evaluations.eval_status)</label>
            <select id="adm-eval-status" class="form-control">
              <option value="draft" ${evalStatus !== 'submitted' ? 'selected' : ''}>평가중 / 미제출 (draft)</option>
              <option value="submitted" ${evalStatus === 'submitted' ? 'selected' : ''}>평가완료 (submitted)</option>
            </select>
          </div>
        </div>
      </div>
    `;

    const sectionsHtml = getAdminCategories(sheet)
      .map((cat) => {
        const catItems = items.filter((it) => it.category === cat.key);
        const sum = round4(catItems.reduce((acc, it) => acc + (Number(it.weight) || 0), 0));
        const targetPct = round2(cat.targetWeight * 100);
        const curPct = round2(sum * 100);
        const isWeightOk = catItems.length > 0 && Math.abs(sum - cat.targetWeight) < 0.0001;

        const rowsHtml = catItems
          .map((item, idx) => {
            const rowIdx = items.indexOf(item);
            const wPct = round2((Number(item.weight) || 0) * 100);
            const reflected = calcReflectedScore(item.weight, item._eval.eval_grade);
            const previewScore = reflected === null ? '-' : reflected.toFixed(2);
            const gradeOptions = [
              `<option value="" ${item._eval.eval_grade === null || item._eval.eval_grade === undefined ? 'selected' : ''}>미평가</option>`,
              ...EVAL_SCORE_CRITERIA.map(
                (c) => `<option value="${c.grade}" ${Number(item._eval.eval_grade) === c.grade ? 'selected' : ''}>${c.label} - ${escapeHtml(c.desc)}</option>`,
              ),
            ].join('');

            return `
              <tr>
                <td class="center"><strong>${idx + 1}</strong></td>
                <td><textarea class="mbo-textarea" data-adm-field="goal" data-idx="${rowIdx}">${escapeHtml(item.goal)}</textarea></td>
                <td><textarea class="mbo-textarea" data-adm-field="plan" data-idx="${rowIdx}">${escapeHtml(item.plan)}</textarea></td>
                <td>
                  <div class="result-stack">
                    <div>
                      <div class="result-tag">전반기</div>
                      <textarea class="mbo-textarea" style="min-height:56px;" data-adm-field="h1_result" data-idx="${rowIdx}">${escapeHtml(item.h1_result)}</textarea>
                    </div>
                    <div>
                      <div class="result-tag">하반기</div>
                      <textarea class="mbo-textarea" style="min-height:56px;" data-adm-field="h2_result" data-idx="${rowIdx}">${escapeHtml(item.h2_result)}</textarea>
                    </div>
                  </div>
                </td>
                <td>
                  <input type="number" class="mbo-input-num" data-adm-field="weight_pct" data-idx="${rowIdx}" min="0" max="100" step="0.01" value="${wPct}">
                </td>
                <td>
                  <input type="number" class="mbo-input-num" data-adm-field="self_achievement_pct" data-idx="${rowIdx}" min="0" max="${maxPct}" step="0.1" value="${escapeHtml(item.self_achievement_pct)}" placeholder="0~${maxPct}">
                </td>
                <td class="eval-col-bg">
                  <select class="form-control" data-adm-eval="grade" data-idx="${rowIdx}" style="font-size:12px;">${gradeOptions}</select>
                </td>
                <td class="eval-col-bg">
                  <div class="score-display" data-adm-score="${rowIdx}">${previewScore}</div>
                </td>
                <td class="eval-col-bg">
                  <textarea class="mbo-textarea" data-adm-eval="comment" data-idx="${rowIdx}">${escapeHtml(item._eval.comment)}</textarea>
                </td>
                <td class="center">
                  <button type="button" class="btn btn-outline-danger btn-sm" data-adm-del="${rowIdx}">삭제</button>
                </td>
              </tr>
            `;
          })
          .join('');

        return `
          <div class="mbo-section-block">
            <div class="mbo-section-bar">
              <h3>${escapeHtml(cat.label)} (기준 ${targetPct}%)</h3>
              <div style="display:flex;align-items:center;gap:10px;">
                <span class="weight-pill ${isWeightOk ? 'weight-ok' : 'weight-bad'}" data-adm-pill="${cat.key}">
                  가중치 합계: ${curPct}% / ${targetPct}% ${isWeightOk ? '✓ 일치' : '⚠ 불일치'}
                </span>
                <button type="button" class="btn btn-primary btn-sm" data-adm-add="${cat.key}">+ 목표 추가</button>
              </div>
            </div>
            <div style="overflow-x:auto;">
              <table class="mbo-table">
                <thead>
                  <tr>
                    <th style="width:46px;">No</th>
                    <th style="width:16%;">목표</th>
                    <th style="width:17%;">달성계획</th>
                    <th style="width:19%;">달성현황 (전/후반기)</th>
                    <th style="width:82px;">가중치(%)</th>
                    <th style="width:84px;">달성도(%)</th>
                    <th class="eval-col-bg" style="width:165px;">평가점수(1~5점)</th>
                    <th class="eval-col-bg" style="width:78px;">반영점수</th>
                    <th class="eval-col-bg" style="width:14%;">비고/의견</th>
                    <th style="width:62px;">삭제</th>
                  </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
              </table>
            </div>
          </div>
        `;
      })
      .join('');

    bodyEl.innerHTML = statusControls + renderEvalCriteriaCardHtml() + sectionsHtml;

    bodyEl.querySelectorAll('[data-adm-field]').forEach((el) => {
      el.addEventListener('input', () => {
        const idx = Number(el.getAttribute('data-idx'));
        const f = el.getAttribute('data-adm-field');
        if (f === 'weight_pct') {
          const pct = parseFloat(el.value);
          items[idx].weight = Number.isNaN(pct) ? 0 : round4(pct / 100);
          const pillWrap = bodyEl;
          for (const cat of getAdminCategories(sheet)) {
            const catItems = items.filter((it) => it.category === cat.key);
            const sum = round4(catItems.reduce((a, it) => a + (Number(it.weight) || 0), 0));
            const ok = catItems.length > 0 && Math.abs(sum - cat.targetWeight) < 0.0001;
            const p = pillWrap.querySelector(`[data-adm-pill="${cat.key}"]`);
            if (p) {
              p.className = `weight-pill ${ok ? 'weight-ok' : 'weight-bad'}`;
              p.textContent = `가중치 합계: ${round2(sum * 100)}% / ${round2(cat.targetWeight * 100)}% ${ok ? '✓ 일치' : '⚠ 불일치'}`;
            }
          }
          const reflected = calcReflectedScore(items[idx].weight, items[idx]._eval.eval_grade);
          const scEl = bodyEl.querySelector(`[data-adm-score="${idx}"]`);
          if (scEl) {
            scEl.textContent = reflected === null ? '-' : reflected.toFixed(2);
          }
        } else {
          items[idx][f] = el.value;
        }
      });
    });

    bodyEl.querySelectorAll('[data-adm-eval]').forEach((el) => {
      const evt = el.getAttribute('data-adm-eval') === 'grade' ? 'change' : 'input';
      el.addEventListener(evt, () => {
        const idx = Number(el.getAttribute('data-idx'));
        const k = el.getAttribute('data-adm-eval');
        if (k === 'grade') {
          items[idx]._eval.eval_grade = el.value === '' ? null : Number(el.value);
          const reflected = calcReflectedScore(items[idx].weight, items[idx]._eval.eval_grade);
          const scEl = bodyEl.querySelector(`[data-adm-score="${idx}"]`);
          if (scEl) {
            scEl.textContent = reflected === null ? '-' : reflected.toFixed(2);
          }
        } else {
          items[idx]._eval.comment = el.value;
        }
      });
    });

    bodyEl.querySelectorAll('[data-adm-add]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cat = btn.getAttribute('data-adm-add');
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
          _eval: { existsInDb: false, eval_grade: null, comment: '', eval_status: 'draft' },
        });
        renderAdminModalBody();
      });
    });

    bodyEl.querySelectorAll('[data-adm-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-adm-del'));
        const removed = items.splice(idx, 1)[0];
        if (removed?.id) state.adminModal.deletedIds.push(removed.id);
        renderAdminModalBody();
      });
    });
  }

  function renderAdminModalFooter() {
    const footerEl = document.getElementById('admin-sheet-modal-footer');
    footerEl.innerHTML = `
      <span class="card-meta">관리자 권한으로 항목·채점·상태를 직접 수정합니다.</span>
      <div style="display:flex;gap:8px;">
        <button type="button" class="btn btn-outline" id="adm-mf-close">닫기</button>
        <button type="button" class="btn btn-primary" id="adm-mf-save">관리자 변경사항 저장</button>
      </div>
    `;
    footerEl.querySelector('#adm-mf-close').addEventListener('click', closeAdminSheetModal);
    footerEl.querySelector('#adm-mf-save').addEventListener('click', saveAdminSheetChanges);
  }

  async function saveAdminSheetChanges() {
    const { sheet, items, deletedIds } = state.adminModal;
    const nextSheetStatus = document.getElementById('adm-sheet-status').value;
    const nextEvalStatus = document.getElementById('adm-eval-status').value;
    const maxPct = round2(state.maxAchievementRate * 100);

    const counters = { team: 0, collab: 0, personal: 0 };
    for (const it of items) {
      counters[it.category] += 1;
      it.item_no = counters[it.category];
    }

    if (nextSheetStatus === 'submitted') {
      for (const it of items) {
        if (!String(it.goal || '').trim()) {
          showToast('목표 내용이 비어 있는 행이 있어 제출완료 상태로 저장할 수 없습니다.', 'error');
          return;
        }
      }
      for (const cat of getAdminCategories(sheet)) {
        const catItems = items.filter((it) => it.category === cat.key);
        const sum = round4(catItems.reduce((acc, it) => acc + (Number(it.weight) || 0), 0));
        if (catItems.length === 0 || Math.abs(sum - cat.targetWeight) >= 0.0001) {
          showToast(`${cat.label} 가중치 합계가 ${round2(cat.targetWeight * 100)}%여야 제출완료 상태로 저장할 수 있습니다. (현재 ${round2(sum * 100)}%)`, 'error');
          return;
        }
      }
    }

    for (const it of items) {
      const selfPctStr = String(it.self_achievement_pct ?? '').trim();
      if (selfPctStr !== '') {
        const num = Number(selfPctStr);
        if (Number.isNaN(num) || num < 0 || num > maxPct) {
          showToast(`달성도는 0% ~ ${maxPct}% 범위여야 합니다.`, 'error');
          return;
        }
      }
      const g = it._eval.eval_grade;
      if (g !== null && g !== undefined) {
        const num = Number(g);
        if (!Number.isInteger(num) || num < 1 || num > 5) {
          showToast('평가점수는 1점 ~ 5점 정수만 입력할 수 있습니다.', 'error');
          return;
        }
      } else if (nextEvalStatus === 'submitted') {
        showToast('평가완료(submitted) 상태로 저장하려면 모든 항목의 평가점수(1~5점)를 선택해야 합니다.', 'error');
        return;
      }
    }

    const toSelfAchRate = (it) => {
      const s = String(it.self_achievement_pct ?? '').trim();
      return s === '' ? null : round4(Number(s) / 100);
    };

    try {
      // 잠금된 시트를 수정해야 할 수도 있으므로 먼저 draft로 내린 뒤 항목/상태 재적용
      if (sheet.status === 'submitted' && nextSheetStatus === 'draft') {
        await sb.from('mbo_sheets').update({ status: 'draft' }).eq('id', sheet.id);
      }

      if (deletedIds.length > 0) {
        const { error: delErr } = await sb.from('mbo_items').delete().in('id', deletedIds);
        if (delErr) throw delErr;
      }

      // 기존 항목 업데이트
      const existingRows = items.filter((it) => Boolean(it.id));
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

      // 신규 항목 삽입 및 ID 회수
      const newRows = items.filter((it) => !it.id);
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
        const { data: inserted, error: insErr } = await sb.from('mbo_items').insert(payload).select();
        if (insErr) throw insErr;
        newRows.forEach((nr, idx) => {
          nr.id = inserted[idx].id;
        });
      }

      // 시트 상태 반영 (submitted 전환 시 DB 가중치 검증 트리거 동작)
      const { error: stErr } = await sb
        .from('mbo_sheets')
        .update({ status: nextSheetStatus })
        .eq('id', sheet.id);
      if (stErr) throw stErr;

      // 평가 데이터 반영 (기존 DB에 있거나 값이 입력된 항목은 NULL 초기화 포함 동기화)
      const evalPayload = items
        .filter(
          (it) =>
            it._eval.existsInDb ||
            (it._eval.eval_grade !== null && it._eval.eval_grade !== undefined) ||
            String(it._eval.comment || '').trim() !== '' ||
            nextEvalStatus === 'submitted',
        )
        .map((it) => ({
          item_id: it.id,
          sheet_id: sheet.id,
          evaluator_id: sheet.evaluator_id,
          eval_grade: it._eval.eval_grade === null || it._eval.eval_grade === undefined ? null : Number(it._eval.eval_grade),
          evaluator_comment: it._eval.comment || '',
          eval_status: nextEvalStatus,
        }));

      if (evalPayload.length > 0) {
        const { error: evErr } = await sb
          .from('mbo_evaluations')
          .upsert(evalPayload, { onConflict: 'item_id' });
        if (evErr) throw evErr;
      } else if (nextEvalStatus === 'draft') {
        // 기존 제출된 평가가 있었다면 draft로 유지
        await sb
          .from('mbo_evaluations')
          .update({ eval_status: 'draft' })
          .eq('sheet_id', sheet.id)
          .eq('eval_status', 'submitted');
      }

      showToast('관리자 변경사항이 저장되었습니다.', 'success');
      await openAdminSheetModal(sheet.id);
      await loadSheetsTab();
    } catch (err) {
      showToast('저장 실패: ' + (err?.message || ''), 'error', 4800);
    }
  }

  // ==========================================================================
  // 탭 3: 계정 및 평가 매칭 관리
  // ==========================================================================
  async function loadUsersTab() {
    await loadReferenceData();
    const { data: sheetsData } = await sb.from('mbo_sheets').select('*').eq('eval_year', EVAL_YEAR);
    state.sheets = sheetsData || [];
    renderUsersTable();
    renderMatchingTable();
  }

  function renderUsersTable() {
    const teamsMap = new Map(state.teams.map((t) => [t.id, t]));
    const tbody = document.getElementById('admin-users-tbody');

    tbody.innerHTML = state.profiles
      .map((u) => {
        const userMems = state.memberships
          .filter((m) => m.user_id === u.id)
          .sort((a, b) => (a.is_primary === b.is_primary ? 0 : a.is_primary ? -1 : 1));

        const memText = userMems.length === 0
          ? '<span style="color:#64748b;">소속 없음</span>'
          : userMems
              .map((m) => {
                const tn = teamsMap.get(m.team_id)?.name || '';
                const rl = m.role === 'leader' ? '팀장' : '팀원';
                const pr = m.is_primary ? '<span class="badge badge-primary">주 소속</span>' : '<span class="badge badge-concurrent">겸직</span>';
                return `<div style="margin-bottom:3px;">${escapeHtml(tn)} (${rl}) ${pr}</div>`;
              })
              .join('');

        const flags = [
          u.is_ceo ? '<span class="badge badge-ceo">대표이사</span>' : '',
          u.is_admin ? '<span class="badge badge-admin">관리자</span>' : '',
        ].filter(Boolean).join(' ') || '<span class="badge badge-draft">일반</span>';

        return `
          <tr>
            <td><strong>${escapeHtml(u.name)}</strong></td>
            <td>${escapeHtml(u.email)}</td>
            <td>${flags}</td>
            <td>${memText}</td>
            <td>${u.must_change_password ? '<span class="badge badge-evaluating">변경 필요</span>' : '<span class="badge badge-submitted">완료</span>'}</td>
            <td>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" class="btn btn-outline btn-sm" data-edit-mem="${u.id}">소속·권한</button>
                <button type="button" class="btn btn-outline btn-sm" data-reset-pw="${u.id}">비번초기화(000000)</button>
                <button type="button" class="btn btn-outline-danger btn-sm" data-del-user="${u.id}" ${u.id === state.ctx.profile.id ? 'disabled' : ''}>삭제</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('[data-edit-mem]').forEach((btn) => {
      btn.addEventListener('click', () => openMembershipModal(btn.getAttribute('data-edit-mem')));
    });

    tbody.querySelectorAll('[data-reset-pw]').forEach((btn) => {
      btn.addEventListener('click', () => handleResetPassword(btn.getAttribute('data-reset-pw')));
    });

    tbody.querySelectorAll('[data-del-user]').forEach((btn) => {
      btn.addEventListener('click', () => handleDeleteUser(btn.getAttribute('data-del-user')));
    });
  }

  async function callManageUsersEdge(body) {
    const { data, error } = await sb.functions.invoke('manage-users', { body });
    if (error) {
      let msg = error.message || 'Edge Function 호출 실패';
      try {
        if (error.context && typeof error.context.json === 'function') {
          const errBody = await error.context.json();
          if (errBody?.error) msg = errBody.error;
        }
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    if (data?.error) throw new Error(data.error);
    return data;
  }

  async function handleCreateUser(e) {
    e.preventDefault();
    const email = document.getElementById('cu-email').value.trim().toLowerCase();
    const name = document.getElementById('cu-name').value.trim();
    const password = document.getElementById('cu-password').value;
    const teamId = document.getElementById('cu-team').value;
    const role = document.getElementById('cu-role').value;
    const isAdmin = document.getElementById('cu-is-admin').checked;
    const isCeo = document.getElementById('cu-is-ceo').checked;
    const btn = document.getElementById('cu-submit-btn');

    const memberships = [];
    if (teamId && role !== 'none') {
      memberships.push({ team_id: teamId, role, is_primary: true });
    }

    btn.disabled = true;
    btn.textContent = '생성 중...';

    try {
      await callManageUsersEdge({
        action: 'create_user',
        email,
        name,
        password,
        is_admin: isAdmin,
        is_ceo: isCeo,
        must_change_password: true,
        memberships,
      });
      showToast(`${name} (${email}) 계정이 생성되었습니다.`, 'success');
      document.getElementById('create-user-form').reset();
      document.getElementById('cu-password').value = '000000';
      await loadUsersTab();
    } catch (err) {
      showToast('계정 생성 실패: ' + err.message, 'error', 4800);
    } finally {
      btn.disabled = false;
      btn.textContent = '신규 계정 생성';
    }
  }

  async function handleResetPassword(userId) {
    const u = state.profiles.find((p) => p.id === userId);
    const ok = await showConfirm(`${u?.name || ''} 님의 비밀번호를 '000000'으로 초기화하고 다음 로그인 시 비밀번호 변경을 강제하시겠습니까?`, '비밀번호 초기화');
    if (!ok) return;

    try {
      await callManageUsersEdge({
        action: 'reset_password',
        user_id: userId,
        new_password: '000000',
        must_change_password: true,
      });
      showToast(`${u?.name || ''} 님의 비밀번호가 000000으로 초기화되었습니다.`, 'success');
      await loadUsersTab();
    } catch (err) {
      showToast('초기화 실패: ' + err.message, 'error', 4800);
    }
  }

  async function handleDeleteUser(userId) {
    const u = state.profiles.find((p) => p.id === userId);
    const ok = await showConfirm(
      `${u?.name || ''} (${u?.email || ''}) 계정을 영구 삭제하시겠습니까?\n소속 정보 및 해당 사용자가 작성한 MBO 시트도 함께 삭제됩니다.`,
      '계정 삭제 확인',
    );
    if (!ok) return;

    try {
      await callManageUsersEdge({
        action: 'delete_user',
        user_id: userId,
      });
      showToast('계정이 삭제되었습니다.', 'success');
      await loadUsersTab();
    } catch (err) {
      showToast('계정 삭제 실패: ' + err.message, 'error', 5000);
    }
  }

  function openMembershipModal(userId) {
    const u = state.profiles.find((p) => p.id === userId);
    if (!u) return;
    state.memEditUserId = userId;
    state.memDraftRows = state.memberships
      .filter((m) => m.user_id === userId)
      .map((m) => ({ team_id: m.team_id, role: m.role, is_primary: m.is_primary }));

    document.getElementById('mem-modal-title').textContent = `${u.name} (${u.email}) 소속·권한 설정`;
    renderMembershipModalBody(u);
    document.getElementById('membership-modal-backdrop').classList.remove('hidden');
  }

  function closeMembershipModal() {
    document.getElementById('membership-modal-backdrop').classList.add('hidden');
    state.memEditUserId = null;
  }

  function renderMembershipModalBody(user) {
    const bodyEl = document.getElementById('mem-modal-body');
    const rowsHtml = state.memDraftRows
      .map((m, idx) => {
        const teamOpts = state.teams
          .map((t) => `<option value="${t.id}" ${t.id === m.team_id ? 'selected' : ''}>${escapeHtml(t.name)}</option>`)
          .join('');
        return `
          <tr>
            <td><select class="form-control" data-mem-team="${idx}">${teamOpts}</select></td>
            <td>
              <select class="form-control" data-mem-role="${idx}">
                <option value="member" ${m.role === 'member' ? 'selected' : ''}>팀원</option>
                <option value="leader" ${m.role === 'leader' ? 'selected' : ''}>팀장</option>
              </select>
            </td>
            <td class="center">
              <input type="radio" name="mem-primary-radio" data-mem-primary="${idx}" ${m.is_primary ? 'checked' : ''}>
            </td>
            <td class="center">
              <button type="button" class="btn btn-outline-danger btn-sm" data-mem-del="${idx}">제거</button>
            </td>
          </tr>
        `;
      })
      .join('');

    bodyEl.innerHTML = `
      <div class="card" style="margin-bottom:14px;padding:12px 16px;">
        <div style="display:flex;gap:20px;align-items:center;flex-wrap:wrap;">
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
            <input type="checkbox" id="mem-flag-admin" ${user.is_admin ? 'checked' : ''}> 시스템 관리자(is_admin)
          </label>
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
            <input type="checkbox" id="mem-flag-ceo" ${user.is_ceo ? 'checked' : ''}> 대표이사(is_ceo)
          </label>
        </div>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <strong>소속 팀 목록 (겸직 가능)</strong>
        <button type="button" class="btn btn-primary btn-sm" id="mem-add-row">+ 팀 소속 추가</button>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>팀명</th>
              <th>역할</th>
              <th class="center">주 소속 (is_primary)</th>
              <th class="center">삭제</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml || '<tr><td colspan="4" class="center" style="color:#64748b;">배정된 팀 소속이 없습니다.</td></tr>'}
          </tbody>
        </table>
      </div>
    `;

    bodyEl.querySelector('#mem-add-row').addEventListener('click', () => {
      if (state.teams.length === 0) return;
      state.memDraftRows.push({
        team_id: state.teams[0].id,
        role: 'member',
        is_primary: state.memDraftRows.length === 0,
      });
      renderMembershipModalBody({
        ...user,
        is_admin: bodyEl.querySelector('#mem-flag-admin').checked,
        is_ceo: bodyEl.querySelector('#mem-flag-ceo').checked,
      });
    });

    bodyEl.querySelectorAll('[data-mem-team]').forEach((sel) => {
      sel.addEventListener('change', () => {
        state.memDraftRows[Number(sel.getAttribute('data-mem-team'))].team_id = sel.value;
      });
    });

    bodyEl.querySelectorAll('[data-mem-role]').forEach((sel) => {
      sel.addEventListener('change', () => {
        state.memDraftRows[Number(sel.getAttribute('data-mem-role'))].role = sel.value;
      });
    });

    bodyEl.querySelectorAll('[data-mem-primary]').forEach((rad) => {
      rad.addEventListener('change', () => {
        const idx = Number(rad.getAttribute('data-mem-primary'));
        state.memDraftRows.forEach((r, i) => {
          r.is_primary = i === idx;
        });
      });
    });

    bodyEl.querySelectorAll('[data-mem-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-mem-del'));
        state.memDraftRows.splice(idx, 1);
        if (state.memDraftRows.length > 0 && !state.memDraftRows.some((r) => r.is_primary)) {
          state.memDraftRows[0].is_primary = true;
        }
        renderMembershipModalBody({
          ...user,
          is_admin: bodyEl.querySelector('#mem-flag-admin').checked,
          is_ceo: bodyEl.querySelector('#mem-flag-ceo').checked,
        });
      });
    });
  }

  async function saveMembershipChanges() {
    const userId = state.memEditUserId;
    const isAdmin = document.getElementById('mem-flag-admin').checked;
    const isCeo = document.getElementById('mem-flag-ceo').checked;

    const teamIds = state.memDraftRows.map((r) => r.team_id);
    if (new Set(teamIds).size !== teamIds.length) {
      showToast('동일한 팀을 중복으로 소속 등록할 수 없습니다.', 'error');
      return;
    }
    if (state.memDraftRows.length > 0 && state.memDraftRows.filter((r) => r.is_primary).length !== 1) {
      showToast('소속 팀이 있는 경우 주 소속(is_primary)을 정확히 1개 선택해야 합니다.', 'error');
      return;
    }

    try {
      const { error: pErr } = await sb
        .from('profiles')
        .update({ is_admin: isAdmin, is_ceo: isCeo })
        .eq('id', userId);
      if (pErr) throw pErr;

      const { error: dErr } = await sb.from('team_memberships').delete().eq('user_id', userId);
      if (dErr) throw dErr;

      if (state.memDraftRows.length > 0) {
        const rows = state.memDraftRows.map((r) => ({
          user_id: userId,
          team_id: r.team_id,
          role: r.role,
          is_primary: r.is_primary,
        }));
        const { error: iErr } = await sb.from('team_memberships').insert(rows);
        if (iErr) throw iErr;

        // 팀원 소속 추가 시 개인 MBO 시트가 없으면 자동 생성
        for (const r of rows) {
          if (r.role === 'member') {
            const exists = state.sheets.some(
              (s) => s.scope === 'personal' && s.team_id === r.team_id && s.owner_id === userId,
            );
            if (!exists) {
              const leader = state.memberships.find((m) => m.team_id === r.team_id && m.role === 'leader');
              await sb.from('mbo_sheets').insert({
                eval_year: EVAL_YEAR,
                team_id: r.team_id,
                scope: 'personal',
                owner_id: userId,
                evaluator_id: leader?.user_id || state.ctx.profile.id,
                status: 'draft',
              });
            }
          }
        }
      }

      showToast('소속 팀 및 권한 설정이 저장되었습니다.', 'success');
      closeMembershipModal();
      await loadUsersTab();
    } catch (err) {
      showToast('저장 실패: ' + err.message, 'error', 4800);
    }
  }

  function renderMatchingTable() {
    const teamsMap = new Map(state.teams.map((t) => [t.id, t]));
    const profMap = new Map(state.profiles.map((p) => [p.id, p]));
    const sortedSheets = state.sheets
      .slice()
      .sort((a, b) => {
        const sa = teamsMap.get(a.team_id)?.sort_order ?? 99;
        const sbSort = teamsMap.get(b.team_id)?.sort_order ?? 99;
        if (sa !== sbSort) return sa - sbSort;
        if (a.scope !== b.scope) return a.scope === 'team' ? -1 : 1;
        return (profMap.get(a.owner_id)?.name || '').localeCompare(profMap.get(b.owner_id)?.name || '', 'ko');
      });

    const tbody = document.getElementById('admin-matching-tbody');
    tbody.innerHTML = sortedSheets
      .map((s) => {
        const team = teamsMap.get(s.team_id);
        const owner = profMap.get(s.owner_id);
        const curEval = profMap.get(s.evaluator_id);
        const options = state.profiles
          .map(
            (p) =>
              `<option value="${p.id}" ${p.id === s.evaluator_id ? 'selected' : ''}>${escapeHtml(p.name)} (${escapeHtml(p.email)})</option>`,
          )
          .join('');

        return `
          <tr>
            <td><strong>${escapeHtml(team?.name || '')}</strong></td>
            <td>${s.scope === 'team' ? '<span class="badge badge-primary">팀 시트</span>' : '<span class="badge badge-draft">개인 시트</span>'}</td>
            <td>${escapeHtml(owner?.name || '')}</td>
            <td><strong>${escapeHtml(curEval?.name || '')}</strong></td>
            <td><select class="form-control" data-match-select="${s.id}">${options}</select></td>
            <td><button type="button" class="btn btn-primary btn-sm" data-match-save="${s.id}">매칭 변경</button></td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('[data-match-save]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const sheetId = btn.getAttribute('data-match-save');
        const newEvalId = tbody.querySelector(`[data-match-select="${sheetId}"]`).value;
        const { error } = await sb
          .from('mbo_sheets')
          .update({ evaluator_id: newEvalId })
          .eq('id', sheetId);
        if (error) {
          showToast('평가자 매칭 변경 실패: ' + error.message, 'error');
          return;
        }
        showToast('평가자 매칭이 변경되었습니다.', 'success');
        await loadUsersTab();
      });
    });
  }

  // ==========================================================================
  // 탭 4: 감사 로그
  // ==========================================================================
  async function loadAuditTab() {
    const actionFilter = document.getElementById('audit-action-filter').value;
    let query = sb
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);

    if (actionFilter !== 'all') {
      query = query.eq('action', actionFilter);
    }

    const { data, error } = await query;
    if (error) {
      showToast('감사 로그 조회 실패: ' + error.message, 'error');
      return;
    }

    state.auditLogs = data || [];
    const tbody = document.getElementById('admin-audit-tbody');
    const profMap = new Map(state.profiles.map((p) => [p.id, p]));

    tbody.innerHTML = state.auditLogs.length === 0
      ? '<tr><td colspan="6" class="center" style="padding:20px;color:#64748b;">조회된 감사 로그가 없습니다.</td></tr>'
      : state.auditLogs
          .map((log, idx) => {
            const targetName = log.target_user_id ? profMap.get(log.target_user_id)?.name || log.target_user_id : '-';
            return `
              <tr>
                <td style="white-space:nowrap;">${formatDateTime(log.created_at)}</td>
                <td>${escapeHtml(log.actor_name || '')} <span style="color:#64748b;font-size:12px;">(${escapeHtml(log.actor_email || '')})</span></td>
                <td><span class="badge badge-primary">${escapeHtml(log.action)}</span></td>
                <td><code>${escapeHtml(log.table_name)}</code></td>
                <td>${escapeHtml(targetName)}</td>
                <td><button type="button" class="btn btn-outline btn-sm" data-audit-idx="${idx}">변경 전후 보기</button></td>
              </tr>
            `;
          })
          .join('');

    tbody.querySelectorAll('[data-audit-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const log = state.auditLogs[Number(btn.getAttribute('data-audit-idx'))];
        document.getElementById('audit-detail-title').textContent = `${log.action} · ${log.table_name}`;
        document.getElementById('audit-detail-body').innerHTML = `
          <div style="display:grid;gap:12px;">
            <div><strong>상세 정보 (details):</strong><pre class="json-view">${escapeHtml(JSON.stringify(log.details, null, 2))}</pre></div>
            <div><strong>변경 전 (old_data):</strong><pre class="json-view">${escapeHtml(JSON.stringify(log.old_data, null, 2))}</pre></div>
            <div><strong>변경 후 (new_data):</strong><pre class="json-view">${escapeHtml(JSON.stringify(log.new_data, null, 2))}</pre></div>
          </div>
        `;
        document.getElementById('audit-detail-backdrop').classList.remove('hidden');
      });
    });
  }

  window.addEventListener('DOMContentLoaded', initAdminPage);
})();
