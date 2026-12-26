/** A pass in traffic is allowed to fail. Check the choice, first steps and
 * transfer of control separately from who actually reaches the ball. */
import assert from 'node:assert/strict'
import { Match, neutral } from '../src/match'
import { Vector3 as V } from 'three'
import { R } from '../src/play'
import type { Surface } from '../src/weather'

const patterns = ['marked','inside','outside','blocked','break','crossing'] as const
type Pressure = (typeof patterns)[number]
export function contest(pattern: Pressure, span: number, direction: number, difficulty: number, weather: Surface, keep: boolean, hz=60) {
  const m = new Match(4,difficulty)
  m.phase='play'
  m.time=10
  m.surface=weather
  m.owner=m.control=m.lastTouch=6
  m.possession=0
  m.held=1.2
  m.variation=0
  const d=new V(Math.cos(direction*Math.PI/4),0,Math.sin(direction*Math.PI/4))
  const side=new V(-d.z,0,d.x)
  const h=1/hz
  for(const p of m.players){
    p.pos.set(p.team?97:3,0,p.i*2.5-27)
    if(p.role)p.stun=30
    p.vel.setScalar(0)
  }
  const giver=m.players[6], r=m.players[9], back=m.players[15]
  r.stun=giver.stun=back.stun=0
  giver.pos.set(52,0,0).addScaledVector(d,-span/2)
  giver.face.copy(d)
  giver.vel.copy(d).multiplyScalar(2.6)
  r.pos.copy(giver.pos).addScaledVector(d,span)
  r.vel.copy(d).multiplyScalar(pattern==='break'?5.7:pattern==='crossing'?0:2.5)
  if(pattern==='crossing')r.vel.copy(side).multiplyScalar(5.2)
  r.face.copy(r.vel).normalize()
  back.pos.copy(r.pos)
  switch(pattern) {
    case 'marked': back.pos.addScaledVector(d,1.1).addScaledVector(side,.25); break
    case 'inside': back.pos.addScaledVector(d,-1.3).addScaledVector(side,1.15); break
    case 'outside': back.pos.addScaledVector(side,-2.2).addScaledVector(d,.15); break
    case 'blocked': back.pos.addScaledVector(d,-span*.47); break
    case 'crossing': back.pos.addScaledVector(side,-1.3); break
    case 'break':
      back.pos.addScaledVector(d,1.4).addScaledVector(side,.55)
      back.vel.copy(d).multiplyScalar(4.3)
      break
  }
  back.face.copy(d).negate()
  m.ball.p.copy(giver.pos).addScaledVector(d,.61).setY(R)
  const input={...neutral,x:d.x,z:d.z}
  // First weigh the pass while moving, including the very shortest taps.
  const power=span<12?.35:span<19?.48:.65
  const hold=span<12?.04:span<19?.16:.27
  for(let j=0;j<Math.round(hz*hold);j++){
    const offer=m.receiver(giver,d,'pass',false,power)
    m.tick(h,{...input,offer})
    if(m.owner!==giver.i)break
  }
  const offered=m.owner===giver.i
  if(offered)m.press('pass',input,'normal',power)
  const aimed=m.target===r.i
  while(m.owner===giver.i&&m.time<11&&m.phase==='play')m.tick(h,input)
  const free=m.owner<0
  const start=r.pos.clone(), release=m.time
  let step=0,peak=0,lost=0,lastDistance=r.pos.distanceTo(m.ball.p),closing=0,total=0
  const switched=m.control===r.i
  while(m.owner<0&&m.phase==='play'&&m.time-release<3&&!m.dead&&!m.incident) {
    m.tick(h,keep?input:neutral)
    if(m.owner<0&&m.target===r.i&&m.control!==r.i)lost++
    const move=r.pos.clone().sub(start).dot(d)
    peak=Math.max(peak,move)
    const dist=r.pos.distanceTo(m.ball.p)
    if(m.time-release<.48){
      step=move
      closing+=Number(dist<lastDistance+1e-5)
      total++
    }
    lastDistance=dist
  }
  const got=m.owner===r.i
  const other=m.owner>=11
  return {pattern,span,direction,difficulty,weather,keep,offered,aimed,free,switched,lost,step,peak,closing,total,got,other,owner:m.owner,control:m.control}
}

export function runContest() {
  const all=[]
  for(const pattern of patterns) {
    const results=[]
    for(const span of [8,14,22])for(const difficulty of [0,1,2])for(let dir=0;dir<8;dir++)
      for(const weather of ['grass','wet soil'] as const)for(const keep of [false,true])
        results.push(contest(pattern,span,dir,difficulty,weather,keep))
    const n=results.filter(x=>x.aimed&&x.free)
    console.log(pattern,results.length,'aimed',n.length,'ours',n.filter(x=>x.got).length,'theirs',n.filter(x=>x.other).length,
      'late',n.filter(x=>x.step>.08).length,'change',n.filter(x=>x.lost||!x.switched).length,
      'miss',n.filter(x=>!x.got&&!x.other).length,'step',Math.max(...n.map(x=>x.step)).toFixed(3),'max',Math.max(...n.map(x=>x.peak)).toFixed(3))
    const issue=n.find(x=>x.lost||!x.switched||x.step>.08||(!x.got&&!x.other))
    if(issue)console.log('Example',JSON.stringify(issue))
    assert.equal(n.length,results.length,'Pass not released toward selected player')
    assert(n.every(x=>x.switched&&!x.lost&&x.step<.08&&(x.got||x.other)),pattern+' transfer')
    if(pattern==='blocked')assert(n.every(x=>x.other),'A direct obstacle must block a ground pass')
    if(pattern==='marked'||pattern==='break'||pattern==='crossing')
      assert(n.filter(x=>x.got).length>.75*n.length,'A marker behind the receiver is winning too often')
    if(pattern==='outside') assert(n.some(x=>x.other)&&n.filter(x=>x.got).length>.48*n.length)
    all.push(...results)
  }
  return all
}
if(process.argv[1]?.endsWith('pressing-grid.ts'))runContest()
