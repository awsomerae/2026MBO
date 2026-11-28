-- ============================================================================
-- 2026년 에이치엘비셀 온라인 MBO 인사평가 시스템
-- 02_seed_data.sql (정제된 초기 데이터 적재 스크립트)
--
-- [실행 전 필수 확인]
-- 1. 먼저 PC 터미널에서 scripts/seed_users.mjs 를 실행하여 auth.users 및 profiles 16명 계정을 생성하세요.
-- 2. 아래 v_moon_email 값은 문소윤 님의 실제 이메일('symoon@hlbcell.co.kr')로 설정되어 있습니다.
--    (scripts/seed_users.mjs 실행 시 사용한 문소윤 이메일과 동일해야 합니다.)
--
-- [적용된 엑셀 데이터 정제 규칙]
-- 1. 평가 제외 시트(개발전략팀, 숨김 MBO sheet) 배제 / 6개 평가 대상 팀만 적재
-- 2. 기초 9행 정래호 -> 다운스트림팀 팀장(겸직)으로 정정
-- 3. 문소윤 이메일 중복 오류 -> v_moon_email 플레이스홀더로 분리
-- 4. 업스트림팀 정소원 5번 빈 행(T56) 잔여 가중치 0.03 제거 -> 개인목표 합계 0.30 보정
-- 5. 다운스트림팀 이세훈 개인목표 번호(1,3,3,4) -> 1,2,3,4 정규화
-- 6. QRA팀 섹션 배치 -> team, collab, personal 카테고리 정규화
-- 7. 동적 N개 행 구조(빈 행 제외, QC팀 팀 8개·김민경 7개·문소윤 6개 등)
-- 8. 기존 U열(달성도)·V열(평가점수 0) 미이관 -> 미평가(NULL) 상태 유지, 전반기·하반기 실적 그대로 이관
-- ============================================================================

DO $$
DECLARE
  v_moon_email text := 'symoon@hlbcell.co.kr';
  v_ceo_id uuid;
  v_team_id uuid;
  v_owner_id uuid;
  v_eval_id uuid;
  v_sheet_id uuid;
  v_missing_profiles text;
