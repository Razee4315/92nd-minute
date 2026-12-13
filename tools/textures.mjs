import {statSync,existsSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
const src='.capture/assets/',out='public/players/'
const ff=(args,input)=>execFileSync('ffmpeg',['-v','error','-y',...args],{input,windowsHide:true,maxBuffer:64*1024*1024})
for(const id of ['301','300','001','007','010','019','021','026']){
 const name='m'+id+'_head'
 if(existsSync(src+name+'_color.tga')&&statSync(src+name+'_color.tga').size===12582956)ff(['-i',src+name+'_color.tga','-vf','scale='+(id==='301'?'2048:2048':'1024:1024'),'-quality','94',out+name+'.webp'])
}
ff(['-i',src+'m300_opacity_color.tga','-quality','94',out+'m300_opacity.webp'])
for(const part of ['head'])ff(['-i',src+'m301_'+part+'_normal.tga','-quality','93',out+part+'_normal.webp'])
// Derive a neutral cloth atlas, normalized independently for light and dark
// fabrics. Suppress all lettering, labels and crests in the original UV islands.
const rgb=ff(['-i',src+'m301_body_color.tga','-pix_fmt','rgb24','-f','rawvideo','pipe:1'])
const normals=ff(['-i',src+'m301_body_normal.tga','-pix_fmt','rgb24','-f','rawvideo','pipe:1'])
const atlas=Buffer.from(rgb)
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v))
for(let i=0;i<rgb.length;i+=3){
 const x=(i/3%2048)*.5,y=Math.floor(i/3/2048)*.5
 const edge=Math.min(x,1024-x)
 if(edge<303&&y>207&&y<325||edge<303&&y>591&&y<857||edge<236&&y>=857)continue
 let lum=rgb[i+1]
 const clear=(x>436&&x<589&&y>570&&y<697)||(x>428&&x<598&&y>178&&y<422)||
 (x>280&&x<316&&y>426&&y<487)||(x>151&&x<200&&y>143&&y<198)||
 (x>820&&x<880&&y>183&&y<200)||(edge>296&&edge<320&&y>968&&y<982)||
 (edge>247&&edge<265&&y>871&&y<890)||
 (y>932&&y<961&&((edge>250&&edge<272)||(edge>342&&edge<365)))
 if(clear){normals[i]=128;normals[i+1]=128;normals[i+2]=255}
 let value=lum<87?clamp(190+(lum-25)*2.3,105,233):clamp(195+(lum-196)*.67,135,237)
 if(clear||Math.abs(rgb[i]-rgb[i+1])>40)value=192+3*Math.sin(y*.38)
 if(y>871&&edge>214)value=clear?clamp(161+26*Math.cos(edge*.12+y*.02),106,202):clamp(lum,45,244)
 atlas[i]=atlas[i+1]=atlas[i+2]=value
}
ff(['-f','rawvideo','-pix_fmt','rgb24','-s','2048x2048','-i','pipe:0','-quality','96',out+'fabric.webp'],atlas)

ff(['-f','rawvideo','-pix_fmt','rgb24','-s','2048x2048','-i','pipe:0','-quality','93',out+'body_normal.webp'],normals)
