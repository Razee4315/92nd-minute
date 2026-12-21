// Local conversion from the selected Rocketbox exports. No external texture
// paths from the FBX files are loaded. Keep centimetre bind transforms in metres.
import * as T from 'three'
import {FBXLoader} from 'three/examples/jsm/loaders/FBXLoader.js'
import {mergeVertices} from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
global.window={URL,innerWidth:1,innerHeight:1}
global.document={createElementNS(){return {addEventListener(){},removeEventListener(){}}}}
const src='.capture/assets/',out='public/players/'
const load=name=>{
 const f=readFileSync(src+name+'.fbx')
 const g=new FBXLoader().parse(f.buffer.slice(f.byteOffset,f.byteOffset+f.byteLength),'')
 g.updateMatrixWorld(true)
 return g
}
const base=load('Sports_Male_02_facial')
const nodes=[]
base.traverse(o=>{if(o.isBone)nodes.push(o)})
const index=name=>nodes.findIndex(b=>b.name===name)
const rig=nodes.map(b=>[b.name.replace('Bip01',''),index(b.parent.name),...b.position.clone().multiplyScalar(.01).toArray(),...b.quaternion.toArray()])
const clips={}
for(const name of ['run_fast_01','run_fast_02','run_neutral_01','run_slow_01','run_start','run_stop','run_to_walk','walk_to_run','cheer_02','idle_breathe_01']){
 const g=load('m_'+name+'.max'),a=g.animations[0]
 const mixer=new T.AnimationMixer(g);mixer.clipAction(a).setLoop(T.LoopOnce,1).play().clampWhenFinished=true
 const links=nodes.map(b=>g.getObjectByName(b.name)||b)
 const frames=[]
 for(let i=0;i<=Math.round(a.duration*30);i++){
   mixer.setTime(Math.min(a.duration,i/30))
   const root=links[0]
   frames.push([root.position.y*.01,...links.flatMap(b=>b.quaternion.toArray())].map(v=>+v.toFixed(5)))
 }
 // Discard constant quaternion channels. Reconstruct those from the bind pose.
 const ids=nodes.map((_,i)=>i).filter(i=>frames.some(row=>rig[i].slice(5).some((v,j)=>Math.abs(row[i*4+1+j]-v)>.0001)))
 clips[name]={ids,frames:frames.map(row=>[row[0],...ids.flatMap(i=>row.slice(1+i*4,5+i*4))])}
}
// Base for tools/motion/build.mjs, which writes the shipped motion.bin.
writeFileSync('.capture/motion.json',JSON.stringify({rig,clips}))
function pack(model,body=false){
 let mesh
 model.traverse(o=>{if(o.isSkinnedMesh)mesh=o})
 const raw=mesh.geometry.clone().applyMatrix4(mesh.bindMatrix).scale(.01,.01,.01)
 const ids=raw.getAttribute('skinIndex')
 const map=mesh.skeleton.bones.map(b=>index(b.name))
 for(let i=0;i<ids.array.length;i++)ids.array[i]=map[ids.array[i]]
 for(const [mi,mat] of mesh.material.entries()){
   if(!mat.name.includes('head')&&!mat.name.includes('opacity')&&!(body&&mat.name.includes('body')))continue
   const g=new T.BufferGeometry()
   const chunks=raw.groups.filter(s=>s.materialIndex===mi)
   for(const key of ['position','normal','uv','skinIndex','skinWeight']){
     const a=raw.getAttribute(key),n=a.itemSize
     const list=chunks.flatMap(({start,count})=>Array.from(a.array.slice(start*n,(start+count)*n)))
     g.setAttribute(key,new T.BufferAttribute(new a.array.constructor(list),n))
   }
   const geo=mergeVertices(g,.00001),arr=[new Uint32Array([geo.attributes.position.count,geo.index.count])]
   for(const key of ['position','normal','uv','skinIndex','skinWeight'])arr.push(geo.attributes[key].array)
   arr.push(new Uint16Array(geo.index.array))
   const path=out+mat.name+'.bin'
   writeFileSync(path,Buffer.concat(arr.map(a=>Buffer.from(a.buffer))))
   console.log(path,arr[0],new T.Box3().setFromBufferAttribute(geo.attributes.position).min.toArray())
 }
}
pack(base,true)
for(const s of ['Sports_Male_01','Sports_Male_03','Sports_Male_04','Male_Adult_11','Male_Adult_12','Male_Adult_13','Male_Adult_16']){
 const name=s+'_facial'
 if(existsSync(src+name+'.fbx'))pack(load(name))
}
