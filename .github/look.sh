# The published website, played on a computer and on a phone.
export MATCH_URL=https://razee4315.github.io/92nd-minute/
node tools/tour.mjs shots/desk 1366 768 mouse > shots/desk.txt 2>&1 & a=$!
node tools/tour.mjs shots/phone 844 390 touch > shots/phone.txt 2>&1 & b=$!
wait $a; one=$?; wait $b; two=$?
tail -5 shots/desk.txt shots/phone.txt
exit $((one + two))
