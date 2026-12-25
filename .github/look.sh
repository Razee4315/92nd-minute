git fetch -q --depth 1 origin e7b5f37a 2>/dev/null || git fetch -q --depth 2 origin polish/match-feel-2026-12-25
git worktree add -q before origin/polish/match-feel-2026-12-25 2>/dev/null || git worktree add -q before FETCH_HEAD
cp tools/action-strips.mjs before/tools/action-strips.mjs
npx vite before --host 127.0.0.1 --port 4392 --strictPort > shots/before.log 2>&1 &
for i in $(seq 60); do curl -sf -o /dev/null http://127.0.0.1:4392/ && break; sleep 1; done
AT=3,5,7,9,11,13,14,15,16,17,18,20,22,26 CELL=400 node tools/action-strips.mjs shots/a slide &
AT=0,3,6,9,12,15,18,22 CELL=400 node tools/action-strips.mjs shots/b cross,volley,shot,finesse,driven,tackle &
AT=0,3,6,9,12,15,18,22 CELL=400 MATCH_URL=http://127.0.0.1:4392/ node tools/action-strips.mjs shots/old cross,volley,shot,tackle &
AT=-20,-16,-12,-9,-6,-3,0,3,6,9,14,20 CELL=400 node tools/action-strips.mjs shots/c headerlow,dive &
wait
