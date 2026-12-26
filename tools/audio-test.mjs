// Observe the Web Audio graph in a private headless match. Only the test
// page's master bus is tapped, never any system audio or microphone.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { gpu } from './chrome.mjs'
import { arrange } from './review-cases.mjs'

const folder = process.env.REVIEW_DIR
if (folder) mkdirSync(folder, {recursive:true})
const browser = await chromium.launch({channel:'chrome',args:[...gpu,'--mute-audio']})
const p = await browser.newPage({viewport:{width:1080,height:608}})
p.setDefaultTimeout(110000)
const failures = []
p.on('pageerror',e=>{console.error(e.stack);failures.push(e.message)})
p.on('response',r=>{if(r.status()>=400) failures.push(r.status()+' '+r.url())})
const el = id=>p.locator('#'+id)
const wait = ms=>p.waitForTimeout(ms)
// Web Audio runs in real time. Ball travel and celebrations advance by at
// most 1/15 s per rendered frame, so budget their waits separately on CI.
const gameWait = (predicate, timeout) =>
  p.waitForFunction(predicate, null, { timeout: process.env.CI ? 90_000 : timeout })
const key = name=>p.keyboard.press(name)
const frames = [], report = {}
let rate
const monitor = async label => {
  const s=await p.evaluate(()=>window.monitor())
  console.log(label, JSON.stringify(s))
  report[label]=s
  return s
}
function wave() {
  if (!frames.length || !rate || !folder) return
  const raw=Buffer.concat(frames)
  const header=Buffer.alloc(44)
  header.write('RIFF')
  header.writeUInt32LE(raw.length+36,4)
  header.write('WAVEfmt ',8)
  header.writeUInt32LE(16,16)
  header.writeUInt16LE(1,20)
  header.writeUInt16LE(2,22)
  header.writeUInt32LE(rate,24)
  header.writeUInt32LE(rate*4,28)
  header.writeUInt16LE(4,32)
  header.writeUInt16LE(16,34)
  header.write('data',36)
  header.writeUInt32LE(raw.length,40)
  writeFileSync(folder+'/mix.wav',Buffer.concat([header,raw]))
}

