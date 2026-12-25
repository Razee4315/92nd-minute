clear='/^        slide:/s/(i) => { if (i === 2)/(i) => { if (contact > 0 \&\& i > contact) m.players[20].pos.z = 30; if (i === 2)/'
close='s/camera.fov = high ? 44 : 36/camera.fov = 17/;s/camera.lookAt(at2.x + fx \* 0.2, high ? 1.38 : 0.86, at2.z + fz \* 0.2)/camera.lookAt(at2.x + fx * 0.1, 0.3, at2.z + fz * 0.1)/'
sed -e "$clear" tools/action-strips.mjs > tools/alone-strips.mjs
sed -e "$close" tools/alone-strips.mjs > tools/feet-strips.mjs
sed -e '/^        slide:/s/m.players\[6\]/m.players[9]/g' -e '/^        slide:/s/m.control = 6/m.control = 9/g' -e '/^        slide:/s/d \* 3.2/d * 2.5/' -e '/^        slide:/s/d \* 2, 0)/0, 0)/' tools/feet-strips.mjs > tools/near-strips.mjs
sed -e '/^        slide:/s/m.players\[6\]/m.players[9]/g' -e '/^        slide:/s/m.control = 6/m.control = 9/g' -e '/^        slide:/s/d \* 3.2/d * 2.5/' -e '/^        slide:/s/d \* 2, 0)/0, 0)/' tools/alone-strips.mjs > tools/near2-strips.mjs
export CELL=560
AT=-3,0,2,4,6,8,10,12,14,16,18,19,20,21,22,23,24,26,28,30,32,36 CELL=440 node tools/near-strips.mjs shots/near slide &
AT=-3,0,4,8,12,16,18,20,22,24,26,28,30,32,36,40 CELL=440 node tools/near2-strips.mjs shots/near2 slide &
wait
