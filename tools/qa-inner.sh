#!/usr/bin/env bash
# 에뮬레이터 안에서 시험을 차례로 돌린다 (tools/qa-run.sh 가 부른다). 직접 실행하지 않는다.
cd "$(dirname "$0")/.." || exit 1
source tools/qa-lib.sh
SHOTS="$QA_OUT/shots"

# 화면 시험(Playwright): 시험마다 가짜 데이터를 새로 깔고 돌린다
e2e() { run_step "$1" "${2:-300}" bash -c "node tools/test/emu-seed.mjs >/dev/null && node tools/test/$1.cjs '$SHOTS'"; }
# 알림·보관 서버 시험(.mjs): 에뮬레이터만 있으면 됨
mjs() { run_step "$1" "${2:-180}" bash -c "node tools/test/emu-seed.mjs >/dev/null && node tools/test/$1.test.mjs"; }

want() { [ -z "$QA_ONLY" ] || [[ " $QA_ONLY " == *" $1 "* ]]; }   # QA_ONLY="e2e-site e2e-memo" 처럼 일부만 돌릴 수 있다
for t in e2e-auth e2e-calendar e2e-notify e2e-notify-click e2e-band e2e-anon e2e-bandfile e2e-folder e2e-photo e2e-react e2e-request e2e-unread e2e-site e2e-gcal e2e-todo e2e-memo e2e-mobile e2e-phone e2e-print; do
  want "$t" && e2e "$t"
done
for t in push calwatch agent anon drive ops; do
  want "$t" && mjs "$t"
done
