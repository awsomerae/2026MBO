/**
 * 2026년 에이치엘비셀 온라인 MBO 인사평가 시스템
 * scripts/seed_users.mjs
 *
 * 16명 고유 계정(auth.users + public.profiles) 초기 생성 스크립트 (Node.js 18+ 무의존성 실행 가능)
 *
 * 사용법 (PowerShell):
 *   $env:SUPABASE_URL="https://sglwzqcdvwhbecrhmaax.supabase.co"
 *   $env:SUPABASE_SERVICE_ROLE_KEY="<Supabase Service Role Key>"
 *   $env:ADMIN_INITIAL_PASSWORD="rhksflwkfh"   # (선택: 기본값 rhksflwkfh)
 *   $env:MOON_SOYOON_EMAIL="symoon@hlbcell.co.kr"   # (선택: 기본값 symoon@hlbcell.co.kr)
 *   node scripts/seed_users.mjs
 */

const SUPABASE_URL = (process.env.SUPABASE_URL || 'https://sglwzqcdvwhbecrhmaax.supabase.co').replace(/\/+$/, '');
const SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

// [보안/정제 규칙 적용]
// - 기초 시트 2행 관리자 구 비밀번호(rhksflwk) 제거 -> 확정 관리자 비밀번호(rhksflwkfh) 적용 (환경변수로 재지정 가능)
// - 기초 시트 18행 문소윤 중복 이메일(eyha@hlbcell.co.kr) -> 실제 이메일(symoon@hlbcell.co.kr)로 분리
const ADMIN_INITIAL_PASSWORD = process.env.ADMIN_INITIAL_PASSWORD || 'rhksflwkfh';
const MOON_SOYOON_EMAIL = (process.env.MOON_SOYOON_EMAIL || 'symoon@hlbcell.co.kr').trim().toLowerCase();
const DEFAULT_USER_PASSWORD = '000000';

const SEED_USERS = [
  // 대표이사 (1명)
  {
    name: '이지환',
    email: 'daniel.rhee@hlbcell.co.kr',
    password: DEFAULT_USER_PASSWORD,
    is_ceo: true,
    is_admin: false,
    must_change_password: true,
    note: '대표이사 (전사 6개 팀 시트 평가자)',
  },
  // 팀장 (4명 - 정래호는 경영기획팀 주 소속 + 업스트림팀/다운스트림팀 겸직)
  {
    name: '정래호',
    email: 'rhjeong@hlbcell.co.kr',
    password: ADMIN_INITIAL_PASSWORD,
    is_ceo: false,
    is_admin: true,
    must_change_password: false,
    note: '경영기획팀(주·관리자), 업스트림팀(겸직), 다운스트림팀(겸직) 팀장',
  },
  {
    name: '정종갑',
    email: 'jgjung@hlbcell.co.kr',
    password: DEFAULT_USER_PASSWORD,
    is_ceo: false,
    is_admin: false,
    must_change_password: true,
    note: '기초연구팀 팀장',
  },
  {
    name: '이종은',
    email: 'jelee@hlbcell.co.kr',
    password: DEFAULT_USER_PASSWORD,
    is_ceo: false,
    is_admin: false,
    must_change_password: true,
    note: 'QRA팀 팀장',
  },
  {
    name: '하은영',
    email: 'eyha@hlbcell.co.kr',
    password: DEFAULT_USER_PASSWORD,
    is_ceo: false,
    is_admin: false,
    must_change_password: true,
    note: 'QC팀 팀장',
  },
  // 팀원 (11명)
  {
    name: '박영원',
    email: 'ywpark@hlbcell.co.kr',
    password: DEFAULT_USER_PASSWORD,
    is_ceo: false,
    is_admin: false,
    must_change_password: true,
    note: '경영기획팀 팀원',
  },
  {
    name: '진영범',
    email: 'young-beom.jin@hlbcell.co.kr',
    password: DEFAULT_USER_PASSWORD,
    is_ceo: false,
    is_admin: false,
    must_change_password: true,
    note: '경영기획팀 팀원',
  },
  {
    name: '장현준',
    email: 'hyun-jun.jang@hlbcell.co.kr',
    password: DEFAULT_USER_PASSWORD,
    is_ceo: false,
    is_admin: false,
    must_change_password: true,
    note: '업스트림팀 팀원',
  },
  {
    name: '조예린',
    email: 'yljo@hlbcell.co.kr',
    password: DEFAULT_USER_PASSWORD,
    is_ceo: false,
    is_admin: false,
    must_change_password: true,
    note: '업스트림팀 팀원',
  },
  {
    name: '정소원',
    email: 'swjung@hlbcell.co.kr',
    password: DEFAULT_USER_PASSWORD,
    is_ceo: false,
    is_admin: false,
    must_change_password: true,
    note: '업스트림팀 팀원',
  },
  {
    name: '이세훈',
    email: 'sehoonlee@hlbcell.co.kr',
    password: DEFAULT_USER_PASSWORD,
    is_ceo: false,
    is_admin: false,
    must_change_password: true,
    note: '다운스트림팀 팀원',
  },
  {
    name: '김영하',
    email: 'yhkim0824@hlbcell.co.kr',
    password: DEFAULT_USER_PASSWORD,
    is_ceo: false,
    is_admin: false,
    must_change_password: true,
    note: '다운스트림팀 팀원',
  },
  {
    name: '김정준',
    email: 'jjunkim@hlbcell.co.kr',
    password: DEFAULT_USER_PASSWORD,
    is_ceo: false,
    is_admin: false,
    must_change_password: true,
    note: '기초연구팀 팀원',
  },
  {
    name: '이지혜',
    email: 'jihyelee@hlbcell.co.kr',
    password: DEFAULT_USER_PASSWORD,
    is_ceo: false,
    is_admin: false,
    must_change_password: true,
    note: 'QRA팀 팀원',
  },
  {
    name: '김민경',
    email: 'minkyung.kim@hlbcell.co.kr',
    password: DEFAULT_USER_PASSWORD,
    is_ceo: false,
    is_admin: false,
    must_change_password: true,
    note: 'QC팀 팀원',
  },
  {
    name: '문소윤',
    email: MOON_SOYOON_EMAIL,
    password: DEFAULT_USER_PASSWORD,
    is_ceo: false,
    is_admin: false,
    must_change_password: true,
    note: 'QC팀 팀원',
  },
];

