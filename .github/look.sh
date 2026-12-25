clear='/^        slide:/s/(i) => { if (i === 2)/(i) => { if (contact > 0 \&\& i > contact) m.players[20].pos.z = 30; if (i === 2)/'
sed -e "$clear" tools/action-strips.mjs > tools/alone-strips.mjs
sed -e "$clear" -e 's/camera.fov = high ? 44 : 36/camera.fov = 17/' -e 's/camera.lookAt(at2.x + fx \* 0.2, high ? 1.38 : 0.86, at2.z + fz \* 0.2)/camera.lookAt(at2.x + fx * 0.1, 0.3, at2.z + fz * 0.1)/' tools/action-strips.mjs > tools/feet-strips.mjs
grep -c 'contact > 0 &&' tools/alone-strips.mjs
export AT=3,5,7,9,11,12,13,14,15,16,17,18,19,21,23,25,27,30 CELL=440
node tools/alone-strips.mjs shots/a slide &
node tools/feet-strips.mjs shots/feet slide &
sed -e 's/side: \[0.15, 2.9\]/side: [0.15, -2.9]/' tools/feet-strips.mjs > tools/feet2-strips.mjs
VIEWS=side node tools/feet2-strips.mjs shots/feet2 slide &
wait
