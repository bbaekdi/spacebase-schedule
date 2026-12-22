# 자동 점검 도우미 (tools/qa-run.sh, tools/qa-inner.sh 가 불러 쓴다)
# run_step <이름> <제한 시간(초)> <명령...>
#   시험 하나를 돌려 results.tsv 에 한 줄 적는다:  이름 <탭> 상태(통과/실패/멈춤) <탭> 통과수 <탭> 실패수 <탭> 걸린 초
run_step() {
  local name="$1" limit="$2"; shift 2
  local log="$QA_OUT/logs/$name.log" s e code ok bad st
  s=$(date +%s); timeout "$limit" "$@" > "$log" 2>&1; code=$?; e=$(date +%s)
  ok=$(grep -c '^✓' "$log"); bad=$(grep -c '^✗' "$log")
  st="통과"
  if [ "$code" = 124 ]; then st="멈춤"; elif [ "$code" != 0 ] || [ "$bad" -gt 0 ]; then st="실패"; fi
  printf '%s\t%s\t%s\t%s\t%s\n' "$name" "$st" "$ok" "$bad" "$((e - s))" >> "$QA_OUT/results.tsv"
  echo "  [$st] $name (통과 $ok / 실패 $bad, $((e - s))초)"
}
