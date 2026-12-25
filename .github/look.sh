# Where the processor's time goes, published game against this one.
git fetch -q --depth 1 origin main && git worktree add -q v-main FETCH_HEAD
npx vite v-main --host 127.0.0.1 --port 4401 --strictPort > shots/main.log 2>&1 &
for i in $(seq 60); do curl -sf -o /dev/null http://127.0.0.1:4401/ && break; sleep 1; done
export MATCH_GROUND=skardu GRAPHICS_TIERS=0 SAMPLE_SECONDS=20 PROFILE=1
MATCH_URL=http://127.0.0.1:4401/ node tools/frame-test.mjs > shots/main.txt
node tools/frame-test.mjs > shots/now.txt
node tools/frame-test.mjs > shots/now2.txt
MATCH_URL=http://127.0.0.1:4401/ node tools/frame-test.mjs > shots/main2.txt
