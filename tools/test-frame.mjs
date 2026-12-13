import {chromium} from 'playwright-core'
const b=await chromium.launch({channel:'chrome',args:['--enable-gpu','--use-angle=d3d11']})
try{
const p=await b.newPage({viewport:{width:1920,height:1080}})
p.on('pageerror',e=>console.error(e));p.on('console',m=>{if(m.type()==='error')console.error(m.text())})
await p.goto('http://localhost:4338/realism.html',{waitUntil:'networkidle'})
await p.waitForFunction(()=>document.title==='Ready',null,{timeout:6500})
await p.screenshot({path:process.argv[2]})
}finally{await b.close()}
