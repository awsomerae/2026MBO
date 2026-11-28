# 2026년 에이치엘비셀 온라인 MBO 인사평가 시스템

순수 HTML / CSS / Vanilla JS(`@supabase/supabase-js` v2 CDN)와 Supabase(Auth, PostgreSQL RLS, Edge Functions)를 기반으로 구축된 **2026년 에이치엘비셀 온라인 MBO 인사평가 시스템**입니다.

---

## 1. 파일 구조

```text
2026 MBO/
├── index.html                           # 로그인 페이지 및 최초 로그인 강제 비밀번호 변경 모달
├── dashboard.html                       # 직원/팀장/대표이사 대시보드 (풀스크린 94vw×92vh 시트)
├── admin.html                           # 관리자 전용 콘솔 (점수 집계, 수정/잠금해제, 계정·매칭, 감사로그)
├── css/
│   └── styles.css                       # 통합 스타일시트
├── js/
│   ├── supabaseClient.js                # Supabase 연결, 상수, 공통 유틸(CSV/XLS 내보내기 등)
│   ├── auth.js                          # 세션 검사, must_change_password 강제 차단, 비밀번호 변경
│   ├── dashboard.js                     # 내 MBO 작성, 팀원 읽기전용 조회, 평가자 채점/반려/제출
│   └── admin.js                         # 관리자 4개 탭 로직 및 Edge Function 호출
├── sql/
│   ├── 01_schema_and_rls.sql            # 7개 테이블, 뷰 2종, 트리거, RPC, Deny-by-default RLS
│   └── 02_seed_data.sql                 # 정제된 6개 팀 · 17개 소속 · 17개 시트(93개 항목) 시드
├── scripts/
│   └── seed_users.mjs                   # 16명 계정 초기 생성(auth.users + profiles) 스크립트
├── supabase/
│   └── functions/
│       └── manage-users/
│           └── index.ts                 # 관리자 JWT 검증 기반 계정 생성/삭제/비번초기화 Edge Function
└── README.md                            # 구축 및 배포 가이드
```

---

## 2. Supabase 초기 설정 및 배포 순서

### Step 1. Supabase Authentication 설정 (중요)

Supabase 대시보드 → **Authentication** 메뉴에서 아래 항목을 먼저 확인합니다.

1. **Providers → Email:**
   - **Enable Email provider**: ON
   - **Confirm email** (이메일 인증): **OFF** 권장 (사내 일괄 발급 계정 및 관리자 생성 계정의 즉시 로그인을 위함. `seed_users.mjs`와 `manage-users`에서도 `email_confirm: true`로 생성하므로 즉시 로그인 가능합니다.)
   - **Minimum password length**: `6` 이상 (일반 계정 초기 비밀번호 `000000`이 6자리이므로 6자리로 유지하고, 영문/숫자/특수문자 강제 복잡도 옵션이 켜져 있다면 초기 로그인/비번초기화를 위해 꺼 두세요.)
2. **URL Configuration:**
   - **Site URL**: 정적 웹사이트를 배포할 URL (예: `https://mbo.hlbcell.co.kr` 또는 로컬 테스트 시 `http://localhost:5500`)

---

### Step 2. 데이터베이스 스키마 및 RLS 적용 (`sql/01_schema_and_rls.sql`)

1. Supabase 대시보드 → **SQL Editor** → **New query**로 이동합니다.
2. [`sql/01_schema_and_rls.sql`](sql/01_schema_and_rls.sql) 전체 내용을 복사하여 실행(**Run**)합니다.
3. 생성 내역 확인:
   - 테이블 7종 (`profiles`, `teams`, `team_memberships`, `mbo_sheets`, `mbo_items`, `mbo_evaluations`, `audit_logs`) — 모두 `ENABLE ROW LEVEL SECURITY` 적용
   - 뷰 2종 (`v_team_scores`, `v_final_scores`) — `WITH (security_invoker = true)` 적용
   - 트리거 (점수 자동 계산 강제, 가중치 합계 검증, `submitted` 수정 잠금, `profiles` 권한 상승 차단, `audit_logs` 자동 기록)
   - RPC (`reject_mbo_sheet`, `admin_unlock_sheet`, `admin_log_eval_view`, `get_max_achievement_rate`)