BEGIN
  IF v_moon_email = '[문소윤_실제_이메일_입력]' OR length(trim(v_moon_email)) = 0 OR position('@' in v_moon_email) = 0 OR position('[' in v_moon_email) > 0 OR position(']' in v_moon_email) > 0 THEN
    RAISE EXCEPTION '실행 전 02_seed_data.sql 상단의 v_moon_email 값을 대괄호 없는 문소윤 님의 실제 이메일로 수정해 주세요.';
  END IF;

  -- 초기 대량 적재 중 감사 로그 노이즈 방지
  PERFORM set_config('app.skip_audit', 'on', true);

  -- 16명 계정 사전 존재 여부 확인
  WITH expected_emails(email) AS (
    VALUES
      ('daniel.rhee@hlbcell.co.kr'),
      ('rhjeong@hlbcell.co.kr'),
      ('ywpark@hlbcell.co.kr'),
      ('young-beom.jin@hlbcell.co.kr'),
      ('hyun-jun.jang@hlbcell.co.kr'),
      ('yljo@hlbcell.co.kr'),
      ('swjung@hlbcell.co.kr'),
      ('sehoonlee@hlbcell.co.kr'),
      ('yhkim0824@hlbcell.co.kr'),
      ('jgjung@hlbcell.co.kr'),
      ('jjunkim@hlbcell.co.kr'),
      ('jelee@hlbcell.co.kr'),
      ('jihyelee@hlbcell.co.kr'),
      ('eyha@hlbcell.co.kr'),
      ('minkyung.kim@hlbcell.co.kr'),
      (lower(trim(v_moon_email)))
  )
  SELECT string_agg(e.email, ', ')
  INTO v_missing_profiles
  FROM expected_emails e
  LEFT JOIN public.profiles p ON lower(p.email) = lower(e.email)
  WHERE p.id IS NULL;

  IF v_missing_profiles IS NOT NULL THEN
    RAISE EXCEPTION '다음 계정이 profiles에 없습니다. 먼저 scripts/seed_users.mjs를 실행하세요: %', v_missing_profiles;
  END IF;

  SELECT id INTO v_ceo_id FROM public.profiles WHERE lower(email) = 'daniel.rhee@hlbcell.co.kr';

  -- 1. 6개 평가 대상 팀 적재
  INSERT INTO public.teams (code, name, sort_order) VALUES
    ('mgmt', '경영기획팀', 1),
    ('research', '기초연구팀', 2),
    ('upstream', '업스트림팀', 3),
    ('downstream', '다운스트림팀', 4),
    ('qra', 'QRA팀', 5),
    ('qc', 'QC팀', 6)
  ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, sort_order = EXCLUDED.sort_order;

  -- 2. 팀 소속 및 겸직 관계 (17건 / 정래호 3개 팀 팀장, 경영기획팀 주 소속)
  INSERT INTO public.team_memberships (user_id, team_id, role, is_primary)
  SELECT p.id, t.id, 'leader', true
  FROM public.profiles p, public.teams t
  WHERE lower(p.email) = 'rhjeong@hlbcell.co.kr' AND t.name = '경영기획팀'
  ON CONFLICT (user_id, team_id) DO UPDATE SET role = EXCLUDED.role, is_primary = EXCLUDED.is_primary;
  INSERT INTO public.team_memberships (user_id, team_id, role, is_primary)
  SELECT p.id, t.id, 'member', true
  FROM public.profiles p, public.teams t
  WHERE lower(p.email) = 'ywpark@hlbcell.co.kr' AND t.name = '경영기획팀'
  ON CONFLICT (user_id, team_id) DO UPDATE SET role = EXCLUDED.role, is_primary = EXCLUDED.is_primary;
  INSERT INTO public.team_memberships (user_id, team_id, role, is_primary)
  SELECT p.id, t.id, 'member', true
  FROM public.profiles p, public.teams t
  WHERE lower(p.email) = 'young-beom.jin@hlbcell.co.kr' AND t.name = '경영기획팀'
  ON CONFLICT (user_id, team_id) DO UPDATE SET role = EXCLUDED.role, is_primary = EXCLUDED.is_primary;
  INSERT INTO public.team_memberships (user_id, team_id, role, is_primary)
  SELECT p.id, t.id, 'leader', false
  FROM public.profiles p, public.teams t
  WHERE lower(p.email) = 'rhjeong@hlbcell.co.kr' AND t.name = '업스트림팀'
  ON CONFLICT (user_id, team_id) DO UPDATE SET role = EXCLUDED.role, is_primary = EXCLUDED.is_primary;
  INSERT INTO public.team_memberships (user_id, team_id, role, is_primary)
  SELECT p.id, t.id, 'member', true
  FROM public.profiles p, public.teams t
  WHERE lower(p.email) = 'hyun-jun.jang@hlbcell.co.kr' AND t.name = '업스트림팀'
  ON CONFLICT (user_id, team_id) DO UPDATE SET role = EXCLUDED.role, is_primary = EXCLUDED.is_primary;
  INSERT INTO public.team_memberships (user_id, team_id, role, is_primary)
  SELECT p.id, t.id, 'member', true
  FROM public.profiles p, public.teams t
  WHERE lower(p.email) = 'yljo@hlbcell.co.kr' AND t.name = '업스트림팀'
  ON CONFLICT (user_id, team_id) DO UPDATE SET role = EXCLUDED.role, is_primary = EXCLUDED.is_primary;
  INSERT INTO public.team_memberships (user_id, team_id, role, is_primary)
  SELECT p.id, t.id, 'member', true
  FROM public.profiles p, public.teams t
  WHERE lower(p.email) = 'swjung@hlbcell.co.kr' AND t.name = '업스트림팀'
  ON CONFLICT (user_id, team_id) DO UPDATE SET role = EXCLUDED.role, is_primary = EXCLUDED.is_primary;
  INSERT INTO public.team_memberships (user_id, team_id, role, is_primary)
  SELECT p.id, t.id, 'leader', false
  FROM public.profiles p, public.teams t
  WHERE lower(p.email) = 'rhjeong@hlbcell.co.kr' AND t.name = '다운스트림팀'
  ON CONFLICT (user_id, team_id) DO UPDATE SET role = EXCLUDED.role, is_primary = EXCLUDED.is_primary;
  INSERT INTO public.team_memberships (user_id, team_id, role, is_primary)
  SELECT p.id, t.id, 'member', true
  FROM public.profiles p, public.teams t
  WHERE lower(p.email) = 'sehoonlee@hlbcell.co.kr' AND t.name = '다운스트림팀'
  ON CONFLICT (user_id, team_id) DO UPDATE SET role = EXCLUDED.role, is_primary = EXCLUDED.is_primary;
  INSERT INTO public.team_memberships (user_id, team_id, role, is_primary)
  SELECT p.id, t.id, 'member', true
  FROM public.profiles p, public.teams t
  WHERE lower(p.email) = 'yhkim0824@hlbcell.co.kr' AND t.name = '다운스트림팀'
  ON CONFLICT (user_id, team_id) DO UPDATE SET role = EXCLUDED.role, is_primary = EXCLUDED.is_primary;
  INSERT INTO public.team_memberships (user_id, team_id, role, is_primary)
  SELECT p.id, t.id, 'leader', true
  FROM public.profiles p, public.teams t
  WHERE lower(p.email) = 'jgjung@hlbcell.co.kr' AND t.name = '기초연구팀'
  ON CONFLICT (user_id, team_id) DO UPDATE SET role = EXCLUDED.role, is_primary = EXCLUDED.is_primary;
  INSERT INTO public.team_memberships (user_id, team_id, role, is_primary)
  SELECT p.id, t.id, 'member', true
  FROM public.profiles p, public.teams t
  WHERE lower(p.email) = 'jjunkim@hlbcell.co.kr' AND t.name = '기초연구팀'
  ON CONFLICT (user_id, team_id) DO UPDATE SET role = EXCLUDED.role, is_primary = EXCLUDED.is_primary;
  INSERT INTO public.team_memberships (user_id, team_id, role, is_primary)
  SELECT p.id, t.id, 'leader', true
  FROM public.profiles p, public.teams t
  WHERE lower(p.email) = 'jelee@hlbcell.co.kr' AND t.name = 'QRA팀'
  ON CONFLICT (user_id, team_id) DO UPDATE SET role = EXCLUDED.role, is_primary = EXCLUDED.is_primary;
  INSERT INTO public.team_memberships (user_id, team_id, role, is_primary)
  SELECT p.id, t.id, 'member', true
  FROM public.profiles p, public.teams t
  WHERE lower(p.email) = 'jihyelee@hlbcell.co.kr' AND t.name = 'QRA팀'
  ON CONFLICT (user_id, team_id) DO UPDATE SET role = EXCLUDED.role, is_primary = EXCLUDED.is_primary;
  INSERT INTO public.team_memberships (user_id, team_id, role, is_primary)
  SELECT p.id, t.id, 'leader', true
  FROM public.profiles p, public.teams t
  WHERE lower(p.email) = 'eyha@hlbcell.co.kr' AND t.name = 'QC팀'
  ON CONFLICT (user_id, team_id) DO UPDATE SET role = EXCLUDED.role, is_primary = EXCLUDED.is_primary;
  INSERT INTO public.team_memberships (user_id, team_id, role, is_primary)
  SELECT p.id, t.id, 'member', true
  FROM public.profiles p, public.teams t
  WHERE lower(p.email) = 'minkyung.kim@hlbcell.co.kr' AND t.name = 'QC팀'
  ON CONFLICT (user_id, team_id) DO UPDATE SET role = EXCLUDED.role, is_primary = EXCLUDED.is_primary;
  INSERT INTO public.team_memberships (user_id, team_id, role, is_primary)
  SELECT p.id, t.id, 'member', true
  FROM public.profiles p, public.teams t
  WHERE lower(p.email) = lower(trim(v_moon_email)) AND t.name = 'QC팀'
  ON CONFLICT (user_id, team_id) DO UPDATE SET role = EXCLUDED.role, is_primary = EXCLUDED.is_primary;

  -- 3. 팀 시트 (6개) 및 개인 시트 (11개) + MBO 항목 적재

  -- ------------------------------------------------------------------------
  -- 팀: 경영기획팀
  -- ------------------------------------------------------------------------
  SELECT id INTO v_team_id FROM public.teams WHERE name = '경영기획팀';
  SELECT id INTO v_owner_id FROM public.profiles WHERE lower(email) = 'rhjeong@hlbcell.co.kr';

  INSERT INTO public.mbo_sheets (eval_year, team_id, scope, owner_id, evaluator_id, status)
  VALUES (2026, v_team_id, 'team', v_owner_id, v_ceo_id, 'draft')
  ON CONFLICT (eval_year, team_id) WHERE scope = 'team' DO NOTHING;

  SELECT id INTO v_sheet_id FROM public.mbo_sheets WHERE eval_year = 2026 AND team_id = v_team_id AND scope = 'team';

  IF NOT EXISTS (SELECT 1 FROM public.mbo_items WHERE sheet_id = v_sheet_id) THEN
    INSERT INTO public.mbo_items (sheet_id, category, item_no, goal, plan, h1_result, h2_result, weight) VALUES
      (v_sheet_id, 'team', 1, '연간 운영/사업자금 50억원 조달', '보유자산을 담보로 자금마련
보유자산 매각을 통한 자금마련', '주식담보대출 80억 실행
( 2026.03. IBK캐피탈 50억 / 2026.06. 한국투자증권 30억)', '', 0.3000),
      (v_sheet_id, 'team', 2, '자산운용을 통한 금융수익 2억 달성', '보유자산 운용을 통한 금융수익 창출하여 경영 지속성 확보', '2분기 결산기준 71백만원', '', 0.0500),
      (v_sheet_id, 'team', 3, '제품 및 상품 매출을 위한 위한 영업/물류 기반 구축', '입고/출고/재고 등 물류관리 프로세스 구축
선적/송장/패킹 등 수출관리 프로세스 구축', '진도에 맞추어 하반기 예정', '', 0.0500),
      (v_sheet_id, 'team', 4, '경영효율화 및 관리능력 향상을 위한 위한 제도개선 및 도입/실행', '업무효율향상 신규제도 도입 및 실행 1건 이상
기존업무 개선 제도 도입 및 실행 1건 이상', '생성형 AI 구독 지원 제도, 전자계약 시스템 도입 시행', '', 0.0500),
      (v_sheet_id, 'team', 5, '안정적인 경영관리(기획,인사,총무,회계,재무,세무) 업무 수행', '업무품질 , 납기준수 업무수행', '전반기 완료', '', 0.0500),
      (v_sheet_id, 'collab', 1, '제품 및 상품 매출을 위한 제조/품질 기반 구축 및 사용자 확대', '제조/품질 관리 프로세스 및 ERP 구축 실사용 및 관리', '진도에 맞추어 하반기 예정', '', 0.1000),
      (v_sheet_id, 'collab', 2, '전 직원 능력향상을 위한 외부전문교육 개인 별 1회 이상 진행', '외부 교육기관 협약 및 커리큘럼 확대 1건이상
임직원 전문교육 촉진 및 현황관리 실시', '아주대학교 기업지원센터 협약 체결', '', 0.0500),
      (v_sheet_id, 'collab', 3, '요청문서(증명서등) 2영업일 내 처리', '', '전반기 평균 리드타임', '', 0.0500);
  END IF;

  -- 개인 시트: 경영기획팀 / 박영원 (5개 항목)
  SELECT id INTO v_owner_id FROM public.profiles WHERE lower(email) = 'ywpark@hlbcell.co.kr';
  SELECT id INTO v_eval_id FROM public.profiles WHERE lower(email) = 'rhjeong@hlbcell.co.kr';

  INSERT INTO public.mbo_sheets (eval_year, team_id, scope, owner_id, evaluator_id, status)
  VALUES (2026, v_team_id, 'personal', v_owner_id, v_eval_id, 'draft')
  ON CONFLICT (eval_year, team_id, owner_id) WHERE scope = 'personal' DO NOTHING;

  SELECT id INTO v_sheet_id FROM public.mbo_sheets WHERE eval_year = 2026 AND team_id = v_team_id AND owner_id = v_owner_id AND scope = 'personal';

  IF NOT EXISTS (SELECT 1 FROM public.mbo_items WHERE sheet_id = v_sheet_id) THEN
    INSERT INTO public.mbo_items (sheet_id, category, item_no, goal, plan, h1_result, h2_result, weight) VALUES
      (v_sheet_id, 'personal', 1, '결산 조기 마감 체계 유지를 통한 경영진 의사결정 정보 적시 제공', '매월 10일 이후 5영업일 이내 결산 완료
 연간 12회 기한 내 완료율 100% 달성', '매월 결산 적시 완료율 6/6', '', 0.0500),
      (v_sheet_id, 'personal', 2, '세무 리스크 관리를 통한 회사 재무 안정성 확보', '법인세(1), 부가세(4), 원천세(12) 연 17건 기한 내 신고 완료
 가산세/수정신고 0건 유지', '법인세(1), 부가세(2), 원천세(6)
세무신고 기한 내 적시 신고 완료 및 가산세/수정신고 사항 없음', '', 0.0500),
      (v_sheet_id, 'personal', 3, '회계/인사 등 전문역량 강화를 통한 업무 품질 및 대응력 향상', '회계/세무/노무 등 업무관련 교육/세미나 연 2회 이상 이수
 이수 후 팀 내 학습 내용 공유 1회 이상', '하반기 진행 예정', '', 0.0500),
      (v_sheet_id, 'personal', 4, '업무 효율화 아이디어 발굴 및 실행 가능성 검토', '연 4건 이상 업무 개선 아이디어 제안
 1건 이상 실제 개선으로 연결', '제안 1건 / 개선 1건 ( 2026.05.전자계약 서비스 )', '', 0.0500),
      (v_sheet_id, 'personal', 5, '고용/정책 지원프로그램 활용을 통한 인건비 절감 및 현금흐름 기여', '정부/지자체 고용 지원프로그램 연 2건 이상 신청', '신청 1건 / 승인 1건 (워라밸 +4.5프로젝트, 예상지원금 수령액 연간 약 1억원)', '', 0.1000);
  END IF;

  -- 개인 시트: 경영기획팀 / 진영범 (5개 항목)
  SELECT id INTO v_owner_id FROM public.profiles WHERE lower(email) = 'young-beom.jin@hlbcell.co.kr';
  SELECT id INTO v_eval_id FROM public.profiles WHERE lower(email) = 'rhjeong@hlbcell.co.kr';

  INSERT INTO public.mbo_sheets (eval_year, team_id, scope, owner_id, evaluator_id, status)
  VALUES (2026, v_team_id, 'personal', v_owner_id, v_eval_id, 'draft')
  ON CONFLICT (eval_year, team_id, owner_id) WHERE scope = 'personal' DO NOTHING;

  SELECT id INTO v_sheet_id FROM public.mbo_sheets WHERE eval_year = 2026 AND team_id = v_team_id AND owner_id = v_owner_id AND scope = 'personal';

  IF NOT EXISTS (SELECT 1 FROM public.mbo_items WHERE sheet_id = v_sheet_id) THEN
    INSERT INTO public.mbo_items (sheet_id, category, item_no, goal, plan, h1_result, h2_result, weight) VALUES
      (v_sheet_id, 'personal', 1, '품질/납기 준수 경영관리 업무수행', '지출결의(매월 10일 이후 2일) 품질 및 마감일 준수
전표기장(매월 10일 후 3일내) 품질 및 마감일 준수', '매월결산지원 적시완료율 6/6', '', 0.1000),
      (v_sheet_id, 'personal', 2, '전사 행사 기획 및 시행', '매월 안전점검 및 연간 CPR교육 등 전사적 행사 운영관리', '안전점검의 날 운영6/6, 전사 CPR 안전교육 체험 진행', '', 0.0500),
      (v_sheet_id, 'personal', 3, '업무 효율화 아이디어 발굴 및 실행 가능성 검토', '연 4건 이상 업무 개선 아이디어 제안
 1건 이상 실제 개선으로 연결', '제안 1건 / 개선 1건 ( AI사용지원 )', '', 0.0500),
      (v_sheet_id, 'personal', 4, '교육을 통한 개인업무능력 향상', '연 2회 이상 외부교육 수료', '하반기 진행 예정', '', 0.0500),
      (v_sheet_id, 'personal', 5, '전사 업무능력 향상을 위한 교육관리', '임직원 교육 개선 및 커리큘럼 개발', '하반기 진행 예정', '', 0.0500);
  END IF;

  -- ------------------------------------------------------------------------
  -- 팀: 기초연구팀
  -- ------------------------------------------------------------------------
  SELECT id INTO v_team_id FROM public.teams WHERE name = '기초연구팀';
  SELECT id INTO v_owner_id FROM public.profiles WHERE lower(email) = 'jgjung@hlbcell.co.kr';

  INSERT INTO public.mbo_sheets (eval_year, team_id, scope, owner_id, evaluator_id, status)
  VALUES (2026, v_team_id, 'team', v_owner_id, v_ceo_id, 'draft')
  ON CONFLICT (eval_year, team_id) WHERE scope = 'team' DO NOTHING;

  SELECT id INTO v_sheet_id FROM public.mbo_sheets WHERE eval_year = 2026 AND team_id = v_team_id AND scope = 'team';

  IF NOT EXISTS (SELECT 1 FROM public.mbo_items WHERE sheet_id = v_sheet_id) THEN
    INSERT INTO public.mbo_items (sheet_id, category, item_no, goal, plan, h1_result, h2_result, weight) VALUES
      (v_sheet_id, 'team', 1, 'Cellore 외부 마케팅용 기초 연구 데이터 제작 (in vitro)', '- 각질세포 효능 평가 (Proliferation, wound closer 등)
- 섬유아세포 효능 평가_2d (Proliferation, wound closer, real-time PCR 등)
- 섬유아세포 효능 평가_3d (IF staining, RNA seq, real-time PCR 등)
- PBMC (macrophage cytokine array)', 'v 각질세포 효능 평가 완료
v 섬유아세포 효능평가_2D 완료', '', 0.2500),
      (v_sheet_id, 'team', 2, 'Cellore 원료 안전성 자료 패키지화', '- [별표 3] 인체 세포ㆍ조직 배양액 안전기준
  v 7. 인체 세포ㆍ조직 배양액의 안전성 평가 자료 확립
- 안전성평가위원회 평가 결과 보고서 작성', 'v 안전성 평가 자료 확립 완료', '', 0.1000),
      (v_sheet_id, 'team', 3, '마케팅용 홍보 파일 제작', '- Data 정리하여 마케팅용 홍보 자료 제작', 'v 섬유아세포 효능평가_2D 기준 제작 완료', '', 0.1000),
      (v_sheet_id, 'team', 4, '연구실 관리', '- 연구실 정기 점검 (Check list, 정리, 청소 등)
- 법정 필수 항목 진행
  v 물적 관리 : 연구실 및 LMO시설 실태조사, 정밀안전진단
  v 인적 관리 : 특수건강검진, 반기별 연구실 안전교육', 'v 연구실 정기 점검 완료
v 인적관리 중 반기별 연구실 안전교육 진행 완료
v 연구실 및 LMO시설 실태조사 완료', '', 0.0500),
      (v_sheet_id, 'collab', 1, 'Up/Down stream팀과 Hutrigel 생산 공정 관련 협업', '- Up/Down stream 공정개선 관련 아이디어 제시 및 실험 진행', '', '', 0.2000);
  END IF;

  -- 개인 시트: 기초연구팀 / 김정준 (3개 항목)
  SELECT id INTO v_owner_id FROM public.profiles WHERE lower(email) = 'jjunkim@hlbcell.co.kr';
  SELECT id INTO v_eval_id FROM public.profiles WHERE lower(email) = 'jgjung@hlbcell.co.kr';

  INSERT INTO public.mbo_sheets (eval_year, team_id, scope, owner_id, evaluator_id, status)
  VALUES (2026, v_team_id, 'personal', v_owner_id, v_eval_id, 'draft')
  ON CONFLICT (eval_year, team_id, owner_id) WHERE scope = 'personal' DO NOTHING;

  SELECT id INTO v_sheet_id FROM public.mbo_sheets WHERE eval_year = 2026 AND team_id = v_team_id AND owner_id = v_owner_id AND scope = 'personal';

  IF NOT EXISTS (SELECT 1 FROM public.mbo_items WHERE sheet_id = v_sheet_id) THEN
    INSERT INTO public.mbo_items (sheet_id, category, item_no, goal, plan, h1_result, h2_result, weight) VALUES
      (v_sheet_id, 'personal', 1, 'Cellore 외부 마케팅용 기초 연구 데이터 제작', '- In vitro 실험_Proliferation, wound closer
   v 섬유아세포, 각질세포
- In vitro 실험_유전자 분석 진행 
   v 섬유아세포(2d, 3d), 대식세포
- In vitro 실험_IF staining
   v 섬유아세포(spheroid) - ECM 단백질 확인', 'v 섬유아세포 효능평가_2D 
  - 증식속도, wound gap closer, RNA 발현 분석 완료', '', 0.2000),
      (v_sheet_id, 'personal', 2, 'Cellore 원료 안전성 자료 패키지화', '- 인체 세포ㆍ조직 배양액의 안전성 평가 자료
  v 일정 조율 및 필요한 서류 패키징 후 이관', 'v 안전성 평가 자료 확립 완료 및 대응 진행 완료', '', 0.0500),
      (v_sheet_id, 'personal', 3, 'HLBcell 연구실 내 안전 확보', '- 연구실 정기 점검 
- 법정 필수 항목 진행
  v 물적 관리 : 연구실 및 LMO시설 실태조사, 정밀안전진단
  v 인적 관리 : 특수건강검진, 반기별 연구실 안전교육', 'v 연구실 정기 점검 완료
v 인적관리 중 반기별 연구실 안전교육 진행 완료
v 연구실 및 LMO시설 실태조사 완료', '', 0.0500);
  END IF;

  -- ------------------------------------------------------------------------
  -- 팀: 업스트림팀
  -- ------------------------------------------------------------------------
  SELECT id INTO v_team_id FROM public.teams WHERE name = '업스트림팀';
  SELECT id INTO v_owner_id FROM public.profiles WHERE lower(email) = 'rhjeong@hlbcell.co.kr';

  INSERT INTO public.mbo_sheets (eval_year, team_id, scope, owner_id, evaluator_id, status)
  VALUES (2026, v_team_id, 'team', v_owner_id, v_ceo_id, 'draft')
  ON CONFLICT (eval_year, team_id) WHERE scope = 'team' DO NOTHING;

  SELECT id INTO v_sheet_id FROM public.mbo_sheets WHERE eval_year = 2026 AND team_id = v_team_id AND scope = 'team';

  IF NOT EXISTS (SELECT 1 FROM public.mbo_items WHERE sheet_id = v_sheet_id) THEN
    INSERT INTO public.mbo_items (sheet_id, category, item_no, goal, plan, h1_result, h2_result, weight) VALUES
      (v_sheet_id, 'team', 1, 'Hutrigel 원료 30배치 이상 생산 (600L이상 확보)', '- 원료 생산 안정성 확보를 위한 연속 생산 유지
- 배치별 목표 생산량 확보 및 수율 관리', '6월말 기준 16배치 생산 완료', '', 0.3000),
      (v_sheet_id, 'team', 2, 'Hutrigel 생산품질 조건 설정', '- 배치 합격/불합격 판정 최저 기준점 조건 설정
- 배치별 생산 데이터 관리', '', '', 0.0500),
      (v_sheet_id, 'team', 3, '(Hutrigel-MA) 기존 공정 개선 및 신규 공정 도입을 통한 생산 최적화', '- 문제 분석 및 개선 계획서 작성 6건 이상', '', '', 0.1500),
      (v_sheet_id, 'collab', 1, 'Hutrigel 생산 연계_다운스트림팀', '- 멸균 공정 개발에 대한 자료조사 및 아이디어 제시등', '- MU 공정 개발을 위한 실험 10회 진행
- 멸균 업체 컨택, 샘플 제조', '', 0.1000),
      (v_sheet_id, 'collab', 2, 'Hutrigel 생산품질 조건 설정_다운스트림팀, QC팀', '- 배치 합격/불합격 판정 최저 기준점 조건 설정', '', '', 0.1000);
  END IF;

  -- 개인 시트: 업스트림팀 / 장현준 (4개 항목)
  SELECT id INTO v_owner_id FROM public.profiles WHERE lower(email) = 'hyun-jun.jang@hlbcell.co.kr';
  SELECT id INTO v_eval_id FROM public.profiles WHERE lower(email) = 'rhjeong@hlbcell.co.kr';

  INSERT INTO public.mbo_sheets (eval_year, team_id, scope, owner_id, evaluator_id, status)
  VALUES (2026, v_team_id, 'personal', v_owner_id, v_eval_id, 'draft')
  ON CONFLICT (eval_year, team_id, owner_id) WHERE scope = 'personal' DO NOTHING;

  SELECT id INTO v_sheet_id FROM public.mbo_sheets WHERE eval_year = 2026 AND team_id = v_team_id AND owner_id = v_owner_id AND scope = 'personal';

  IF NOT EXISTS (SELECT 1 FROM public.mbo_items WHERE sheet_id = v_sheet_id) THEN
    INSERT INTO public.mbo_items (sheet_id, category, item_no, goal, plan, h1_result, h2_result, weight) VALUES
      (v_sheet_id, 'personal', 1, 'Hutrigel 생산품질 조건 설정', '- 배치 합격/불합격 판정 최저 기준점 조건 설정
- 배치별 생산 데이터 관리', '팀 변경으로 신규설정', '', 0.1000),
      (v_sheet_id, 'personal', 2, '(Hutrigel-MA) 기존 공정 개선 및 신규 공정 도입을 통한 생산 최적화', '- 분기별 개선 아이디어 1건 제안, 연간 1건 채택
- 문제 분석 및 개선 계획서 작성', '팀 변경으로 신규설정', '', 0.0500),
      (v_sheet_id, 'personal', 3, '(Hutrigel-MU) 제형 연구를 통한 의료기기 제품 개발', '- 원료 조성 및 배합 조건을 최적화
- 동결건조 조건 최적화
- 멸균 공정 적용 후 단백질 함량 및 물성을 검증하여 최종 제형 조건을 확립', '팀 변경으로 신규설정', '', 0.1000),
      (v_sheet_id, 'personal', 4, 'Cellore 외부 마케팅용 기초 연구 데이터 제작', '- In vitro 실험_이동능, 증식능 분석 진행 
   v 섬유아세포, 각질세포_(손상, 비손상)
   v 통계적 유의함 확보 반복시험(ANOVA-2way)

- In vivo 실험_조직 재생능 평가
   v Hutrigel
   v Hutrigel + PLLA', '섬유아세포, 각질세포 증식능, 이동능 시험 완료
IF, RNA seq 시험 세포 배양 완료', '', 0.0500);
  END IF;

  -- 개인 시트: 업스트림팀 / 조예린 (4개 항목)
  SELECT id INTO v_owner_id FROM public.profiles WHERE lower(email) = 'yljo@hlbcell.co.kr';
  SELECT id INTO v_eval_id FROM public.profiles WHERE lower(email) = 'rhjeong@hlbcell.co.kr';

  INSERT INTO public.mbo_sheets (eval_year, team_id, scope, owner_id, evaluator_id, status)
  VALUES (2026, v_team_id, 'personal', v_owner_id, v_eval_id, 'draft')
  ON CONFLICT (eval_year, team_id, owner_id) WHERE scope = 'personal' DO NOTHING;

  SELECT id INTO v_sheet_id FROM public.mbo_sheets WHERE eval_year = 2026 AND team_id = v_team_id AND owner_id = v_owner_id AND scope = 'personal';

  IF NOT EXISTS (SELECT 1 FROM public.mbo_items WHERE sheet_id = v_sheet_id) THEN
    INSERT INTO public.mbo_items (sheet_id, category, item_no, goal, plan, h1_result, h2_result, weight) VALUES
      (v_sheet_id, 'personal', 1, '(Hutrigel-MA) 농축 공정 변경', '- 스케일업이 용이한 신규 농축 공정(TFF system) 조건 설정 및 안정화
- 공정 시간 단축을 위한 주요 변수 최적화', '- 조건(농도, 버퍼 등)설정을 위한 실험 6회 진행', '', 0.1300),
      (v_sheet_id, 'personal', 2, '(Hutrigel-MA) 스킨부스터 원료 생산', '- 원료 생산을 위한 배양 교육 이수 및 공정 숙달
- 품질 기준에 적합한 원료 생산', '- 배양 교육 및 보조 업무 진행', '', 0.1000),
      (v_sheet_id, 'personal', 3, '(Hutrigel-MU) Downstrem 공정 수립', '- TFF 공정 셋업
- 바이러스클리어런스 공정 개발
- 멸균 공정 개발', '- 공정 개발을 위한 실험 9회 진행
- 바이러스클리어런스 CRO 업체 2곳 컨택
- 단위공정 선정
- 멸균업체 컨택 및 샘플 제조
- filtration 공정 예비 실험', '', 0.0500),
      (v_sheet_id, 'personal', 4, '(화장품 원료) 배양액 버퍼 교환 공정 셋업', '- 배양액 버퍼 교환을 위한 공정 셋업 
(불순물 제거, 버퍼 치환, 단백질 수율 개선)', '- 예비 실험 1회 진행(small scale)', '', 0.0200);
  END IF;

  -- 개인 시트: 업스트림팀 / 정소원 (4개 항목)
  SELECT id INTO v_owner_id FROM public.profiles WHERE lower(email) = 'swjung@hlbcell.co.kr';
  SELECT id INTO v_eval_id FROM public.profiles WHERE lower(email) = 'rhjeong@hlbcell.co.kr';

  INSERT INTO public.mbo_sheets (eval_year, team_id, scope, owner_id, evaluator_id, status)
  VALUES (2026, v_team_id, 'personal', v_owner_id, v_eval_id, 'draft')
  ON CONFLICT (eval_year, team_id, owner_id) WHERE scope = 'personal' DO NOTHING;

  SELECT id INTO v_sheet_id FROM public.mbo_sheets WHERE eval_year = 2026 AND team_id = v_team_id AND owner_id = v_owner_id AND scope = 'personal';

  IF NOT EXISTS (SELECT 1 FROM public.mbo_items WHERE sheet_id = v_sheet_id) THEN
    INSERT INTO public.mbo_items (sheet_id, category, item_no, goal, plan, h1_result, h2_result, weight) VALUES
      (v_sheet_id, 'personal', 1, '(Hutrigel) 원료 30배치 이상 생산 (600L이상 확보)', '- 연속 생산을 유지하여 연간 30배치 이상 생산
- 배치별 생산 데이터 관리', '16배치 생산 완료
생산 완료 시마다 배치별 생산 데이터를 기록 후 팀 내 공유', '', 0.2000),
      (v_sheet_id, 'personal', 2, '(Hutrigel) 공정개선안 분기별 1건씩 제시', '- 분기별 공정개선안 1건 제안
- 문제 분석 및 개선 계획서 작성', '', '문제 분석 및 개선 계획서 1건 작성하여 공유', 0.0400),
      (v_sheet_id, 'personal', 3, 'WCB 수립 및 배양 조건 확립', '- 배양 조건 최적화를 통한 Cell detachment 안하는 조건 찾기
- 배양 조건 최적화를 통한 단백질 함량 향상 or 유지', 'WCB 수립 완료 (260513)
배양 조건 최적화 실험 1건 수행하였으며, 실제 생산에 적용하여 조건 검증 예정', '', 0.0400),
      (v_sheet_id, 'personal', 4, '인체간세포 분리 및 판매 일정에 따라 관련 업무 지원', '- 간세포 분리 전 필요 시약 사전 제조 및 필요 물품 준비
- 간세포 납품 일정 준수 및 현장 대응', '분리 2건, 납품 1건 진행', '-', 0.0200);
  END IF;

  -- ------------------------------------------------------------------------
  -- 팀: 다운스트림팀
  -- ------------------------------------------------------------------------
  SELECT id INTO v_team_id FROM public.teams WHERE name = '다운스트림팀';
  SELECT id INTO v_owner_id FROM public.profiles WHERE lower(email) = 'rhjeong@hlbcell.co.kr';

  INSERT INTO public.mbo_sheets (eval_year, team_id, scope, owner_id, evaluator_id, status)
  VALUES (2026, v_team_id, 'team', v_owner_id, v_ceo_id, 'draft')
  ON CONFLICT (eval_year, team_id) WHERE scope = 'team' DO NOTHING;

  SELECT id INTO v_sheet_id FROM public.mbo_sheets WHERE eval_year = 2026 AND team_id = v_team_id AND scope = 'team';

  IF NOT EXISTS (SELECT 1 FROM public.mbo_items WHERE sheet_id = v_sheet_id) THEN
    INSERT INTO public.mbo_items (sheet_id, category, item_no, goal, plan, h1_result, h2_result, weight) VALUES
      (v_sheet_id, 'team', 1, '(Hutrigel-MA) 스킨부스터 원료 생산(제형연구용, 혼합, 단독)', '- 연간 30 배치 생산 완료', '- 16 배치 생산 완료 (~06월)', '', 0.1000),
      (v_sheet_id, 'team', 2, '(Hutrigel-MU) 의료기기 목적 공정 개발', '- 순도 개선 목적 공정 개발
- 바이러스클리어런스 목적 공정 개발', '- 기존 공정 기준 바이러스클리어런스 두 업체 미팅 완료.
- 씨어스 샘플 수령(07/20)이 지연되어 예비실험 지연
- 멸균(EO가스, 전자빔) 진행 후 분석한 뒤 예비실험 진행 검토 예정
- 순도 개선 목적 예비실험 진행 중(배양액 depth filteration)
- 규제기관 허가를 위한 적용 가능  공정 순서 확립 중', '', 0.1000),
      (v_sheet_id, 'team', 3, '(Hutrigel-MA) 제조 공정 스케일업 및 제조방법 변경', '- 현 시설에서 제조공정 2배 스케일업 완료
- TFF 방법으로 변경을 통한 제조시간 단축 및 원가 절감', '- 염침전 방법 현 보유장비 기준 주 2회 생산 계획
- 염침전 방법 대비 기간 단축 (3주 > 1일)
- Scale up 및 추가 기간 단축을 위한 업체 선정', '', 0.2500),
      (v_sheet_id, 'team', 4, 'BleeFix 제조 (GMP심사용)', '- GMP 심사용 1 lot 제조', '1 lot 제조 완료 후 관련 문서 작성 중.', '제조계획 없음', 0.0500),
      (v_sheet_id, 'collab', 1, '업스트림팀 - 공정 개선 협업', '- Hutrigel-MA 및 MU 업,다운스트림 공동 공정 개선', '- 제조방법 변경 및 배양공정 개선 제안', '', 0.1000),
      (v_sheet_id, 'collab', 2, 'QA - Hutrigel-MA/MU 제조관련 문서(작업표준서, 제조기록서 등) 작성', '- Hutrigel-MA/MU 제조관련 요청 문서 작성', '- Hutrigel-MA 목적 SOP(염침전) 초안 작성 및 전달 완료
- 제조기록서 양식 작성 완료', '', 0.1000);
  END IF;

  -- 개인 시트: 다운스트림팀 / 이세훈 (4개 항목)
  SELECT id INTO v_owner_id FROM public.profiles WHERE lower(email) = 'sehoonlee@hlbcell.co.kr';
  SELECT id INTO v_eval_id FROM public.profiles WHERE lower(email) = 'rhjeong@hlbcell.co.kr';

  INSERT INTO public.mbo_sheets (eval_year, team_id, scope, owner_id, evaluator_id, status)
  VALUES (2026, v_team_id, 'personal', v_owner_id, v_eval_id, 'draft')
  ON CONFLICT (eval_year, team_id, owner_id) WHERE scope = 'personal' DO NOTHING;

  SELECT id INTO v_sheet_id FROM public.mbo_sheets WHERE eval_year = 2026 AND team_id = v_team_id AND owner_id = v_owner_id AND scope = 'personal';

  IF NOT EXISTS (SELECT 1 FROM public.mbo_items WHERE sheet_id = v_sheet_id) THEN
    INSERT INTO public.mbo_items (sheet_id, category, item_no, goal, plan, h1_result, h2_result, weight) VALUES
      (v_sheet_id, 'personal', 1, '(Hutrigel-MA) 스킨부스터 원료 생산(제형연구용, 혼합, 단독)', '- 원료생산 업무 지원', '- 원료생산 SOP 초안 작성 후 전달.
- 원료 생산업무 지원 수행', '', 0.0500),
      (v_sheet_id, 'personal', 2, '(Hutrigel-MU) 의료기기 목적 공정 개발', '- 순도 개선 목적 공정 개발 (TFF 및 정제방법으로 변경)
- 바이러스클리어런스 목적 공정 개발', '- 단위공정 선정 및 멸균공정 제외 예비테스트 진행 완료. 의료기기 목적 생산방법 전면 변경 예정으로, 재확인 필요
- 바이러스클리어런스 스터디 2곳 미팅 완료 및 예비실험 예정
- 예비실험 진행 중(배양액 filteration)
- HPLC 분석 진행 및 HLB생명과학 장비 검토 완료, 교육 예정', '', 0.0500),
      (v_sheet_id, 'personal', 3, '(Hutrigel-MA) 제조공정 스케일업 + 기간 단축 위한 제조방법 변경', '- 제조공정을 현재 생산 capacity 대비 효율적으로 증가 및 제조기간 단축을 위해 TFF로 생산방법을 변경함', '- Lab scale 장비를 통한 가능성 확인 (기간 단축 3주->1일)
- Scale up을 위한 업체 contact, 예비실험 진행 예정', '', 0.1500),
      (v_sheet_id, 'personal', 4, '공정개선', '- 개선 제안 2회, 1건 이상 채택', '- Hutrigel-MU 허가 목적 순도개선 필요성 제안 후 진행 중', '', 0.0500);
  END IF;

  -- 개인 시트: 다운스트림팀 / 김영하 (4개 항목)
  SELECT id INTO v_owner_id FROM public.profiles WHERE lower(email) = 'yhkim0824@hlbcell.co.kr';
  SELECT id INTO v_eval_id FROM public.profiles WHERE lower(email) = 'rhjeong@hlbcell.co.kr';

  INSERT INTO public.mbo_sheets (eval_year, team_id, scope, owner_id, evaluator_id, status)
  VALUES (2026, v_team_id, 'personal', v_owner_id, v_eval_id, 'draft')
  ON CONFLICT (eval_year, team_id, owner_id) WHERE scope = 'personal' DO NOTHING;

  SELECT id INTO v_sheet_id FROM public.mbo_sheets WHERE eval_year = 2026 AND team_id = v_team_id AND owner_id = v_owner_id AND scope = 'personal';

  IF NOT EXISTS (SELECT 1 FROM public.mbo_items WHERE sheet_id = v_sheet_id) THEN
    INSERT INTO public.mbo_items (sheet_id, category, item_no, goal, plan, h1_result, h2_result, weight) VALUES
      (v_sheet_id, 'personal', 1, '(Hutrigel-MA) 스킨부스터 원료 생산', '- 염침전 방식으로 연간 목표 생산 배치:', '16 배치 생산 완료 (01월~06월)', '', 0.1500),
      (v_sheet_id, 'personal', 2, 'BleeFix 제조 (GMP심사용)', '- GMP 심사용 1 lot 제조', '1 lot 제조 완료 후 관련 문서 작성 중.', '제조 계획 없음.', 0.0500),
      (v_sheet_id, 'personal', 3, '제조소 환경 관리', '- 공조기 관리, 방충방서 관리, 환경모니터링 등을 통한 제조소 환경 유지 관리', '제조소 환경 관리 양호.', '', 0.0500),
      (v_sheet_id, 'personal', 4, '개선 제안', '- 개선 제안 2회, 1건 이상 채택', '제안 없음.', '', 0.0500);
  END IF;

  -- ------------------------------------------------------------------------
  -- 팀: QRA팀
  -- ------------------------------------------------------------------------
  SELECT id INTO v_team_id FROM public.teams WHERE name = 'QRA팀';
  SELECT id INTO v_owner_id FROM public.profiles WHERE lower(email) = 'jelee@hlbcell.co.kr';

  INSERT INTO public.mbo_sheets (eval_year, team_id, scope, owner_id, evaluator_id, status)
  VALUES (2026, v_team_id, 'team', v_owner_id, v_ceo_id, 'draft')
  ON CONFLICT (eval_year, team_id) WHERE scope = 'team' DO NOTHING;

  SELECT id INTO v_sheet_id FROM public.mbo_sheets WHERE eval_year = 2026 AND team_id = v_team_id AND scope = 'team';

  IF NOT EXISTS (SELECT 1 FROM public.mbo_items WHERE sheet_id = v_sheet_id) THEN
    INSERT INTO public.mbo_items (sheet_id, category, item_no, goal, plan, h1_result, h2_result, weight) VALUES
      (v_sheet_id, 'team', 1, 'BleeFix 제조허가 취득 및 생산 제품 품질자료 준비', '- 제조허가 보완 자료 기한 내 제출 및 허가 완료
- 생산 제품 품질자료 준비 및 안정성시험 완료', '제조허가 보완 자료 제출 및 허가 취득 완료
- 시험규격: 완제품 품질일관성 자료 
- 안정성시험: 시험항목추가 및 제외근거 자료
- 물리화학적특성: 용출조건 타당성 자료', '', 0.1500),
      (v_sheet_id, 'team', 2, 'BleeFix 국내 출시 기반 확보', '- 치료재료 급여 등재 완료', '- 치료재료 등재 준비 및 신청 완료', '', 0.0500),
      (v_sheet_id, 'team', 3, 'Hutrigel-MA 제조용 원료 수출 문서 구축', '- 신규 INCI 관련 ICID 등재 제출 자료 작성
- 수출 대상 원료의 제품표준서, SDS 작성 및 CoA 발행
- 제조 및 품질문서 체계 구축', '- 기존 ICID 등재 보완 대응 및 신규 INCI 수령 완료(2건)
- 신규 INCI 관련 ICID 등재(cellore) 제출 자료 작성 및 신청 완료
- 제형연구용 원료 CoA 발행 완료
- 제조 및 품질문서 체계 구축 중', '', 0.1000),
      (v_sheet_id, 'team', 4, 'Cellore ODM 완제품 수출 및 해외 규제 대응', '- 제품별 수출 규제문서 구축 및 대상국 규제 대응
- ODM 제조·품질관리 위수탁계약 및 품질협약 정비
- 제조·시험·출하 관련 품질문서의 적정성 및 문서 간 정합성 검토', '- 수출국 관련 규제 조사 및 분석', '', 0.1500),
      (v_sheet_id, 'team', 5, 'Hutrigel-MU(의료기기) 제품 개발 및 인허가 전략 수립', '- 개발 방향에 따른 규제 환경 조사 및 분석
- 의료기기 개발·허가에 필요한 제출자료의 요건 및 적정성 검토', '- 개발 방향에 따른 시장동향 분석 및 인허가 수립 보고서 입수', '', 0.0500),
      (v_sheet_id, 'collab', 1, 'Hutrigel-MA(Cellore)_사업화를 위한 규제 협업', '- 연구, 생산, 품질, 개발부서와 사업화 관련 규제요건 사전 검토
- 부서별 요청 규제 이슈 검토 및 전략 수립', '- Cellore 패키지 관련 규제요건 사전 검토 (ICID, IFU, 계약서 등)
- 세포원 유래 관련 사전 검토
- 신규 파이프라인 구축을 위한 품목 확인 및 검토', '', 0.1500),
      (v_sheet_id, 'collab', 2, 'Hutrigel-MU개발 자문(GMP) 지원', '- QA-외부 컨설팅 간 RA 협업 커뮤니케이션 수행', '- 외부 컨설팅 간 RA 대면미팅 및 관련 자문 수행', '', 0.0500);
  END IF;

  -- 개인 시트: QRA팀 / 이지혜 (5개 항목)
  SELECT id INTO v_owner_id FROM public.profiles WHERE lower(email) = 'jihyelee@hlbcell.co.kr';
  SELECT id INTO v_eval_id FROM public.profiles WHERE lower(email) = 'jelee@hlbcell.co.kr';

  INSERT INTO public.mbo_sheets (eval_year, team_id, scope, owner_id, evaluator_id, status)
  VALUES (2026, v_team_id, 'personal', v_owner_id, v_eval_id, 'draft')
  ON CONFLICT (eval_year, team_id, owner_id) WHERE scope = 'personal' DO NOTHING;

  SELECT id INTO v_sheet_id FROM public.mbo_sheets WHERE eval_year = 2026 AND team_id = v_team_id AND owner_id = v_owner_id AND scope = 'personal';

  IF NOT EXISTS (SELECT 1 FROM public.mbo_items WHERE sheet_id = v_sheet_id) THEN
    INSERT INTO public.mbo_items (sheet_id, category, item_no, goal, plan, h1_result, h2_result, weight) VALUES
      (v_sheet_id, 'personal', 1, 'BleeFix 국내 출시 기반 확보', '- 품목허가 신청 및 최종 허가증 수령
- 치료재료 등재 준비 및 신청
- 심평원 심의 대응 및 급여 등재 추진', '- 품목허가 신청 및 최종 허가증 수령 완료
- 치료재료 등재 준비 및 신청 완료', '', 0.0500),
      (v_sheet_id, 'personal', 2, 'Hutrigel-MA  제조용 원료 수출 문서 구축', '- 신규 INCI 관련 ICID 등재 제출 자료 작성
- 신청에 필요한 규제자료 검토, 보완 대응', '- 기존 ICID 등재 보완 대응 및 신규 INCI 수령 완료(2건)
- 신규 INCI 관련 ICID 등재(cellore) 제출 자료 작성 및 신청 완료', '', 0.0500),
      (v_sheet_id, 'personal', 3, 'Cellore ODM 완제품 수출 문서 구축 및 해외 규제 대응', '- 수출국에 따른 법령 검토 및 전략 수립
- 규제 관련 조사 및 분석, 제출자료 준비', '- 수출국 관련 규제 조사 및 분석', '', 0.0500),
      (v_sheet_id, 'personal', 4, 'Hutrigel-MU(의료기기) 제품 개발 및 인허가 전략 수립', '- 품목분류, 사용목적 및 적용 인허가 검토
- 원재료 특성을 고려한 성능, 안정성, 안전성 시험 요구사항 검토
- 개발 방향에 따른 제출자료 준비 및 로드맵 수립', '- 개발 방향에 따른 시장동향 분석 및 인허가 수립 보고서 입수', '', 0.1000),
      (v_sheet_id, 'personal', 5, '전문 교육 이수', '- 의료기기 인허가 및 관련 전문교육 2회 이상 이수
- 화장품 해외 수출 규제 관련 교육 2회 이상 이수', '- 의료기기 인허가 전문교육 2회 완료
- 화장품 해외 수출 규제 교육 1회 완료', '', 0.0500);
  END IF;

  -- ------------------------------------------------------------------------
  -- 팀: QC팀
  -- ------------------------------------------------------------------------
  SELECT id INTO v_team_id FROM public.teams WHERE name = 'QC팀';
  SELECT id INTO v_owner_id FROM public.profiles WHERE lower(email) = 'eyha@hlbcell.co.kr';

  INSERT INTO public.mbo_sheets (eval_year, team_id, scope, owner_id, evaluator_id, status)
  VALUES (2026, v_team_id, 'team', v_owner_id, v_ceo_id, 'draft')
  ON CONFLICT (eval_year, team_id) WHERE scope = 'team' DO NOTHING;

  SELECT id INTO v_sheet_id FROM public.mbo_sheets WHERE eval_year = 2026 AND team_id = v_team_id AND scope = 'team';

  IF NOT EXISTS (SELECT 1 FROM public.mbo_items WHERE sheet_id = v_sheet_id) THEN
    INSERT INTO public.mbo_items (sheet_id, category, item_no, goal, plan, h1_result, h2_result, weight) VALUES
      (v_sheet_id, 'team', 1, 'BleeFix 제조허가 보완 자료 제출 및 허가 취득', '제조허가 보완 자료 기한 내 제출 및 허가 완료
 시험규격: 완제품 품질일관성 자료 준비
 안정성시험: 시험항목추가 및 제외근거 자료 준비
 물리화학적특성: 용출조건 타당성 자료 준비', '', '', 0.1500),
      (v_sheet_id, 'team', 2, 'BleeFix GMP 정기심사 준비 및 심사 대응 완료', 'GMP 정기심사 관련 품질자료 준비 완료
 생산제품 품질관리: 공정검사, 완제품검사
 멸균공정 유효성 재확인(멸균선량감사)
 물리화학적 특성시험
 안정성시험(24개월): 유효기간 연장
 장비 등 기타 문서 준비', '', '', 0.0500),
      (v_sheet_id, 'team', 3, 'BleeFix 원재료(PL) 변경허가 자료 준비 (원료 동등성 입증)', '원료(PL) 물리화학적 동등성 자료 준비 완료', '', '', 0.0200),
      (v_sheet_id, 'team', 4, 'HutrigelMA 상업화 목적 문서화 작업 완료', '상업화 목적 문서화 작업 기한 내 완료
 시험방법서, 시험기록서, 시험성적서, 품질관리기준서 작성', '', '', 0.0500),
      (v_sheet_id, 'team', 5, 'HutrigelMA (제조용 원료) 품질검사 기한 내 완료 및 COA 발행', '품질검사 기한 내 완료
 원료(1X 배양액) 품질검사
 제조용 원료(농축액) 품질검사 및 COA 발행', '', '', 0.1000),
      (v_sheet_id, 'team', 6, 'HutrigelMA (제조용 원료) 안정성시험(9, 12, 18개월) 완료', '유효기간설정 2년 목표: 시점별 안정성시험(9, 12,18개월) 수행', '', '', 0.0300),
      (v_sheet_id, 'team', 7, 'HutrigelMA (OEM 완제) 품질시험법 도입 및 시험 수행 체계 구축 완료', '완제 품질시험 및 내부 확인 시험(시험법 선정 및 SOP 제정)', '', '', 0.0500),
      (v_sheet_id, 'team', 8, 'HutrigelMU 원료 세포원 관리 및 제품 특성 기반 시험규격(안) 수립', '의료기기 원료 세포원 세포은행 특성분석 범위 설정 및 시험
   (외래성 바이러스 부정시험 변경계약)
 의료기기 완제 시험규격(안) 수립', '', '', 0.0500),
      (v_sheet_id, 'collab', 1, '생산 연계 품질시험 협업 수행 및 일정 준수율 확보 (공정개발 샘플 분석)', '주 단위 검체 취합 및 시험 일정 운영 
 공정개발 샘플 주요 성분 분석 수행 및 결과 공유
  (단백질, 라미닌, 파이브로넥틴, 총 콜라겐)', '', '', 0.1000),
      (v_sheet_id, 'collab', 2, 'GMP 정기심사 협업 대응 및 품질자료 제공 (QA/생산)', 'GMP 정기심사 관련 품질자료 사전 준비 및 검토', '', '', 0.0500),
      (v_sheet_id, 'collab', 3, '개발 및 허가 대응 협업 (규제에 대한 효율적 대응 방안 확보) (개발/RA/QA)', '허가 대응 필요 자료 사전 정의 및 시험규격 설정 협의', '', '', 0.0500);
  END IF;

  -- 개인 시트: QC팀 / 김민경 (7개 항목)
  SELECT id INTO v_owner_id FROM public.profiles WHERE lower(email) = 'minkyung.kim@hlbcell.co.kr';
  SELECT id INTO v_eval_id FROM public.profiles WHERE lower(email) = 'eyha@hlbcell.co.kr';

  INSERT INTO public.mbo_sheets (eval_year, team_id, scope, owner_id, evaluator_id, status)
  VALUES (2026, v_team_id, 'personal', v_owner_id, v_eval_id, 'draft')
  ON CONFLICT (eval_year, team_id, owner_id) WHERE scope = 'personal' DO NOTHING;

  SELECT id INTO v_sheet_id FROM public.mbo_sheets WHERE eval_year = 2026 AND team_id = v_team_id AND owner_id = v_owner_id AND scope = 'personal';

  IF NOT EXISTS (SELECT 1 FROM public.mbo_items WHERE sheet_id = v_sheet_id) THEN
    INSERT INTO public.mbo_items (sheet_id, category, item_no, goal, plan, h1_result, h2_result, weight) VALUES
      (v_sheet_id, 'personal', 1, 'HutrigelMA (제조용 원료) 상업화 목적 품질문서 작성', 'HutrigelMA 시험방법서 수정(양식 통합 등) 및 작성', '', '', 0.0400),
      (v_sheet_id, 'personal', 2, 'HutrigelMA (제조용 원료) 생산에 사용하는 배지 적합성 검사 완료', '증식/생산배지 배치별 공정검사(마이코플라스마 부정시험, PCR)를 통한 생산에 사용하는 배지 적합성 검사 기한 내 완료', '', '', 0.0400),
      (v_sheet_id, 'personal', 3, 'HutrigelMA (제조용 원료) 품질검사 완료', '원료(1X 배양액) 품질검사: 성상, 무균(MF), 마이코, 단백질 함량, pH, 삼투압 검사 완료
 제조용 원료(농축액) 품질검사: 단백질(Bradford, BCA assay) 및 Fibronectin 함량시험 등 수행', '', '', 0.0800),
      (v_sheet_id, 'personal', 4, 'HutrigelMA  (제조용 원료) 안정성시험(12, 18개월) 완료', '시점별 안정성시험(12,18개월) 을 통한 유효기간확인 및 데이터 정리', '', '', 0.0400),
      (v_sheet_id, 'personal', 5, 'HutrigelMA (OEM 완제) 내부 확인 시험 습득 및 수행', '내부 확인 시험 습득 및 수행 완료', '', '', 0.0300),
      (v_sheet_id, 'personal', 6, 'HutrigelMU 원료 세포원 세포은행 특성분석 수행 및 문서화 작업', '제조용세포은행(WCB) 세포특성분석 수행(위탁시험 의뢰 포함) 및 문서 작성', '', '', 0.0500),
      (v_sheet_id, 'personal', 7, '품질관리 역량 강화를 위한 교육 이수 (연 1건 이상)', '연구실 안전 교육 및 품질관리교육 이수', '', '', 0.0200);
  END IF;

  -- 개인 시트: QC팀 / 문소윤 (6개 항목)
  SELECT id INTO v_owner_id FROM public.profiles WHERE lower(email) = lower(trim(v_moon_email));
  SELECT id INTO v_eval_id FROM public.profiles WHERE lower(email) = 'eyha@hlbcell.co.kr';

  INSERT INTO public.mbo_sheets (eval_year, team_id, scope, owner_id, evaluator_id, status)
  VALUES (2026, v_team_id, 'personal', v_owner_id, v_eval_id, 'draft')
  ON CONFLICT (eval_year, team_id, owner_id) WHERE scope = 'personal' DO NOTHING;

  SELECT id INTO v_sheet_id FROM public.mbo_sheets WHERE eval_year = 2026 AND team_id = v_team_id AND owner_id = v_owner_id AND scope = 'personal';

  IF NOT EXISTS (SELECT 1 FROM public.mbo_items WHERE sheet_id = v_sheet_id) THEN
    INSERT INTO public.mbo_items (sheet_id, category, item_no, goal, plan, h1_result, h2_result, weight) VALUES
      (v_sheet_id, 'personal', 1, 'HutrigelMA (제조용 원료) 상업화 목적 품질문서 작성 완료', 'HutrigelMA 시험방법서, 시험기록서, 품질관리기준서 작성 완료', '', '', 0.0700),
      (v_sheet_id, 'personal', 2, 'HutrigelMA (원료 및 제조용 원료) 품질검사 의뢰 건 완료', '원료(1X배양액) 품질검사: 마이코플라스마 부정시험(RealTime PCR) 등 완료
 제조용원료(농축액) 품질검사: pH, 삼투압, 엔도톡신, 마이코, 함량시험(라미닌, 총콜라겐)
  순도시험(dsDNA, Betaactin, FBS, Gentamicin, hEGF, Hydrocortisone, 인슐린) 시험 완료', '', '', 0.0800),
      (v_sheet_id, 'personal', 3, 'HutrigelMA (제조용 원료) 안정성 시험(9,12,18개월) 시험 수행 및 데이터 관리', '시점별 안정성 시험(9,12,18개월) 수행 완료 및 결과데이터 관리', '', '', 0.0400),
      (v_sheet_id, 'personal', 4, 'HutrigelMA (OEM 완제) 품질시험 수행 및 내부 수립 시험방법서 작성', '완제 품질시험(엔도톡신, 삼투압, pH) 수행 및 내부 수립 시험 방법서 작성 완료', '', '', 0.0500),
      (v_sheet_id, 'personal', 5, 'HutrigelMU 원료 세포원 세포은행 특성 분석 범위 설정 및 시험', '세포은행 특성분석 (확인, 불순물 시험(TE7, PanCK) 등) 시험 완료', '', '', 0.0400),
      (v_sheet_id, 'personal', 6, '품질관리 역량 강화를 위한 교육 이수 (연 1건 이상)', '품질관리 관련 교육 이수 완료', '', '', 0.0200);
  END IF;

  PERFORM set_config('app.skip_audit', 'off', true);
  RAISE NOTICE '2026년 MBO 초기 시드 데이터 적재가 완료되었습니다 (6개 팀, 17개 소속, 17개 시트).';
END $$;
