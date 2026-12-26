// Browser-only measurement of the rig in a rendered fixture. Use the indexed
// skin itself for signed ball clearance, including toe bend and ankle weights.
import { Vector3, Triangle } from 'three'

export function surfaceProbe(actor, number, scene, { gloves = false } = {}) {
  const { group } = actor
  const { skeleton, geometry } = group.getObjectByName('kit-' + number)
  const bones = skeleton.bones
  const lookup = Object.fromEntries(bones.map((b,i) => [b.name.replace(/^_/, ''), i]))
  const last = bones.map(b => b.quaternion.clone())
  const at = name => new Vector3().setFromMatrixPosition(bones[lookup[name]].matrixWorld)
  const near = new Vector3(), tri = new Triangle()
  const key = i=>bones[i].name.replace(/^_/,'')
  let first = true
  const head = scene.getObjectByName('players-' + actor.headId() + '-0')?.geometry
  if (!head) throw Error('Missing match head for shirt ' + number)
  const skins = [geometry,head].filter(Boolean).map(g => {
    const { position:p, skinWeight:w, skinIndex:j } = g.attributes
    const points = Array.from({ length:p.count },()=>new Vector3())
    const labels = points.map((_,i)=>{
      let k=0
      for(let u=1;u<4;u++)if(w.getComponent(i,u)>w.getComponent(i,k)) k=u
      return key(j.getComponent(i,k))
    })
    const boots=labels.map((label,i)=>p.getY(i)<.14 ? label[0]==='L'?0:1 : -1)
    const distances = new Float32Array(p.count)
    const indices = g.index.array
    // Goalkeeper audit only. Keep hand clearance separate from the closest
    // body surface so a ball at the hip cannot count as glove contact.
    const hands = gloves ? labels.map(name => /^[LR]_(Hand|Finger|Thumb|Index|Middle|Ring|Pinky)/.test(name)
      ? name[0] === 'L' ? 0 : 1 : -1) : undefined
    return {points,labels,boots,hands,indices,p,j,w,distances}
  })
  return (ball, facing, player, impulse, compression = 0) => {
    group.updateMatrixWorld(true)
    skeleton.update()
    const data=skeleton.boneMatrices
    const axis = impulse && compression ? impulse.clone().normalize() : null
    const radial = Math.sqrt(1-compression)
    const along = 1/(1-compression)-radial
    const low = [9,9], clearance=[9,9], step={}
    const result = {low, clearance, step, face:facing.toArray(), pos:player.toArray()}
    const gloveSq = gloves ? [Infinity, Infinity] : undefined
    let d=Infinity
    // Skip distant triangles only after including each vertex in the bound.
    for(const {points,labels,boots,hands,indices,p,j,w,distances} of skins) {
      const nearBoot = Math.max(.32,(Math.abs(ball.y)+.15)**2)
      for(let i=0;i<points.length;i++) {
        const x=p.getX(i), y=p.getY(i), z=p.getZ(i)
        let u=0,v=0,r=0,sum=0
        for(let k=0;k<4;k++) {
          const weight=w.getComponent(i,k)
          if (!weight) continue
          const e = j.getComponent(i,k)*16
          sum+=weight
          u+=(data[e]*x+data[e+4]*y+data[e+8]*z+data[e+12])*weight
          v+=(data[e+1]*x+data[e+5]*y+data[e+9]*z+data[e+13])*weight
          r+=(data[e+2]*x+data[e+6]*y+data[e+10]*z+data[e+14])*weight
        }
        const point=points[i].set(u/sum,v/sum,r/sum), side=boots[i]
        if (side>=0 && point.y<low[side])low[side]=point.y
        // Undo the displayed ball's volume-preserving deformation to test
        // the actual contact surface. Keep floor height in world units.
        if(axis) {
          point.sub(ball)
          const length=point.dot(axis)
          point.multiplyScalar(radial).addScaledVector(axis,along*length).add(ball)
        }
        const dist=distances[i]=point.distanceToSquared(ball)
        if (hands && hands[i] >= 0 && dist < gloveSq[hands[i]]) gloveSq[hands[i]] = dist
        if (dist<d) {
          d=dist
          result.nearest=labels[i]
        }
        if (side>=0) {
          if(dist<clearance[side])clearance[side]=dist
        }
      }
      const limit=Math.min(d,nearBoot)+.03
      for(let k=0;k<indices.length;k+=3) {
        const a=indices[k], b=indices[k+1], c=indices[k+2]
        // Require two hand vertices at the wrist seam. Test those faces
        // even when another body part is already closer to the ball.
        const hand = !hands ? -1 : hands[a] === hands[b] || hands[a] === hands[c]
          ? hands[a] : hands[b] === hands[c] ? hands[b] : -1
        if (hand < 0 && distances[a]>limit && distances[b]>limit && distances[c]>limit)continue
        tri.set(points[a],points[b],points[c]).closestPointToPoint(ball,near)
        const dist=near.distanceToSquared(ball)
        if (hand >= 0 && dist < gloveSq[hand]) gloveSq[hand] = dist
        if(dist<d) {
          d=dist
          result.nearest=labels[a]
        }
        const side=boots[a]
        if(side>=0 && dist<clearance[side])clearance[side]=dist
      }
    }
    for(const [k,bone] of bones.entries()) {
      if(!first && !/Finger|Pinky|Thumb|^_M|Eye|Twist/.test(bone.name)) step[key(k)]=bone.quaternion.angleTo(last[k])*180/Math.PI
      last[k].copy(bone.quaternion)
    }
    first=false
    result.gap=Math.sqrt(d)-.11
    if (gloves) result.gloves = gloveSq.map(d => Math.sqrt(d) - .11)
    for(const [k,side] of ['L','R'].entries()) {
      clearance[k]=Math.sqrt(clearance[k])-.11
      const hip=at(side+'_Thigh'), knee=at(side+'_Calf'), ankle=at(side+'_Foot'), toe=at(side+'_Toe0')
      result[side]={hip:hip.toArray(),knee:knee.toArray(),ankle:ankle.toArray(),toe:toe.toArray(), hand:at(side+'_Hand').toArray(),
        flex:hip.clone().sub(knee).angleTo(knee.clone().sub(ankle))*180/Math.PI}
    }
    const up=at('Spine2').sub(at('Pelvis'))
    const left=facing.clone().set(facing.z,0,-facing.x)
    const angle=(a,b)=>Math.atan2(a,b)*180/Math.PI
    const line=(a,b)=>at('L_'+a).sub(at('R_'+b))
    const twist=(v)=>angle(-v.dot(facing),v.dot(left))
    result.pitch=angle(up.dot(facing),up.y)
    result.bank=angle(up.dot(left),up.y)
    result.spine=['Pelvis','Spine1','Spine2','Neck','Head'].map(name=>at(name).toArray())
    result.shoulder=twist(line('UpperArm','UpperArm'))
    result.hip=twist(line('Thigh','Thigh'))
    return result
  }
}
