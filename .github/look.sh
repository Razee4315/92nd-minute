AT=3,5,7,9,11,13,15,17,19,21,23,25,27,30 CELL=440 node tools/action-strips.mjs shots/a slide &
sed -e 's/camera.fov = high ? 44 : 36/camera.fov = 17/' -e 's/camera.lookAt(at2.x + fx \* 0.2, high ? 1.38 : 0.86, at2.z + fz \* 0.2)/camera.lookAt(at2.x + fx * 0.1, 0.3, at2.z + fz * 0.1)/' tools/action-strips.mjs > tools/feet-strips.mjs
AT=3,5,7,9,11,13,15,17,19,21,23,25,27,30 CELL=440 node tools/feet-strips.mjs shots/feet slide &
wait
