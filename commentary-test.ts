// The booth's script, its recordings and its table of calls have to agree.
import assert from 'node:assert/strict'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { co, lead } from './src/boothLines'
import { rules, slug } from './src/commentary'
import { teams } from './src/clubs'
import { clubStarterNames, featuredPlayers } from './src/rosterIdentities'
import { Exchanges, goalSubject, replaySubject } from './src/matchAnalysis'
import { Match } from './src/match'
import type { Frame } from './src/replayMotion'
import type { Mark } from './src/review'

const files = new Set<string>()
for (const [who, table] of [['lead', lead], ['co', co]] as const)
  for (const [event, lines] of Object.entries(table).filter(([key]) => key[0] !== '#'))
    for (const [file, seconds, words] of lines) {
      const path = `public/voice/${who}/${file}.mp3`
      assert(existsSync(path), 'missing ' + path)
      assert(!files.has(path), 'repeated ' + path)
      files.add(path)
      assert(seconds > 0.3 && seconds < 9, `${path} lasts ${seconds} s`)
      // 40 kbit/s speech: a file much larger or smaller than its length was cut wrongly.
      const heard = statSync(path).size / 5000
      assert(Math.abs(heard - seconds) < 0.35, `${path} is ${heard.toFixed(2)} s, table says ${seconds}`)
      assert(words.trim() && event)
    }
for (const who of ['lead', 'co'])
  for (const file of readdirSync('public/voice/' + who)) assert(files.has(`public/voice/${who}/${file}`), 'unused ' + file)

const covers = (event: string) =>
  ['skardu', 'night'].every((ground) =>
    [event, `${event}.${ground}`, ground === 'skardu' ? '' : event + '.grass'].some((key) => lead[key]?.length))
for (const event of Object.keys(rules)) assert(covers(event), 'no line for ' + event)
for (const event of ['goal.home', 'goal.rival', 'level', 'late', 'late.92', 'rout', 'own', 'goalfar', 'goalhead', 'goalcool',
  'half', 'full.win', 'full.loss', 'full.draw', 'title', 'walkout', 'replay'])
  assert(covers(event), 'no line for ' + event)

const names = new Set(lead.name.map(([file]) => file.slice(5)))
teams.forEach((team, club) => {
  const squad = clubStarterNames(club).map(slug)
  // Captain, midfield pair and front three are called by name.
  for (const role of [3, 5, 7, 8, 9, 10]) assert(names.has(squad[role]), `${team.name}: no call for ${squad[role]}`)
  for (const event of ['clubgoal', 'clublead', 'clubwin']) assert(lead[event][club][2].includes(team.name), event + ' ' + team.name)
  assert(co['receive.'+squad[9]][0][2].includes(featuredPlayers[club].name))
})

const play = new Exchanges(), m = new Match()
const send = (by:number, to:number, time:number) => {
  m.owner = -1
  m.time = time
  m.lastTouch = by
  m.target = to
  m.ball.p.copy(m.players[by].pos)
  play.kick(m)
}
const take = (by:number, time:number) => {
  m.time = time
  m.owner = by
  m.players[by].claim = 'foot'
  return play.control(m)
}
m.players[7].pos.set(25,0,-19)
m.players[9].pos.set(30,0,-19)
send(7,9,1)
m.players[9].pos.x -= .65
assert.equal(take(9,1.4),'receive.saqlain')
send(9,7,1.75)
assert.equal(take(7,2.1),'return')
m.players[8].pos.set(39,0,21)
send(7,8,3)
assert.equal(take(8,4.7),'switch')
send(8,7,5)
assert.equal(take(12,6),undefined,'An interception must not praise the pass')
const scores: Match['scoreLog'] = []
const tally = (name:string,team=0,hit=false) => {
  scores.push({name,team,minute:scores.length+1})
  return goalSubject(scores,hit)
}
assert.equal(tally('Ali',0,true),'postgoal')
assert.equal(tally('Ali',1),'')
assert.equal(tally('Ali'),'brace')
assert.equal(tally('Ali (OG)',1),'')
assert.equal(tally('Ali'),'hat')
const mark: Mark = {name:'Shot',kind:'shot',index:0,at:0,by:9}
const clip = [{ball:{y:.1},velocity:{x:20}} as Frame]
for (const technique of ['chip','finesse','driven','volley'] as const)
  assert.equal(replaySubject([{...mark,technique}],clip),'study.'+technique)
assert.equal(replaySubject([{...mark,kind:'call',name:'Offside'}],clip),'')
assert.equal(replaySubject([{...mark,kind:'call',name:'Foul'}],clip),'study.foul')
assert.equal(replaySubject([{...mark,kind:'play'}],clip),'')
console.log(files.size, 'recorded lines match the script, the rules and the current squads.')