---

### Step 3. 초기 16명 계정 생성 (`scripts/seed_users.mjs`)

> **보안 주의:** `SUPABASE_SERVICE_ROLE_KEY`는 절대 HTML/JS 프론트엔드 파일에 넣지 마세요. 로컬 터미널 환경변수로만 전달합니다.

1. Supabase 대시보드 → **Project Settings → API Keys**에서 **`service_role`** 키(또는 Secret key)를 확인합니다.
2. Node.js 18 이상(현재 환경 Node v24 설치 확인)에서 아래처럼 실행합니다.
   - `ADMIN_INITIAL_PASSWORD`: 관리자 정래호 님 초기 비밀번호 (기본값 `rhksflwkfh` 반영 완료, 엑셀 구 비밀번호 `rhksflwk` 폐기)
   - `MOON_SOYOON_EMAIL`: QC팀 문소윤 님 실제 이메일 (기본값 `symoon@hlbcell.co.kr` 반영 완료)

```powershell
# PowerShell 실행 예시 (SQL Editor가 아닌 PC 터미널에서 실행)
$env:SUPABASE_URL="https://sglwzqcdvwhbecrhmaax.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY="여기에_service_role_키_입력"
$env:ADMIN_INITIAL_PASSWORD="rhksflwkfh"
$env:MOON_SOYOON_EMAIL="symoon@hlbcell.co.kr"

node scripts/seed_users.mjs
```

- 스크립트는 16명 계정(대표이사 1, 팀장 4, 팀원 11)을 `auth.users` 및 `profiles`에 생성·동기화합니다.
- 일반 신규 계정 15명은 초기 비밀번호 `000000`, `must_change_password = true`로 생성됩니다.

---

### Step 4. 2026년 MBO 초기 데이터 적재 (`sql/02_seed_data.sql`)

1. [`sql/02_seed_data.sql`](sql/02_seed_data.sql) 23번째 줄의 `v_moon_email`이 `'symoon@hlbcell.co.kr'`로 설정되어 있는지 확인합니다.
   ```sql
   v_moon_email text := 'symoon@hlbcell.co.kr';
   ```
2. Supabase 대시보드 → **SQL Editor**에 전체 SQL을 붙여넣고 **Run** 합니다.
3. 적재 완료 메시지 확인:
   `2026년 MBO 초기 시드 데이터 적재가 완료되었습니다 (6개 팀, 17개 소속, 17개 시트).`
   - 포함 팀(6개): 경영기획팀, 기초연구팀, 업스트림팀, 다운스트림팀, QRA팀, QC팀
   - 제외 시트: `개발전략팀`, 숨김 `MBO sheet`
   - 데이터 보정 반영: 정래호 다운스트림팀 팀장 겸직 정정, 정소원 5번 빈 행 잔여 가중치 `0.03` 제거, 이세훈 항목 번호 `1,2,3,4` 정규화, QRA팀 카테고리 정규화, 기존 `U열/V열` 미이관(`NULL` 초기화)

---

### Step 5. Edge Function (`manage-users`) 배포 및 Secrets 설정

관리자 페이지의 **계정 생성 / 삭제 / 비밀번호 초기화** 기능을 위해 `supabase/functions/manage-users/index.ts`를 배포합니다.

#### 방법 A. Supabase CLI 사용 시 (권장)
```bash
# 1. Supabase CLI 로그인 및 프로젝트 연결
npx supabase login
npx supabase link --project-ref sglwzqcdvwhbecrhmaax

# 2. Edge Function 배포
# (--no-verify-jwt: 프론트엔드 sb_publishable 키 호출 시 게이트웨이 사전 차단을 방지하며,
#  함수 내부에서 auth.getUser(jwt)와 profiles.is_admin = true 를 직접 엄격하게 검증합니다.)
npx supabase functions deploy manage-users --no-verify-jwt
```
> 참고: Supabase Edge Functions에는 기본적으로 `SUPABASE_URL`과 `SUPABASE_SERVICE_ROLE_KEY` 환경변수가 자동 주입됩니다. 만약 대시보드 Secrets에서 별도 관리가 필요한 경우 아래 명령으로 등록할 수 있습니다.
```bash
npx supabase secrets set SUPABASE_SERVICE_ROLE_KEY="여기에_service_role_키_입력"
```

