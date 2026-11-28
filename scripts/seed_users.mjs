/**
 * 2026년 에이치엘비셀 온라인 MBO 인사평가 시스템
 * scripts/seed_users.mjs
 *
 * 16명 고유 계정(auth.users + public.profiles) 초기 생성 스크립트 (Node.js 18+ 무의존성 실행 가능)
 *
 * 사용법 (PowerShell):
 *   $env:SUPABASE_URL="https://sglwzqcdvwhbecrhmaax.supabase.co"
 *   $env:SUPABASE_SERVICE_ROLE_KEY="<Supabase Service Role Key>"
 *   $env:ADMIN_INITIAL_PASSWORD="<관리자 정래호 초기 비밀번호>"
 *   $env:MOON_SOYOON_EMAIL="<문소윤 실제 이메일>"
 *   node scripts/seed_users.mjs
 */

const SUPABASE_URL = (process.env.SUPABASE_URL || 'https://sglwzqcdvwhbecrhmaax.supabase.co').replace(/\/+$/, '');
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

// [보안/정제 규칙 적용]
// - 기초 시트 2행 관리자 구 비밀번호(rhksflwk) 제거 -> [관리자_신규_비밀번호] 변수화
// - 기초 시트 18행 문소윤 중복 이메일(eyha@hlbcell.co.kr) -> [문소윤_실제_이메일_입력] 플레이스홀더 분리
const ADMIN_INITIAL_PASSWORD = process.env.ADMIN_INITIAL_PASSWORD || '[관리자_신규_비밀번호]';
const MOON_SOYOON_EMAIL = (process.env.MOON_SOYOON_EMAIL || '[문소윤_실제_이메일_입력]').trim().toLowerCase();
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
  }
  if (!ADMIN_INITIAL_PASSWORD || ADMIN_INITIAL_PASSWORD === '[관리자_신규_비밀번호]' || ADMIN_INITIAL_PASSWORD.length < 6) {
    errors.push('ADMIN_INITIAL_PASSWORD 환경변수를 6자 이상의 실제 관리자 비밀번호로 지정해 주세요.');
  }
  if (!MOON_SOYOON_EMAIL || MOON_SOYOON_EMAIL === '[문소윤_실제_이메일_입력]'.toLowerCase() || !MOON_SOYOON_EMAIL.includes('@')) {
    errors.push('MOON_SOYOON_EMAIL 환경변수를 문소윤 님의 실제 이메일로 지정해 주세요.');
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
    process.exit(1);
  }
}

async function apiFetch(path, options = {}) {
  const res = await fetch(`${SUPABASE_URL}${path}`, {
    ...options,
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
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
      throw new Error(`기존 사용자 목록 조회 실패 (${res.status}): ${JSON.stringify(res.data)}`);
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
  validateConfig();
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
  process.exit(1);
});