function validateConfig() {
  const errors = [];
  if (!SERVICE_ROLE_KEY) {
    errors.push('SUPABASE_SERVICE_ROLE_KEY 환경변수가 비어 있습니다.');
  } else if (SERVICE_ROLE_KEY.startsWith('sb_publishable_')) {
    errors.push('Publishable Key(sb_publishable_...)가 입력되었습니다. Supabase Project Settings → API Keys에서 Secret Key(sb_secret_...) 또는 Legacy service_role 키(eyJ...)를 입력해 주세요.');
  } else if (/여기에_|[<>]/.test(SERVICE_ROLE_KEY) || !/^[\x21-\x7E]+$/.test(SERVICE_ROLE_KEY)) {
    errors.push('SUPABASE_SERVICE_ROLE_KEY에 예시 문구 또는 잘못된 문자가 포함되어 있습니다. 실제 Secret/service_role 키를 입력해 주세요.');
  }
  if (!ADMIN_INITIAL_PASSWORD || ADMIN_INITIAL_PASSWORD === '[관리자_신규_비밀번호]' || ADMIN_INITIAL_PASSWORD.length < 6) {
    errors.push('ADMIN_INITIAL_PASSWORD 환경변수를 6자 이상의 실제 관리자 비밀번호로 지정해 주세요.');
  }
  if (!MOON_SOYOON_EMAIL || MOON_SOYOON_EMAIL === '[문소윤_실제_이메일_입력]'.toLowerCase() || !MOON_SOYOON_EMAIL.includes('@') || /[\[\]\s]/.test(MOON_SOYOON_EMAIL)) {
    errors.push('MOON_SOYOON_EMAIL 환경변수를 대괄호 없는 문소윤 님의 실제 이메일로 지정해 주세요.');
  }
  if (MOON_SOYOON_EMAIL === 'eyha@hlbcell.co.kr') {
    errors.push('문소윤 님의 이메일이 하은영 팀장(eyha@hlbcell.co.kr)과 중복됩니다. 실제 이메일을 입력해 주세요.');
  }

  const emails = SEED_USERS.map((u) => u.email.toLowerCase());
  const dupes = emails.filter((e, i) => emails.indexOf(e) !== i);
  if (dupes.length > 0) {
    errors.push(`중복된 이메일이 있습니다: ${dupes.join(', ')}`);
  }

  if (errors.length > 0) {
    console.error('\n[설정 오류] 아래 항목을 확인 후 다시 실행하세요:');
    for (const err of errors) console.error(' -', err);
    process.exitCode = 1;
    return false;
  }
  return true;
}

