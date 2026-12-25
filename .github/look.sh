# The published game and this one on the same machine, by turns, so that the times can be compared.
git fetch -q --depth 1 origin main && git worktree add -q before FETCH_HEAD
npx vite before --host 127.0.0.1 --port 4392 --strictPort > shots/before.log 2>&1 &
for i in $(seq 60); do curl -sf -o /dev/null http://127.0.0.1:4392/ && break; sleep 1; done
for turn in 1 2; do
  echo "BEFORE"; MATCH_URL=http://127.0.0.1:4392/ MATCH_GROUND=skardu node tools/frame-test.mjs | tee -a shots/before.txt
  echo "AFTER"; MATCH_GROUND=skardu node tools/frame-test.mjs | tee -a shots/after.txt
done
