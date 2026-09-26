# 학생 비활성화 · 휴강 학생 등단 — 검토 인계

## 구현 범위

- 학기별 `term_students.active` 사용. 학생 DB 활성/비활성/전체 필터, 재활성화, 조 카드 비활성화.
- 관리자 전용 PATCH + `set_term_student_active` RPC: 수정 시각 충돌 검사, 행 잠금, 감사 기록.
- 활성 인원만 조 통계·자동 편성·출결 입력·신규 등단 후보로 사용. 기존 조 버전/출결/등단 이력은 삭제하지 않음.
- 관리자 출결의 비활성 학생 보기는 학기 전체 읽기 전용. 다시 조를 편성해도 비활성 학생의 출결 조회 가능.
- 기존 등단표는 그대로 표시. 오늘 이후 표에 비활성 학생이 있으면 재확정 경고. 인도자/배정을 직접 제거한 후 저장해야 함.
- 휴강의 `includeStudentsWhenCancelled` 기본 false. 활성 SINGER만 출결 없이 후보로 사용. SESSION 제외, EXCLUDE_STAGE 적용. 출석 행을 생성하지 않음.
- 스탭 전용과 학생 포함은 상호 배타적. 모드 변경 시 재배정 필요. 목표 인원/비율/연속 등단 알고리즘은 유지.
- 후보 계산은 `src/domain/stage-eligibility.ts`를 generate/draft/confirm/UI가 공유. DB 저장 및 확정에서도 재검사.
- 임포트는 기존 행을 갱신하지 않음. 기존 학생(비활성 포함)의 이름/내부 ID 중복은 기존 검토 오류 흐름으로 유지.

## 검증

- 도메인 테스트 49개 통과 (기존 45 + 후보 정책 3 + 미저장 조 편성 보존 1).
- lint, TypeScript, Next.js production build 통과한 깨끗한 임시 복사본으로 검증.
- PGlite 격리 PostgreSQL: 전체 마이그레이션 적용, 휴강 기본 거절/옵트인 학생·학생 인도자 허용, 출결 미생성, 비활성 학생 초안/확정/출결 차단, 과거 기록 보존, revision 충돌, 재활성화, 일반 주차 출결 필수, 세션 제외, 일반 스탭 상태 변경 거절 검증.
- 실행: `PGLITE_MODULE=/absolute/path/to/@electric-sql/pglite/dist/index.js node scripts/test-student-activity-db.mjs`. 임시 패키지는 앱 의존성에 추가하지 않았음.
- 원본 `.next`의 중복 생성 파일 때문에 깨끗한 복사본 사용. 중복 API `[id]/route.ts`는 동일 기능 `[termId]/route.ts`와 충돌해 백업 후 제거. 백업: `/private/tmp/woori-activity-check.Nx6tOY/legacy-term-route.ts.backup`.

## 검토 지적 수정 완료

- 일반 스탭의 과거 등단표에서 비활성 학생 이름이 사라지는 문제: `get_stage_student_names` RPC로 접근 가능한 등단 계획에 기록된 학생의 이름만 조회. 학생 테이블 전체 접근 권한은 확대하지 않음. 과거 확정본의 반에서 예배하기 목록도 보존.
- 출결 UPDATE 우회: 학생 ID 및 주차 ID 변경을 DB 트리거에서 거절하고 UPDATE/DELETE는 원래 학생의 활성 상태를 검사.
- 조 화면 비활성화 시 미저장 변경 소실: 전체 재조회 대신 해당 학생만 로컬 상태에서 제거. 학생 이동·담당 스탭·조 이름·인원 설정은 유지.
- 격리 DB에서 실제 authenticated 역할로 일반 스탭의 제한된 이름 조회, 다른 계획/대기 계정 차단, 직접 학생 테이블 접근 제한 유지, 출결 소유자/주차 변경 차단을 추가 검증.

## 배포 전 남은 확인

1. 새 마이그레이션 `202609260009_student_activity_cancelled_stage.sql` → `202609260010_activity_review_fixes.sql` 순서로 적용. 새 API는 010의 이름 조회 RPC를 사용하므로 반드시 DB 적용 후 코드 배포.
2. 실제 로그인 브라우저의 비활성화/재활성화/출결 읽기 전용/휴강 모드 전환 UX는 아직 미검증.
3. Supabase 실제 RLS·동시 트랜잭션 검증 필요 (PGlite 테스트는 Supabase auth/storage 최소 스텁과 합성 데이터 사용).
4. `npm run db:generate` 시도했으나 CLI의 사용자 디렉터리 telemetry 쓰기 권한에서 실패. 타입 생성 스크립트는 실패 시 기존 파일을 손상시키지 않도록 변경. 검토 후 마이그레이션 적용 환경에서 생성 및 검토 필요.
5. 2026-09-26 운영 DB에 009 → 010 적용 완료. 적용 전 `release_backup_20260926.snapshot`에 public 테이블 24개 데이터와 함수 21개 정의 보관 (anon/authenticated 접근 차단). 적용 후 모든 테이블을 JSON 정렬 비교하여 데이터 불변 확인: 학생 34명, 출결 132건, 등단 버전 71건. 새 함수 및 트리거 2개 확인.
6. 운영 적용 후 타입 재생성을 재시도했으나 Supabase CLI 인증이 없어 실패. 기존 타입 파일은 보존. 이 변경은 테이블 열 추가 없이 함수/트리거를 추가하며 현재 비타입 Supabase 클라이언트의 타입 검사·빌드는 통과함.
