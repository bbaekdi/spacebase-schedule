#!/usr/bin/env bash
# 자동 점검(QA): 모든 시험을 차례로 돌리고 쉬운 말 보고서를 만든다.
#   실행: bash tools/qa-run.sh [결과 폴더]      (기본 qa-out)
#   결과: <폴더>/report.md (보고서), results.tsv (시험별 결과), logs/ (자세한 기록), shots/ (스크린샷)
# 연습용 Firebase(에뮬레이터)와 시험용 가짜 데이터만 쓴다. 실제 Firebase·실제 회사 데이터는 건드리지 않는다.
# 필요: Node, Java, Python3, Playwright(chromium). firebase-tools 는 처음 한 번 임시 폴더에 설치한다.
cd "$(dirname "$0")/.." || exit 1
OUT="${1:-qa-out}"; mkdir -p "$OUT/shots" "$OUT/logs"; OUT="$(cd "$OUT" && pwd)"
export QA_OUT="$OUT"
T="${SB_TEST_DIR:-${TMPDIR:-/tmp}/sb-rules-test}"
if [ ! -x "$T/node_modules/.bin/firebase" ]; then
  mkdir -p "$T" && (cd "$T" && npm init -y >/dev/null && npm i --silent firebase-tools@13 firebase@10.14.1 @firebase/rules-unit-testing@3)
fi
export PATH="$T/node_modules/.bin:$PATH"
: > "$OUT/results.tsv"
date -u +%s > "$OUT/started"

source tools/qa-lib.sh   # run_step: 시험 하나를 돌려 결과를 results.tsv 에 적는다

# 일부 시험만 돌리려면:  QA_ONLY="e2e-site e2e-memo" bash tools/qa-run.sh 폴더   (이름은 results.tsv 의 첫 칸)
if [ -z "$QA_ONLY" ]; then
echo "== 1. 올리기 전 검사 · 알림 누르기(서비스 워커) =="
run_step check 120 bash tools/check.sh
run_step sw-click 120 node tools/test/sw-click.test.mjs

echo "== 2. Firebase 규칙(누가 읽고 쓸 수 있는지) =="
run_step rules 300 bash tools/test-rules.sh
fi

echo "== 3. 화면·알림 서버 시험 (연습용 Firebase) =="
(cd public && exec python3 -m http.server 8080 --bind 127.0.0.1 > /dev/null 2>&1) &
HTTP=$!
trap 'kill $HTTP 2>/dev/null' EXIT
sleep 1
firebase emulators:exec --config firebase/firebase.json --only auth,database --project spacebase-schedule "bash tools/qa-inner.sh" > "$OUT/logs/_emulator.log" 2>&1
code=$?
[ "$code" != 0 ] && echo "  (에뮬레이터 종료 코드 $code — logs/_emulator.log 참고)"
date -u +%s > "$OUT/finished"
node tools/qa-report.mjs "$OUT"
echo "보고서: $OUT/report.md"
# 하나라도 실패하면 실패 코드 (자동 실행에서 이슈 상태를 정하는 데 씀)
if grep -qP '\t(실패|멈춤)\t' "$OUT/results.tsv"; then exit 1; fi
exit 0
