import {athlete} from './athlete'
import {players,ball} from './play'
import {camera,renderer,football,moveLights,shadow} from './stage'
import {render} from './lens'
import {matchBall} from './equipment'
import {effects} from './effects'
const t=Number(new URLSearchParams(location.search).get('time')||0)
const {p,q,v}=ball(t)
const hero=await athlete(players[3])
hero(t)
renderer.setSize(innerWidth,innerHeight);camera.aspect=innerWidth/innerHeight
camera.position.set(92.87,.56,1.33)
camera.fov=32
camera.lookAt(91.28,.842,-2.26)
camera.updateProjectionMatrix()
football.position.copy(p);football.visible=false
matchBall(true,p,q,t);effects(4,t)
shadow(.5).position.copy(p).y=.004
moveLights(p)
await Promise.all(['/grass.webp','/crowd.webp'].map(src=>{let i=new Image();i.src=src;return i.decode()}))
render(t,p.clone().setY(.85),v.setScalar(0),{fade:1,bars:0,aperture:13})
document.title='Ready'
