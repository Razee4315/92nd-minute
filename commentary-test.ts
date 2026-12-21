// The booth's script, its recordings and its table of calls have to agree.
import assert from 'node:assert/strict'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { co, lead } from './src/commentaryLines'
import { rules, slug } from './src/commentary'
import { teams } from './src/clubs'
import { clubStarterNames } from './src/rosterIdentities'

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
  ['skardu', 'night', 'valley'].every((ground) =>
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
})
console.log(files.size, 'recorded lines match the script, the rules and the current squads.')