try {
  await p.exposeFunction('takeStereo',(bytes,sampleRate,position)=>{
    rate=sampleRate
    frames[position]=Buffer.from(bytes,'base64')
  })
  await p.addInitScript(() => {
    localStorage.setItem('92.quality','1')
    localStorage.setItem('92.captions','on')
    window.taps=[]
    window.levels=[]
    window.phrases=[]
    window.captureWrites=[]
    // Capture only this game's master signal, in its own render thread.
    // ScriptProcessor used to deliver duplicate blocks when a frame stalled.
    window.tap=(master,music,musicOut,speech)=>{
      const ctx=master.context
      window.capture=(async()=>{
        await ctx.audioWorklet.addModule('/tools/mix-tap.mjs')
        const reader=new AudioWorkletNode(ctx,'m92-stereo-reader',{
          numberOfInputs:4,numberOfOutputs:1,outputChannelCount:[2],
          channelCount:2,channelCountMode:'explicit'
        })
        window.captureErrors=[]
        reader.onprocessorerror=()=>captureErrors.push('Capture processor failed')
        let next
        reader.port.onmessage=({data:{pcm,start,rms,peak,music:before,speech:voice,ratio}})=>{
          if(next!=null && start!==next)captureErrors.push('Expected sample '+next+', received '+start)
          next=start+pcm.length/2
          levels.push([start/ctx.sampleRate,rms,peak,before,voice,ratio])
          captureWrites.push(takeStereo(btoa(String.fromCharCode(...new Uint8Array(pcm.buffer))),ctx.sampleRate,levels.length-1))
        }
        master.connect(reader)
        music.connect(reader,0,1)
        musicOut.connect(reader,0,2)
        speech.connect(reader,0,3)
        reader.connect(ctx.destination)
        window.captureNode=reader
      })()
    }
  })
  await p.route('**/src/gameAudio.ts*',async route=>{
    const response=await route.fetch()
    let code=await response.text()
    code=code.replace('output.connect(master).connect(context.destination)',
      'output.connect(master).connect(context.destination);window.tap(master,musicBus,musicDuck,speechBus)')
      .replace('source.onended = () => cleanupVoice(v)',
      'window.taps.push({time:started,clip:[...samples].find(x=>x[1]===buffer)?.[0]??busKind,level,side,mode,rate,priority});source.onended = () => cleanupVoice(v)')
    assert(code.includes('window.tap(master,musicBus,musicDuck,speechBus)') && code.includes('window.taps.push'))
    await route.fulfill({response,body:code+"\nwindow.monitor=()=>({\n  mode,time:ac?.currentTime,context:ac?.state,loaded:samples.size,\n  master:master.gain.value,duck:crowdDuck.gain.value,musicDuck:musicDuck.gain.value,\n  beds:Object.fromEntries([...beds].map(([n,v])=>[n,v.gain.gain.value])),\n  rms:levels.at(-1)?.[1],caption:document.querySelector('#caption')?.textContent??''\n})"})
  })
  await p.route('**/src/matchGame.ts*',async route=>{
    const response=await route.fetch()
    await route.fulfill({response,body:(await response.text())+"\nwindow.game=()=>({m,frames,clip,marks,review,wiping})\ncommentary.onWords((who,words,d)=>phrases.push({time:audio.audioTime(),who,words,d}))\n"})
  })
  await p.goto(process.env.MATCH_URL??'http://127.0.0.1:4339/',{waitUntil:'domcontentloaded'})
  await el('playMatch').click()
  await p.waitForFunction(()=>taps.some(t=>t.clip==='menu'))
  await p.evaluate(()=>window.capture)
  await p.waitForFunction(()=>levels.length>=2)
  await wait(1450)
  const menu=await monitor('menu')
  assert(menu.rms>.005)
  await el('next').click()
  await el('start').click()
  await el('skip').waitFor()
  await gameWait(()=>phrases.length>0,10000)
  await wait(1320)
  const entry=await monitor('entrance')
  assert(entry.beds.entrance>.1)
  // Read the overlapping music and speech blocks from this walkout.
  // The next rendered frame may be after the opening line has finished.
  const talk=await p.evaluate(()=>{
    const first=phrases[0]
    const audible=levels.filter(([t,,,music,speech,ratio])=>t>first.time+.12 && t<first.time+first.d && music>.0001 && speech>.001 && ratio!=null)
    return {blocks:audible.length,ducked:audible.filter(b=>b[5]<.6).length,min:Math.min(...audible.map(b=>b[5]))}
  })
  console.log('Walkout under speech',JSON.stringify(talk))
  assert(talk.blocks>1 && talk.ducked>=talk.blocks*.8 && talk.min>.35 && talk.min<.6)
  await el('skip').click()
  await el('scorebug').waitFor()
  await p.waitForFunction(()=>monitor().loaded>46)
  await wait(800)
  await monitor('lineup')
  await key('s')
  await gameWait(()=>game().m.stats[0].completed>0,4000)
  await wait(1930)
  const play=await monitor('pass')
  assert(play.beds.stands>0)
  await el('audio').click()
  await wait(720)
  const muted=await monitor('muted')
  assert(muted.master<.001 || muted.context==='suspended')
  await el('audio').click()
  await wait(710)
  assert((await monitor('unmuted')).rms>.0001)
  // Feed a ground pass to the actual starting CF. Also exercise an audible
  // warning with the centre-back tracking the ball carrier from behind.
  await arrange(p,'normal',48,0)
  await p.evaluate(()=>{
    const {m}=game()
    const passer=m.players[7],cf=m.players[9],man=m.players[16]
    m.owner=m.lastTouch=m.control=passer.i
    passer.pos.set(39,0,0)
    passer.stun=0
    passer.face.set(1,0,0)
    cf.pos.set(54,0,0)
    cf.face.set(-1,0,0)
    man.pos.set(36.4,0,0)
    m.ball.p.set(39.45,.11,0)
  })
  await p.waitForFunction(()=>game().m.time-startedCase>=.49)
  await p.evaluate(()=>{const {m}=game();m.kick('pass',m.holder.face,.64,false,9)})
  await gameWait(()=>game().m.owner===9,4000)
  await wait(1990)
  await monitor('short')
  // A normal user penalty and its automatic goal/replay. Confirm levels
  // and timing from the actual decoded output as well as source nodes.
  await p.evaluate(()=>game().m.begin('Penalty',0,94,0))
  await p.waitForFunction(()=>document.querySelector('#notice').textContent.includes('Penalty'))
  await el('lift').fill('11')
  await el('pace').fill('110')
  // Each tap nudges aim by 0.3 degrees. Send taps in one browser task so a
  // slow frame between keydown and keyup cannot add a held-key turn.
  const penalty = await p.evaluate(() => {
    const m = game().m
    for (let i = 0; i < 60 && m.manualAim.z > -0.27; i++) {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowLeft', key: 'ArrowLeft' }))
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowLeft', key: 'ArrowLeft' }))
    }
    return m.manualAim
  })
  assert.ok(penalty.z < -0.245, 'penalty aim ' + penalty.z)
  await p.keyboard.down('d')
  await p.waitForFunction(()=>game().m.power>.62)
  await p.keyboard.up('d')
  await gameWait(()=>game().m.phase==='goal',8500)
  await wait(750)
  const goal=await monitor('goal')
  assert(goal.duck<.75 && goal.rms>.012)
  await gameWait(()=>game().review>=0&&!game().wiping,13000)
  await wait(1760)
  await monitor('review')
  if(await el('skip').isVisible())await el('skip').click()
  await p.waitForFunction(()=>game().m.phase==='restart' && game().review<0&&!game().wiping)
  // Direct a genuine shot just past the post. The keeper is out of
  // position in the fixture, the line crossing and reactions are live.
  await arrange(p,'normal',20,2)
  await p.evaluate(()=>{
    const {m}=game()
    m.players[11].pos.set(102,0,-8)
    m.players[11].stun=42
    m.kick('shot',m.holder.face,.78,false,-1,'driven')
    m.pending.velocity.set(25.5,2,3.32)
    m.pending.curve=0
    m.pending.knuckle=0
  })
  await gameWait(()=>taps.some(t=>t.clip==='end-gasp'),3500)
  await wait(380)
  await monitor('miss')
  await key('r')
  await el('transport').waitFor()
  await key('k')
  await gameWait(()=>phrases.some(v=>v.words.startsWith('Head over the ball')),8000)
  await wait(700)
  const review=await monitor('inspecting')
  assert(review.caption.includes('keep it down'))
  if(folder) await p.screenshot({path:folder+'/caption.jpg',quality:90})
  await wait(2440)
  await el('skip').click()
  await p.waitForFunction(()=>game().review<0 && !game().wiping)
  // Check the user-facing commentary switch keeps pitch sound alive.
  await key('Escape')
  await el('resume').waitFor()
  await p.evaluate(()=>document.querySelector('#commentary').click())
  await el('resume').click()
  await wait(410)
  assert.equal(await p.evaluate(()=>localStorage.getItem('92.commentary')),'off')
  const count=await p.evaluate(()=>phrases.length)
  await arrange(p,'normal',21,0)
  await p.evaluate(()=>{
    const {m}=game()
    m.kick('shot',m.holder.face,.6,false,-1,'normal')
    m.pending.velocity.set(22,1.6,0)
    m.pending.curve=m.pending.knuckle=0
  })
  await gameWait(()=>taps.some(t=>t.clip==='palm'&&t.mode==='match'),4800)
  await wait(940)
  const save=await monitor('save')
  assert.equal(await p.evaluate(()=>phrases.length),count)
  assert(save.rms>.0001)
  const clips=await p.evaluate(()=>taps.map(t=>t.clip))
  for(const k of ['menu','entrance','pressure','stands','pass','sidefoot','trap','kick','instep','laces','goal','end-roar','end-lift','sting','surge','end-gasp','palm','net','speech'])
    assert(clips.includes(k),'Not heard in live match: '+k)
  assert(clips.some(c=>c.startsWith('call-')))
  assert(phrased(await p.evaluate(()=>phrases),'Saqlain'))
  await p.evaluate(async()=>{
    captureNode.port.onmessage=null
    await Promise.all(captureWrites)
  })
  const integrity=await p.evaluate(()=>({
    errors:captureErrors,blocks:levels.length,peak:Math.max(...levels.map(v=>v[2])),
    first:levels[0][0],last:levels.at(-1)[0],
    duplicates:levels.filter((v,i)=>v[2]>.0001 && v[1]===levels[i-2]?.[1] && v[2]===levels[i-2]?.[2]).length,
  }))
  console.log('Stereo capture integrity',JSON.stringify(integrity))
  assert.deepEqual(integrity.errors,[])
  assert.equal(frames.filter(f=>f?.length===16384).length,integrity.blocks,'incomplete stereo transfer')
  assert.ok(Math.abs((integrity.last-integrity.first)*rate-(integrity.blocks-1)*4096)<1,'lost samples on audio clock')
  assert.ok(integrity.blocks>60 && integrity.peak>0 && integrity.peak<1)
  assert.equal(integrity.duplicates,0,'repeated stereo buffers')
  assert.deepEqual(failures,[])
  console.log('Music, pitch calls, control, muting, cheers, goal, replay, near miss, analysis and save passed.')
} catch(error) {
  if(folder)await p.screenshot({path:folder+'/error.jpg'}).catch(()=>{})
  throw error
} finally {
  const data=await p.evaluate(()=>({taps,levels,phrases})).catch(()=>null)
  if(data) {
    console.log('Phrases',JSON.stringify(data.phrases))
    console.log('Clips',[...new Set(data.taps.map(t=>t.clip))].join(', '))
    console.log('Peak',Math.max(...data.levels.map(v=>v[2])))
    if(folder)writeFileSync(folder+'/levels.json',JSON.stringify({report,...data,failures},null,2))
  }
  wave()
  await browser.close()
}

function phrased(phrases,name) { return phrases.some(p=>p.words.includes(name)) }