#### 방법 B. Supabase 대시보드 웹 콘솔 사용 시
1. Supabase 대시보드 → **Edge Functions** → **Deploy a new function** (또는 **Create a new function**) 클릭
2. Function name: `manage-users`
3. [`supabase/functions/manage-users/index.ts`](supabase/functions/manage-users/index.ts) 코드를 붙여넣고 배포
4. Function 설정에서 **Verify JWT with legacy secret** 토글이 있다면 **OFF**로 설정 (함수 코드 내부에서 `supabaseAdmin.auth.getUser(jwt)` 및 `profiles.is_admin = true`를 직접 검증합니다)
5. **Edge Functions → Secrets**에 `SUPABASE_SERVICE_ROLE_KEY`가 등록되어 있는지 확인

---

### Step 6. 프론트엔드 실행 및 정적 호스팅 배포

별도 빌드/번들러가 필요 없으므로 프로젝트 루트 폴더를 그대로 정적 호스팅(Vercel, Netlify, Cloudflare Pages, GitHub Pages, 사내 Nginx 등)에 배포하면 됩니다.

로컬 PC에서 테스트 실행하려면:
```powershell
npx serve .
# 또는 VS Code Live Server 확장으로 index.html 실행
```
> 주의: `file://` 직접 열기 대신 `http://localhost:...` 또는 HTTPS 호스팅 환경에서 접속해야 Supabase Auth 세션 쿠키/스토리지와 Edge Function 호출이 정상 동작합니다.

---

## 3. 보안 및 점수 계산 설계 요약

1. **점수 비공개 DB 강제 (`mbo_evaluations` RLS)**
   - `SELECT`는 오직 `evaluator_id = auth.uid()`, `is_ceo = true`, `is_admin = true`만 허용됩니다.
   - 일반 팀원과 팀장 본인(자신의 팀 시트 평가분)은 DevTools나 API 직접 호출로도 `mbo_evaluations` 및 `v_final_scores`를 조회할 수 없습니다.
2. **점수 계산 및 가중치 합계 DB 트리거 강제**
   - 클라이언트에서 전달한 점수 값은 무시되며, PostgreSQL `trg_guard_mbo_evaluations` 트리거가 `ROUND(weight * achievement_rate * 100, 2)`를 강제 계산합니다.
   - 시트 제출 시 `trg_guard_mbo_sheets` 트리거가 `팀목표=0.50`, `협업목표=0.20`, `개인목표=0.30` 합계 일치 여부를 서버에서 재검증합니다.
3. **제출 후 수정 잠금 & 반려 워크플로우**
   - `mbo_sheets` 및 `mbo_items`의 일반 사용자 `UPDATE`/`INSERT`/`DELETE` RLS는 `status = 'draft'`일 때만 허용됩니다.
   - 평가자의 `[반려]`는 `reject_mbo_sheet(sheet_id, reason)` RPC를 통해서만 수행되며 반려 사유와 함께 `audit_logs`에 기록됩니다.
4. **겸직 팀장(`정래호`) 최종점수 산출 규칙**
   - `정래호` 계정은 `경영기획팀(주·관리자)`, `업스트림팀(겸직)`, `다운스트림팀(겸직)` 3개 팀의 팀 시트 작성 및 소속 팀원 7명 평가를 모두 수행합니다.
   - `v_final_scores` 뷰는 `team_memberships.is_primary = true`인 **경영기획팀**의 팀·협업 점수만 추출해 `(팀목표 + 협업목표) / 0.7`로 100점 환산합니다.
5. **달성도 상한값(`MAX_ACHIEVEMENT_RATE`) 조정 방법**
   - 기본값은 `1.00 (100%)`입니다. 추후 `120%` 등으로 상향하려면 Supabase SQL Editor에서 아래 함수를 수정하면 프론트엔드(`fetchMaxAchievementRate()`)와 DB 트리거 검증 상한이 동시에 반영됩니다:
     ```sql
     CREATE OR REPLACE FUNCTION public.get_max_achievement_rate()
     RETURNS numeric LANGUAGE sql IMMUTABLE AS $$
       SELECT 1.2000::numeric;
     $$;
     ```
