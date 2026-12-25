# The match suite and a phone tour, side by side.
npm run test:browser -- match > shots/match.txt 2>&1 & a=$!
node tools/tour.mjs shots/phone 844 390 touch > shots/phone.txt 2>&1 & b=$!
wait $a; one=$?; wait $b; two=$?
tail -30 shots/match.txt shots/phone.txt
exit $((one + two))
