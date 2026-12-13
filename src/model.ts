import * as T from 'three'
import {canvas} from './stage'
import type {Player} from './play'
type Ring=[number,number,number,number?,number?]
const TAU=Math.PI*2
function outfit(id:number){
 const {ctx:c,tex}=canvas(768,384)
 const home=id<0,keeper=Math.abs(id)===1
 const base=keeper?(home?'#ffab13':'#20dbaf'):home?'#fafaff':'#12368c'
 const ink=keeper?'#111521':home?'#352462':'#ffde46'
 c.fillStyle=base;c.fillRect(0,0,768,384)
 if(!home&&!keeper){
   c.fillStyle='#a10b35'
   for(let x=0;x<=768;x+=128)c.fillRect(x-32,0,64,384)
 }
 c.fillStyle=ink
 c.fillRect(0,4,768,8)
 c.textAlign='center'
 c.font='bold 211px Arial'
 c.save();c.translate(384,287);c.scale(.74,1.07);c.fillText(String(Math.abs(id)),0,0);c.restore()
 for(let i=0;i<36;i++){
   c.strokeStyle=i%2?'#00000012':'#ffffff10'
   c.lineWidth=1+i%3
   c.beginPath();c.moveTo(i*23,383);c.quadraticCurveTo(i*23-22,325,i*23+3,176+i*17%144);c.stroke()
 }
 c.fillStyle='white';c.fillRect(0,0,20,20);tex.anisotropy=4
 return {base,ink,tex}
}
// Parametric anatomical sections in the local rest space of each bone.
// All joints are solved in model space, with a shared identity bind pose.
export function model({id,height}:Player){
 const pos:number[]=[],col:number[]=[],uv:number[]=[],indices:number[]=[],skin:number[]=[],weight:number[]=[]
 const bones=Array.from({length:14},()=>new T.Bone())
 const {base,ink,tex}=outfit(id)
 const keeper=Math.abs(id)===1,home=id<0
 const skinTone=([-12,23,-1].includes(id)?'#935435':[18,9,-16,21,3].includes(id)?'#d28e64':'#e2a57d')
 const shorts=keeper?'#262939':home?'#f6f6ff':'#112968'
 const sock=keeper?base:home?'#f1f2ff':'#103a9a'
 const hair=[-8,4].includes(id)?'#8a5836':id===10?'#462a1c':'#201818'
 const boot=['#f8fc71','#ff591e','#121525','#fafafd','#fb3253'][Math.abs(id)%5]
 function rings(b:number,color:string,rows:Ring[],n=12,shirt=false){
   const rgb=new T.Color(color)
   for(let j=0;j<rows.length;j++){
     const [y,rx,rz,z=0,x=0]=rows[j]
     for(let i=0;i<=n;i++){
       const a=TAU*i/n,k=pos.length/3
       pos.push(x+rx*Math.sin(a),y,z+rz*Math.cos(a));col.push(rgb.r,rgb.g,rgb.b)
       uv.push(...(shirt?[i/n,(y+.07)/.67]:[.009,.98]))
       skin.push(b,0,0,0);weight.push(1,0,0,0)
       if(j&&i)indices.push(k-n-2,k-n-1,k,k-n-2,k,k-1)
     }
   }
 }
 function oval(b:number,color:string,x:number,y:number,z:number,w:number,h:number,d:number,n=10){
   const rows:Ring[]=[]
   for(let i=0;i<=6;i++){const a=Math.PI*(i/6-.5);rows.push([y+Math.sin(a)*h,w*Math.cos(a),d*Math.cos(a),z,x])}
   rings(b,color,rows,n)
 }
 oval(0,shorts,0,-.034,-.017,.176,.136,.126)
 rings(0,'white',[[-.07,.167,.13],[-.042,.187,.14],[.023,.167,.131],[.07,.18,.132],[.16,.157,.119],[.28,.172,.13],[.4,.201,.139],[.482,.222,.119],[.52,.188,.101],[.572,.079,.074],[.575,0,0]],24,true)
 rings(0,skinTone,[[.51,.08,.084],[.66,.061,.067,.027]])
 rings(0,ink,[[.558,.105,.085],[.574,.084,.081],[.574,.065,.066]])
 // Head, ears, brows, nose, mouth and layered hair silhouettes
 rings(1,skinTone,[[-.121,.034,.039,.054],[-.096,.063,.071,.028],[-.044,.082,.09,.014],[.021,.089,.104],[.085,.081,.093,-.004],[.123,.052,.07,-.01],[.14,0,0]],18)
 for(const s of [-1,1]){
   oval(1,skinTone,s*.087,-.011,-.012,.016,.034,.019)
   oval(1,'#754832',s*.036,.002,.093,.022,.007,.006)
   oval(1,'#272029',s*.035,.002,.098,.009,.005,.004)
   oval(1,hair,s*.036,.021,.094,.026,.005,.005)
 }
 oval(1,skinTone,0,-.027,.102,.016,.032,.021)
 oval(1,'#844838',0,-.065,.095,.025,.004,.005)
 oval(1,hair,0,.079,-.018,.095,.078,.108)
 oval(1,hair,0,.032,-.065,.087,.094,.058)
 if(id===10||id===21||id===3||id===-2)
   rings(1,'#563024',[[-.128,.027,.047,.048],[-.108,.064,.075,.024],[-.084,.07,.083,.018],[-.063,.078,.076,.011]])
 for(let i=0;i<(id===-12?42:12);i++){
   const a=i*2.4,r=id===-12?.095:.06,k=id===-12?.049:.031
   oval(1,hair,r*Math.sin(a),.113+Math.sin(i*8)*.014,r*Math.cos(a),k,k,k*1.45,7)
 }
 for(const s of [0,1]){
   const leg=2+s*6,arm=leg+3
   rings(leg,skinTone,[[-.47,.049,.048],[-.427,.065,.073],[-.35,.071,.08],[-.22,.091,.096],[-.08,.098,.104]])
   rings(leg,shorts,[[-.3,.09,.097],[-.294,.105,.114],[-.195,.103,.117],[-.084,.108,.121],[0,.091,.106],[.042,.05,.076]])
   oval(leg,skinTone,0,-.417,.018,.064,.068,.067)
   rings(leg+1,skinTone,[[-.18,.063,.065],[-.05,.062,.064],[.012,.064,.062]])
   rings(leg+1,sock,[[-.45,.042,.046],[-.37,.037,.04],[-.27,.05,.061,-.009],[-.19,.061,.074,-.015],[-.119,.065,.07,-.009],[-.1,.069,.071,-.009]])
   rings(leg+1,ink,[[-.14,.066,.073,-.009],[-.126,.066,.073,-.009]])
   rings(leg+2,boot,[[-.072,.054,.134,.059],[-.039,.058,.142,.067],[-.004,.053,.111,.04],[.025,.047,.064,.005],[.04,.038,.044]])
   oval(leg+2,'#17171c',0,-.073,.063,.055,.138*.087,.139)
   for(let j=0;j<4;j++)oval(leg+2,'#dddddd',0,.013-j*.008,.056+j*.018,.039,.003,.005,6)
   rings(arm,skinTone,[[-.334,.038,.041],[-.303,.044,.049],[-.2,.054,.059],[-.105,.058,.06]])
   rings(arm,base,[[-.208,.066,.068],[-.19,.07,.07],[-.071,.081,.083],[.011,.076,.073],[.052,.047,.043],[.061,0,0]])
   rings(arm,ink,[[-.21,.067,.069],[-.201,.068,.07]])
   oval(arm+1,skinTone,0,0,0,.043,.05,.049)
   rings(arm+1,skinTone,[[-.278,.03,.031],[-.223,.031,.034],[-.1,.046,.049],[-.05,.047,.05],[0,.04,.043]])
   const glove=keeper?'#e9ff70':skinTone
   oval(arm+2,glove,0,-.036,0,keeper?.05:.028,.068,.045)
   for(let j=0;j<4;j++)oval(arm+2,glove,0,-.105,-.031+j*.02,keeper?.026:.012,.039-j*.002,keeper?.018:.011,6)
   oval(arm+2,glove,.014,-.058,.044,.015,.036,.015)
 }
 const g=new T.BufferGeometry()
 for(const [key,arr,size] of [['position',pos,3],['color',col,3],['uv',uv,2],['skinWeight',weight,4]] as const)
   g.setAttribute(key,new T.Float32BufferAttribute(arr,size))
 g.setAttribute('skinIndex',new T.Uint16BufferAttribute(skin,4));g.setIndex(indices);g.computeVertexNormals()
 const root=new T.SkinnedMesh(g,new T.MeshStandardMaterial({map:tex,vertexColors:true,roughness:.8}))
 root.add(...bones);root.bind(new T.Skeleton(bones));root.frustumCulled=false
 root.scale.setScalar(height/1.78)
 return {root,bones}
}
