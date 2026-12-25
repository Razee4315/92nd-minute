# Which change costs the time on the lowest level: variants of the game on one machine, by turns.
git fetch -q --depth 1 origin main && git worktree add -q v-main FETCH_HEAD
for v in now noaa noshade; do git worktree add -q --detach v-$v HEAD; done
sed -i '' 's/antialias: mobileGpu || limited/antialias: false/' v-noaa/src/stage.ts
sed -i '' 's/antialias: mobileGpu || limited/antialias: false/' v-noshade/src/stage.ts
sed -i '' 's/if (strength < 0.02) return/if (strength < 9) return/' v-noshade/src/playerBatch.ts
grep -c 'antialias: false' v-noaa/src/stage.ts v-noshade/src/stage.ts; grep -c 'strength < 9' v-noshade/src/playerBatch.ts
port=4400
for v in main now noaa noshade; do
  port=$((port+1)); npx vite v-$v --host 127.0.0.1 --port $port --strictPort > shots/$v.log 2>&1 &
done
for q in 4401 4402 4403 4404; do for i in $(seq 60); do curl -sf -o /dev/null http://127.0.0.1:$q/ && break; sleep 1; done; done
for turn in 1 2 3; do port=4400
  for v in main now noaa noshade; do port=$((port+1))
    echo "$v $(MATCH_URL=http://127.0.0.1:$port/ MATCH_GROUND=skardu GRAPHICS_TIERS=0 SAMPLE_SECONDS=12 node tools/frame-test.mjs)" | tee -a shots/speed.txt
  done
done
