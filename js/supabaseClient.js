// ============================================================================
// 2026년 에이치엘비셀 온라인 MBO 인사평가 시스템
// js/supabaseClient.js
// ============================================================================

(function () {
  'use strict';

  const SUPABASE_URL = 'https://sglwzqcdvwhbecrhmaax.supabase.co';
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_3ywOXNnH4xGVGT8pUs_2cA_NSf1O0kM';

  // 달성도 입력 상한 (기본 1.00 = 100%). DB get_max_achievement_rate()와 동기화 가능.
  const DEFAULT_MAX_ACHIEVEMENT_RATE = 1.00;
  const EVAL_YEAR = 2026;

  if (!window.supabase || typeof window.supabase.createClient !== 'function') {
    console.error('Supabase JS v2 SDK가 로드되지 않았습니다.');
  }

  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  });

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function round2(n) {
    return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  }

  function round4(n) {
    return Math.round((Number(n) + Number.EPSILON) * 10000) / 10000;
  }

  function formatScore(val) {
    if (val === null || val === undefined || val === '') return '-';
    const num = Number(val);
    if (Number.isNaN(num)) return '-';
    return num.toFixed(2);
  }

  function formatPercent(weightDecimal) {
    if (weightDecimal === null || weightDecimal === undefined || weightDecimal === '') return '-';
    const num = Number(weightDecimal);
    if (Number.isNaN(num)) return '-';
    return `${round2(num * 100)}%`;
  }

  function formatDateTime(iso) {
    if (!iso) return '-';
    try {
      const d = new Date(iso);
      return d.toLocaleString('ko-KR', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  }

  function sheetStatusBadge(status, hasRejection = false) {
    if (status === 'submitted') {
      return '<span class="badge badge-submitted">제출완료</span>';
    }
    if (hasRejection) {
      return '<span class="badge badge-rejected">반려됨(작성중)</span>';
    }
    return '<span class="badge badge-draft">작성중</span>';
  }

  function evalStatusBadge(evalStatus) {
    if (evalStatus === 'submitted') {
      return '<span class="badge badge-submitted">평가완료</span>';
    }
    if (evalStatus === 'draft') {
      return '<span class="badge badge-evaluating">평가중(임시저장)</span>';
    }
    return '<span class="badge badge-draft">미평가</span>';
  }

  function ensureToastContainer() {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    return container;
  }

  function showToast(message, type = 'info', durationMs = 3400) {
    const container = ensureToastContainer();
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, durationMs);
  }

  function showConfirm(message, title = '확인') {
    return new Promise((resolve) => {
      const backdrop = document.createElement('div');
      backdrop.className = 'modal-backdrop';
      backdrop.style.zIndex = '250';
      backdrop.innerHTML = `
        <div class="modal-dialog" style="max-width:420px;">
          <div class="modal-header">
            <h3 class="modal-title">${escapeHtml(title)}</h3>
          </div>
          <div class="modal-body">
            <p style="margin:0; font-size:14px; white-space:pre-line;">${escapeHtml(message)}</p>
          </div>
          <div class="modal-footer" style="justify-content:flex-end;">
            <button type="button" class="btn btn-outline" data-act="cancel">취소</button>
            <button type="button" class="btn btn-primary" data-act="ok">확인</button>
          </div>
        </div>
      `;
      document.body.appendChild(backdrop);

      const close = (val) => {
        backdrop.remove();
        resolve(val);
      };
      backdrop.querySelector('[data-act="cancel"]').addEventListener('click', () => close(false));
      backdrop.querySelector('[data-act="ok"]').addEventListener('click', () => close(true));
    });
  }

  function downloadCsv(filename, headers, rows) {
    const escapeCell = (val) => {
      const s = String(val ?? '');
      if (/[",\n\r]/.test(s)) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };
    const csvContent = [
      headers.map(escapeCell).join(','),
      ...rows.map((row) => row.map(escapeCell).join(',')),
    ].join('\r\n');

    // Excel 한글 깨짐 방지를 위한 UTF-8 BOM 추가
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function downloadExcelHtml(filename, title, headers, rows) {
    const ths = headers.map((h) => `<th style="background:#0f2942;color:#fff;padding:6px 10px;border:1px solid #cbd5e1;">${escapeHtml(h)}</th>`).join('');
    const trs = rows
      .map(
        (r) =>
          `<tr>${r
            .map((c) => `<td style="padding:5px 8px;border:1px solid #cbd5e1;mso-number-format:'\\@';">${escapeHtml(c)}</td>`)
            .join('')}</tr>`,
      )
      .join('');
    const html = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">
      <head><meta charset="UTF-8"><title>${escapeHtml(title)}</title></head>
      <body>
        <table>
          <thead><tr>${ths}</tr></thead>
          <tbody>${trs}</tbody>
        </table>
      </body></html>
    `;
    const blob = new Blob(['\uFEFF' + html], { type: 'application/vnd.ms-excel;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function fetchMaxAchievementRate() {
    try {
      const { data, error } = await sb.rpc('get_max_achievement_rate');
      if (!error && data !== null && data !== undefined) {
        return Number(data);
      }
    } catch {
      // 기본값 사용
    }
    return DEFAULT_MAX_ACHIEVEMENT_RATE;
  }

  window.MBO = {
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY,
    DEFAULT_MAX_ACHIEVEMENT_RATE,
    EVAL_YEAR,
    sb,
    escapeHtml,
    round2,
    round4,
    formatScore,
    formatPercent,
    formatDateTime,
    sheetStatusBadge,
    evalStatusBadge,
    showToast,
    showConfirm,
    downloadCsv,
    downloadExcelHtml,
    fetchMaxAchievementRate,
  };
})();