function buildAuthHeaders(extraHeaders = {}) {
  const headers = {
    apikey: SERVICE_ROLE_KEY,
    'Content-Type': 'application/json',
    ...extraHeaders,
  };
  // 신형 Secret Key(sb_secret_...)는 JWT가 아니므로 Authorization: Bearer 로 보내지 않고 apikey 헤더만 사용합니다.
  // 구형 JWT service_role 키(eyJ...)는 Authorization: Bearer 도 함께 전송합니다.
  if (!SERVICE_ROLE_KEY.startsWith('sb_secret_')) {
    headers.Authorization = `Bearer ${SERVICE_ROLE_KEY}`;
  }
  return headers;
}

async function apiFetch(path, options = {}) {
  const res = await fetch(`${SUPABASE_URL}${path}`, {
    ...options,
    headers: buildAuthHeaders(options.headers || {}),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { ok: res.ok, status: res.status, data };
}

async function listAllAuthUsers() {
  const map = new Map();
  let page = 1;
  while (true) {
    const res = await apiFetch(`/auth/v1/admin/users?page=${page}&per_page=200`);
    if (!res.ok) {
      const keyPrefix = SERVICE_ROLE_KEY.slice(0, 12) + '...';
      const hint = res.status === 401
        ? `\n   [확인] 현재 키 접두사(${keyPrefix})가 올바른 Secret Key(sb_secret_...) 또는 Legacy service_role(eyJ...) 키인지 확인해 주세요.`
        : '';
      throw new Error(`기존 사용자 목록 조회 실패 (${res.status}): ${JSON.stringify(res.data)}${hint}`);
    }
    const users = res.data?.users || [];
    for (const u of users) {
      if (u.email) map.set(u.email.toLowerCase(), u);
    }
    if (users.length < 200) break;
    page += 1;
  }
  return map;
}

async function main() {
  if (!validateConfig()) return;
  console.log(`대상 Supabase 프로젝트: ${SUPABASE_URL}`);
  console.log(`총 ${SEED_USERS.length}명 계정 생성/동기화를 시작합니다...\n`);

  const existingByEmail = await listAllAuthUsers();
  let createdCount = 0;
  let updatedCount = 0;

  for (const user of SEED_USERS) {
    const email = user.email.toLowerCase();
    let authUser = existingByEmail.get(email);

    if (!authUser) {
      const createRes = await apiFetch('/auth/v1/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          email,
          password: user.password,
          email_confirm: true,
          user_metadata: { name: user.name },
        }),
      });
      if (!createRes.ok) {
        throw new Error(`Auth 계정 생성 실패 [${user.name} / ${email}]: ${createRes.status} ${JSON.stringify(createRes.data)}`);
      }
      authUser = createRes.data?.user || createRes.data;
      createdCount += 1;
      console.log(`[생성] ${user.name} (${email}) -> ${authUser.id}`);
    } else {
      updatedCount += 1;
      console.log(`[기존] ${user.name} (${email}) -> ${authUser.id}`);
    }

    const profileRes = await apiFetch('/rest/v1/profiles?on_conflict=id', {
      method: 'POST',
      headers: {
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify({
        id: authUser.id,
        email,
        name: user.name,
        is_ceo: user.is_ceo,
        is_admin: user.is_admin,
        must_change_password: user.must_change_password,
      }),
    });

    if (!profileRes.ok) {
      throw new Error(`profiles 업서트 실패 [${user.name}]: ${profileRes.status} ${JSON.stringify(profileRes.data)}`);
    }
  }

  console.log(`\n완료: 신규 생성 ${createdCount}명, 기존 동기화 ${updatedCount}명 (총 ${SEED_USERS.length}명)`);
  console.log('다음 단계: Supabase SQL Editor에서 sql/02_seed_data.sql 의 v_moon_email 을 설정 후 실행하세요.');
}

main().catch((err) => {
  console.error('\n[실패]', err.message || err);
  process.exitCode = 1;
});
