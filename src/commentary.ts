import * as audio from './gameAudio'
import * as recorded from './boothLines'
import { Exchanges, goalSubject, replaySubject } from './matchAnalysis'
import type { Frame } from './replayMotion'
import type { Mark } from './review'
import type { Line } from './commentaryLines'
import type { Match } from './match'

// The commentary booth. follow() watches the match once per frame and turns what
// it sees into calls; the director below decides which of them deserve air.
// A bigger moment may cut in on a smaller one, everything else waits or is let go.

type Who = 'lead' | 'co'
type Rule = {
  /** 0 to 100. A call interrupts the current line only when it is clearly bigger. */
  weight: number
  /** Seconds the call stays true while it waits for a gap. */
  fresh: number
  /** Seconds before the same kind of call may be made again. */
  rest: number
  odds: number
}
type Call = { who: Who; events: string[]; weight: number; until: number; gap: number; odds?: number; review?: boolean; exact?: Line }

const rule = (weight: number, fresh: number, rest: number, odds = 1): Rule => ({ weight, fresh, rest, odds })
export const rules: Record<string, Rule> = {
  penalty: rule(92, 4, 5),
  red: rule(92, 4, 5),
  red2: rule(92, 4, 5),
  own: rule(100, 5, 1),
  post: rule(84, 1.2, 2),
  bigsave: rule(84, 1.2, 2),
  near: rule(80, 1.2, 2),
  penready: rule(76, 6, 5),
  added: rule(74, 9, 30),
  name: rule(68, 0.35, 3),
  shot: rule(68, 0.35, 5, 0.62),
  header: rule(66, 0.4, 5, 0.7),
  through: rule(64, 0.5, 6, 0.6),
  cross: rule(64, 0.6, 6, 0.7),
  yellow: rule(64, 3, 5),
  wide: rule(60, 2, 5, 0.9),
  save: rule(58, 1, 4, 0.8),
  block: rule(58, 0.8, 5, 0.75),
  kickoff: rule(60, 3, 20),
  second: rule(60, 3, 20),
  foul: rule(56, 1.6, 7, 0.75),
  slide: rule(54, 1, 9, 0.7),
  freekick: rule(52, 4, 9, 0.9),
  corner: rule(50, 2.5, 8, 0.75),
  offside: rule(50, 3, 6),
  sub: rule(46, 6, 12),
  'tight.draw': rule(44, 10, 300),
  'tight.one': rule(44, 10, 300),
  tackle: rule(44, 0.8, 9, 0.5),
  again: rule(42, 2, 20, 0.6),
  attack: rule(40, 1, 13, 0.7),
  goodpass: rule(40, 1, 14, 0.55),
  win: rule(30, 0.7, 18, 0.3),
  build: rule(24, 1, 13, 0.7),
}
/** Seconds of quiet a call needs before it, so ordinary play can breathe. */
const quiet = (weight: number) => (weight >= 56 ? 0.15 : weight >= 44 ? 0.8 : weight >= 36 ? 2.2 : 4.5)

const tables: Record<Who, Record<string, readonly Line[]>> = { lead: recorded.lead, co: recorded.co }
/** Plain spelling of a shirt name, as used in the clip file names. */
export const slug = (name: string) =>
  name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '')
const names = new Map((recorded.lead.name ?? []).map((line) => [line[0].slice(5), line]))

// ---- Choosing a line

const heardKey = '92.heard'
// Oldest first. Kept between sessions, so a new match does not open with yesterday's jokes.
const heard: string[] = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem(heardKey) ?? '[]')
    return Array.isArray(saved) ? saved.filter((x) => typeof x === 'string').slice(-120) : []
  } catch {
    return []
  }
})()
const chosen = new Map<string, Line>()

function options(who: Who, events: string[]): Line[] {
  const place = audio.currentGround()
  const out: Line[] = []
  for (const event of events)
    for (const key of [event, event + '.' + place, place === 'skardu' ? '' : event + '.grass'])
      if (tables[who][key]) out.push(...tables[who][key])
  return out
}
/** The line that will be used next for these events, decided early so its recording can be fetched. */
function next(who: Who, events: string[]): Line | undefined {
  const key = who + audio.currentGround() + events.join()
  let line = chosen.get(key)
  if (line) return line
  const all = options(who, events)
  if (!all.length) return
  const fresh = all.filter((l) => !heard.includes(who + '/' + l[0]))
  line = fresh.length
    ? fresh[Math.floor(Math.random() * fresh.length)]
    : all.reduce((a, b) => (heard.indexOf(who + '/' + a[0]) <= heard.indexOf(who + '/' + b[0]) ? a : b))
  chosen.set(key, line)
  return line
}
function use(who: Who, events: string[], line: Line) {
  chosen.delete(who + audio.currentGround() + events.join())
  const id = who + '/' + line[0]
  const at = heard.indexOf(id)
  if (at >= 0) heard.splice(at, 1)
  heard.push(id)
  if (heard.length > 120) heard.shift()
}
function remember() {
  try {
    localStorage.setItem(heardKey, JSON.stringify(heard))
  } catch {
    /* Session only. */
  }
}

// ---- Recordings: fetched one at a time ahead of need, decoded off the main thread, few kept.

const cache = new Map<string, AudioBuffer>()
const loading = new Map<string, Promise<AudioBuffer | undefined>>()
const wanted: string[] = []
let fetching = false
const cacheSize = 32

function fetchLine(path: string): Promise<AudioBuffer | undefined> {
  const ready = cache.get(path)
  if (ready) {
    cache.delete(path)
    cache.set(path, ready)
    return Promise.resolve(ready)
  }
  let job = loading.get(path)
  if (!job) {
    job = audio.loadSpeech(path).then((buffer) => {
      loading.delete(path)
      if (buffer) {
        cache.set(path, buffer)
        if (cache.size > cacheSize) cache.delete(cache.keys().next().value!)
      }
      return buffer
    })
    loading.set(path, job)
  }
  return job
}
function warm(who: Who, line: Line | undefined, urgent = false) {
  if (!line || !audio.commentary) return
  const path = who + '/' + line[0]
  if (cache.has(path) || loading.has(path) || wanted.includes(path)) return
  if (urgent) wanted.unshift(path)
  else wanted.push(path)
  if (wanted.length > 24) wanted.length = 24
  pump()
}
function pump() {
  if (fetching || !wanted.length) return
  fetching = true
  void fetchLine(wanted.shift()!).then(() => {
    fetching = false
    pump()
  })
}
// What cannot wait for a download when it happens.
const ready: [Who, string][] = [
  ['lead', 'goal.home'], ['lead', 'goal.rival'], ['lead', 'shot'], ['lead', 'near'], ['lead', 'bigsave'],
  ['lead', 'cross'], ['lead', 'through'], ['lead', 'attack'], ['lead', 'wide'], ['lead', 'save'],
  ['lead', 'post'], ['lead', 'header'], ['lead', 'block'], ['co', 'goal.home'], ['lead', 'foul'],
]
function prime() {
  for (const [who, event] of ready) warm(who, next(who, [event]))
}

// ---- The director

let current: { weight: number; ends: number; review?: boolean } | undefined
let queue: Call[] = []
/** Chosen, and waiting out its gap. */
let waiting: Call | undefined
let timer = 0
let turn = 0
let lastEnd = -10
let lastBig = -10
const restUntil = new Map<string, number>()
const listeners = new Set<(who: Who, words: string, seconds: number) => void>()
/** The last lines on air, newest last. */
export const spoken: { at: number; who: Who; line: string }[] = []
/** Called with the words as a line goes out, for captions. */
export function onWords(listen: (who: Who, words: string, seconds: number) => void) {
  listeners.add(listen)
}

function clearQueue() {
  queue = []
  waiting = undefined
  if (timer) clearTimeout(timer)
  timer = 0
}
export function silence(fade = 0.15) {
  turn++
  clearQueue()
  current = undefined
  audio.hush(fade)
}
/** Wait on the audio clock, so a paused match holds the thought. */
function after(seconds: number, run: () => void) {
  if (timer) clearTimeout(timer)
  const due = audio.audioTime() + seconds
  const check = () => {
    timer = 0
    if (!audio.commentary || audio.commentaryVolume <= .01 || !audio.sound || audio.volume <= .001) {
      silence()
      return
    }
    const left = due - audio.audioTime()
    if (left > 0.02 || !audio.canSpeak()) timer = window.setTimeout(check, Math.max(60, left * 1000))
    else run()
  }
  timer = window.setTimeout(check, Math.max(0, seconds * 1000))
}
function advance() {
  while (queue.length) {
    const call = queue.shift()!
    if (audio.audioTime() + call.gap > call.until || (call.odds !== undefined && Math.random() > call.odds)) continue
    const line = call.exact ?? next(call.who, call.events)
    if (!line) continue
    warm(call.who, line, true)
    waiting = call
    after(call.gap, () => air(call, line))
    return
  }
}
function air(call: Call, line: Line) {
  waiting = undefined
  const mine = ++turn
  const path = call.who + '/' + line[0]
  current = { weight: call.weight, ends: audio.audioTime() + line[1], review: call.review }
  const go = (buffer: AudioBuffer | undefined) => {
    if (mine !== turn) return
    const now = audio.audioTime()
    const level = call.weight >= 100 ? 1.12 : 1
    const done = () => {
      if (mine !== turn) return
      current = undefined
      lastEnd = audio.audioTime()
      advance()
    }
    if (!buffer || now > call.until + 0.4 || !audio.speak(buffer, level, done)) {
      current = undefined
      // An answer makes no sense without the line it answers.
      if (call.weight < 96) clearQueue()
      advance()
      return
    }
    current = { weight: call.weight, ends: now + buffer.duration, review: call.review }
    if (call.weight >= 60) lastBig = now
    use(call.who, call.events, line)
    spoken.push({ at: now, who: call.who, line: line[2] })
    if (spoken.length > 80) spoken.shift()
    for (const listen of listeners) listen(call.who, line[2], buffer.duration)
    // Choose the next one now, while there is time to fetch it.
    if (!call.exact) warm(call.who, next(call.who, call.events))
  }
  const buffer = cache.get(path)
  if (buffer) go(buffer)
  else void fetchLine(path).then(go)
}

/** Put a prepared exchange on air. It clears anything smaller out of the way. */
function sequence(calls: Call[], opening = 0) {
  if (!audio.canSpeak() || !calls.length) return
  if (current) silence(0.09)
  else clearQueue()
  calls[0].gap = opening
  queue = calls
  advance()
}
const line = (who: Who, event: string | string[], weight: number, gap = 0.25, odds?: number, stay = 14): Call => ({
  who,
  events: Array.isArray(event) ? event : [event],
  weight,
  gap,
  odds,
  until: audio.audioTime() + stay,
})

function say(event: string, reply?: string | string[], replyOdds = 0.4, words?: Line, delay = 0): boolean {
  const r = rules[event]
  if (!audio.canSpeak()) return false
  const now = audio.audioTime()
  if (now < (restUntil.get(event) ?? 0)) return false
  if (!words && Math.random() > r.odds) {
    // Passing on it once settles it for a while; some callers ask every frame.
    restUntil.set(event, now + r.rest * 0.4)
    return false
  }
  const calls: Call[] = [{ who: 'lead', events: [event], weight: r.weight, gap: delay, until: now + r.fresh + delay, exact: words }]
  if (reply)
    calls.push({
      who: 'co', events: Array.isArray(reply) ? reply : [reply],
      weight: Math.min(50, r.weight - 12), gap: 0.3, until: now + r.fresh + 4.5, odds: replyOdds,
    })
  if (current || waiting || queue.length) {
    const standing = Math.max(current?.weight ?? 0, waiting?.weight ?? 0, ...queue.map((c) => c.weight))
    if (r.weight >= 56 && r.weight >= standing + 14) {
      silence(0.07)
    } else {
      // Wait for the end of the line if the moment will keep.
      const left = current ? Math.max(0, current.ends - now) : 0.4
      if (r.weight < 44 || left + 0.2 > r.fresh || waiting || queue.some((c) => c.weight >= r.weight)) return false
      restUntil.set(event, now + r.rest)
      for (const c of calls) c.gap ||= 0.2
      queue = calls
      if (!current) advance()
      return true
    }
  } else if (r.weight < 74 && now - lastEnd < quiet(r.weight)) return false
  restUntil.set(event, now + r.rest)
  if (words) {
    clearQueue()
    queue = calls.slice(1)
    air(calls[0], words)
  } else {
    queue = calls
    advance()
  }
  return true
}

// A live observation is only useful at that instant. Don't queue a belated
// reaction or cut into a lead call for one.
function observe(event: string | undefined, rest = 19, gap = .7) {
  if (!event || !recorded.co[event] || !audio.canSpeak() || current || waiting || queue.length) return false
  const now = audio.audioTime()
  if (now - lastEnd < gap || now < (restUntil.get(event) ?? 0) || now < (restUntil.get('observation') ?? 0)) return false
  restUntil.set(event, now + rest)
  restUntil.set('observation', now + 5)
  sequence([line('co', event, 39, 0, undefined, .45)])
  return true
}

// ---- Watching the match

let match: Match | undefined
let kits: readonly [number, number] = [0, 1]
let phase = ''
let half = 1
let goals = 0
let incident: Match['incident'] = null
let dead: Match['dead'] = null
/** The dead ball has been talked about already, so its restart needs no words. */
let told = false
let cards = 0
let bench = 0
let possession = 0
let passes = 0
/** The pass being shaped, then the one in the air. */
let delivery = ''
let flying = ''
let deliveredAt = -10
let deliveredBy = -1
let savedAt = -10
let shotAt = -10
let shotOpen = false
let namedAt = -10
let slideAt = -10
let dangerSince = -1
let calmSince = 0
let saidAdded = false
let saidTight = false
let chatAfter = 8
let goalAt = -100
let lastGoalMine = false
const exchange = new Exchanges()
let turnover = -10
let checkedManUp = false
let lastPost = -10
let lastObservationCheck = -1

function meet(m: Match) {
  match = m
  phase = m.phase
  half = m.half
  goals = m.scoreLog.length
  incident = dead = null
  told = false
  bench = m.bench.length
  possession = m.possession
  passes = cards = 0
  shotOpen = saidAdded = saidTight = false
  delivery = flying = ''
  deliveredAt = shotAt = slideAt = namedAt = savedAt = -10
  dangerSince = -1
  calmSince = 0
  goalAt = -100
  chatAfter = 9
  restUntil.clear()
  turnover = lastPost = -10
  lastEnd = lastBig = -10
  lastObservationCheck = -1
  checkedManUp = false
  exchange.clear()
  for (const p of m.players) if (p.role === 9) {
    warm('lead', names.get(slug(p.name)), true)
    warm('co', recorded.co['receive.' + slug(p.name)]?.[0], true)
  }
}

const outOf = (n: number) => Math.random() < n

/** Call once per frame, before the tick's sounds are cleared. */
export function follow(m: Match, clubs: readonly [number, number]) {
  if (m !== match) {
    meet(m)
    prime()
  }
  kits = clubs
  const ball = m.ball.p
  const x = m.dir(m.possession) > 0 ? 105 - ball.x : ball.x
  const reach = Math.hypot(x, ball.z)
  if (m.pending && m.phase === 'play') {
    const p = m.pending
    if (p.action === 'shot' && m.holder && audio.commentary)
      warm('lead', names.get(slug(m.holder.name)), true)
    const far = Math.hypot(p.velocity.x, p.velocity.z)
    delivery = p.throwIn ? '' : p.action === 'lob' && x < 34 && Math.abs(ball.z) > 13 ? 'cross'
      : p.action === 'through' && x < 48 ? 'through' : p.action === 'lob' && far > 13 ? 'long' : 'pass'
  }

  for (const sound of m.tickSounds) {
    if (sound === 'kick') {
      flying = ''
      exchange.clear()
      shotAt = m.time
      shotOpen = true
      const by = m.players[m.lastTouch]
      const call = by && names.get(slug(by.name))
      warm('lead', call, true)
      warm('lead', next('lead', [by?.team ? 'goal.rival' : 'goal.home']), true)
      if (m.restart === 'Penalty' && m.timer < 1.5) continue
      if (reach > 9) {
        if (call && cache.has('lead/' + call[0]) && outOf(by.role === 9 ? .79 : .45)) {
          if (say('name', undefined, 0, call)) namedAt = m.time
        } else say('shot')
      }
    } else if (sound === 'pass') {
      exchange.kick(m)
      deliveredAt = m.time
      deliveredBy = m.lastTouch
      passes++
      flying = m.lastDelivery === 'through' && x < 48 ? 'through'
        : m.lastDelivery === 'lob' ? delivery === 'cross' ? 'cross' : 'long' : 'pass'
      if (flying === 'cross') say('cross')
      else if (flying === 'through') say('through')
      delivery = ''
      const receiver = m.players[m.target]
      if (receiver && receiver.role > 7) warm('lead', names.get(slug(receiver.name)))
    } else if (sound === 'header') {
      if (x < 15 && m.time - deliveredAt < 3.4) say('header')
    } else if (sound === 'save') {
      if (shotOpen) {
        const big = m.lastSaveSpeed > 19
        if (big) savedAt = m.time
        say(big ? 'bigsave' : 'save', big ? 'bigsave' : undefined, 0.5)
      }
      shotOpen = false
    } else if (sound === 'post') {
      lastPost = m.time
      shotOpen = false
      say('post', ['post', 'near'], 0.55)
    } else if (sound === 'nearmiss') {
      shotOpen = false
      say('near', 'near', 0.5)
    } else if (sound === 'impact') {
      if (!m.incident && shotOpen) {
        shotOpen = false
        say('block')
      }
    } else if (sound === 'slide') slideAt = m.time
    else if (sound === 'card' && m.incident) {
      cards++
      if (m.incident.card === 'red') say('red', 'red', 0.8)
      else if (cards === 2) say('red2', 'red', 0.8)
      else say('yellow', 'yellow', 0.35)
    }
  }

  if (m.incident !== incident) {
    incident = m.incident
    if (incident) {
      cards = 0
      shotOpen = false
      if (m.restart === 'Penalty') say('penalty', 'penalty', 0.7)
      else say('foul', 'foul', 0.5)
    }
  }
  if (m.dead !== dead) {
    dead = m.dead
    if (dead) stopped(m, dead)
  }
  if (m.scoreLog.length !== goals) {
    goals = m.scoreLog.length
    shotOpen = false
    goalAt = m.time
    scored(m)
  }
  if (m.phase !== phase) changed(m)
  if (m.bench.length !== bench) {
    if (m.bench.length < bench && m.phase !== 'interval') {
      audio.applause(0.6)
      say('sub', 'sub', 0.45)
    }
    bench = m.bench.length
  }
  // The board goes up a little early, and only in the second half do the words fit.
  if (m.half === 2 && m.addedMinutes && m.clock > 5380 && !saidAdded) saidAdded = say('added', 'added', 0.6)
  if (m.phase !== 'play' || m.incident || m.dead) return
  running(m, x, reach)
}

/** The ball has gone dead. Whatever there is to say about it belongs here, not to the restart that follows. */
function stopped(m: Match, scene: NonNullable<Match['dead']>) {
  told = true
  const { cause, kind } = scene
  if (cause === 'offside') say('offside', undefined, 0, undefined, 0.35)
  else if (cause === 'wide') say('wide', 'wide', 0.55)
  else if (kind === 'Corner') {
    // A great save speaks for itself.
    if (m.time - savedAt > 2.5) say('corner', 'corner', 0.35)
  } else if (cause === 'side' || cause === 'line') {
    if (outOf(0.4)) chatter(m)
  }
  settleDown(m)
}
/** Nothing that was being built is still going on. */
function settleDown(m: Match) {
  shotOpen = false
  exchange.clear()
  turnover = -10
  delivery = flying = ''
  dangerSince = -1
  calmSince = m.time
  passes = 0
}

function running(m: Match, x: number, reach: number) {
  if (shotOpen && m.time - shotAt > 3) shotOpen = false
  const holder = m.owner >= 0 ? m.players[m.owner] : undefined
  if (m.possession !== possession) {
    possession = m.possession
    passes = 0
    dangerSince = -1
    calmSince = m.time
    const winner = m.players[m.lastTouch]
    const quick = m.time - turnover < 3
    turnover = m.time
    exchange.clear()
    flying = ''
    if (holder?.holding && !shotOpen && m.time - shotAt > 3) observe('claimed', 36)
    if (winner?.role && winner.team === possession && !shotOpen) {
      if (winner.slide > 0 || (winner.tackle > 0 && m.time - slideAt < 1.1)) {
        if (say('slide', 'slide', 0.55)) audio.applause(0.45, 0.2)
      } else if (winner.tackle > 0) say('tackle')
      else if (holder && !(quick && observe('regain', 28))) say('win')
    }
  }
  if (holder && flying && holder.i !== deliveredBy) {
    const read = exchange.control(m)
    if (!observe(read, read?.startsWith('receive.') ? 14 : 20, .32) &&
        holder.team === m.players[deliveredBy]?.team && m.time - deliveredAt > 0.5 && flying !== 'pass')
      say('goodpass', 'goodpass', 0.35)
    flying = ''
  }
  if (holder?.role && !m.pending && m.time - lastObservationCheck > .35) {
    lastObservationCheck = m.time
    if (!checkedManUp && m.stats[holder.team].reds < m.stats[1-holder.team].reds)
      checkedManUp = observe('manup', 65, 3.5)
    if (x > 19 && x < 48 && m.players.some(p => p.team === holder.team && p.passRun > .8 &&
        !p.sentOff && p.vel.x * m.dir(p.team) > 3.2 && (p.pos.x - m.ball.p.x) * m.dir(p.team) > 1.5))
      observe('run', 26)
    if (m.half === 2 && m.clock > 5160 && m.stats[0].goals === m.stats[1].goals) observe('decider', 120, 4)
    else if (audio.currentGround() === 'skardu' && x < 20 && x > 10 && m.time > 20 && m.held > 1.3)
      observe('drums', 145, 5)
  }
  // Danger: the ball carried or played into the last third by an outfield player.
  if (holder?.role && x < 33) {
    if (dangerSince < 0) {
      dangerSince = m.time
      if (m.time - calmSince > 3) say('attack')
    }
  } else if (x > 42 && dangerSince >= 0) {
    dangerSince = -1
    calmSince = m.time
  }
  if (passes >= 5 && holder?.role && x > 30) {
    if (say('build')) passes = 0
  }
  if (m.half === 2) {
    // Regulation often ends on the spot, so only speak of added time once some has been played.
    if (!saidAdded && m.stoppageSeconds > 12) saidAdded = say('added', 'added', 0.6)
    if (!saidTight && m.clock > 4500 && m.clock < 5300 && reach > 36) {
      const gap = Math.abs(m.stats[0].goals - m.stats[1].goals)
      saidTight = gap > 1 || say(gap ? 'tight.one' : 'tight.draw')
    }
  }
  if (reach > 34) chatter(m)
}

/** The co-commentator fills a real lull, never a moment that might become one. */
function chatter(m: Match) {
  if (!audio.canSpeak() || current || waiting || queue.length) return
  const now = audio.audioTime()
  if (now - lastEnd < chatAfter || now - lastBig < 5) return
  chatAfter = 14 + Math.random() * 14
  const events = ['chat']
  if (m.half === 2 && m.clock > 4800) events.push('late.chat')
  if (audio.currentGround() === 'skardu' && kits.includes(3)) events.push('chat.white')
  queue = [line('co', events, 14, 0, undefined, 3)]
  advance()
}

function changed(m: Match) {
  const before = phase
  phase = m.phase
  if (phase === 'restart') {
    // What was said while the ball was dead is not said again.
    const kind = told ? '' : m.restart
    if (kind === 'Goal kick' && shotOpen && m.time - shotAt < 3.2) say('wide', 'wide', 0.55)
    else if (kind === 'Corner') say('corner', 'corner', 0.35)
    else if (kind === 'Penalty') say('penready')
    else if (kind === 'Offside') say('offside')
    else if (kind === 'Free kick') {
      const spot = m.dir(m.possession) > 0 ? 105 - m.ball.p.x : m.ball.p.x
      if (Math.hypot(spot, m.ball.p.z) < 31) say('freekick', 'freekick', 0.45)
    } else if (kind === 'Throw-in' || kind === 'Goal kick') chatter(m)
    told = false
    settleDown(m)
    warm('lead', next('lead', ['penalty']))
  } else if (phase === 'play' && before === 'restart' && m.restart === 'Kick-off') {
    if (m.half !== half) say('second')
    else if (m.elapsed < 1.5 && m.half === 1) say('kickoff')
    else say('again')
    half = m.half
  } else if (phase === 'interval') {
    sequence([line('lead', 'half', 96), line('co', 'half', 60, 0.4, 0.85)], 1)
    audio.applause(0.8, 0.9)
  }
}

function scored(m: Match) {
  const row = m.scoreLog.at(-1)!
  const mine = row.team === Number(m.away)
  const club = kits[row.team] + 1
  const lead = m.stats[row.team].goals - m.stats[1 - row.team].goals
  const late = m.clock >= 5160 && lead >= 0 && lead <= 1
  const own = row.name.endsWith('(OG)')
  lastGoalMine = mine
  const opening = own ? 'own'
    : !mine ? 'goal.rival'
    : lead === 0 && outOf(0.65) ? 'level'
    : late ? 'late'
    : lead >= 4 ? 'rout'
    : (row.distanceM ?? 0) >= 23 && outOf(0.7) ? 'goalfar'
    : row.shotType === 'header' && outOf(0.7) ? 'goalhead'
    : (row.shotType === 'chip' || row.shotType === 'finesse' || row.badge === 'PENALTY') && outOf(0.5) ? 'goalcool'
    : 'goal.home'
  const events = opening === 'late' && m.clock >= 5400 ? ['late.92'] : [opening]
  const calls = [line('lead', events, 100)]
  const scorer = own ? undefined : names.get(slug(row.name))
  if (scorer && m.time - namedAt > 2.5) calls.push(line('lead', '#' + scorer[0], 98, 0.12))
  const special = goalSubject(m.scoreLog, m.time - lastPost < .48 && m.lastShot.at <= lastPost)
  if (special) calls.push(line('co', special, 84, .36))
  else if (lead === 1 && opening !== 'late') calls.push(line('lead', `#clublead-${club}`, 96, 0.3, 0.75))
  else if (lead !== 0 || !mine) calls.push(line('lead', `#clubgoal-${club}`, 96, 0.3, 0.4))
  const reply = !mine ? 'goal.rival' : late ? 'late' : lead === 0 ? 'level' : 'goal.home'
  if (!special && !own)
    calls.push(line('co', reply === 'late' || reply === 'level' ? [reply, 'goal.home'] : reply, 70, 0.45, 0.48))
  for (const call of calls) call.until += 6
  sequence(calls, 0.12)
}

/** The final whistle. title is true when this result wins the league. */
export function finished(m: Match, title: boolean) {
  const ours = m.stats[0].goals, theirs = m.stats[1].goals
  const won = m.forfeitedBy === null ? Math.sign(ours - theirs) : m.forfeitedBy ? 1 : -1
  const end = won > 0 ? 'full.win' : won < 0 ? 'full.loss' : 'full.draw'
  const calls = title
    ? [line('lead', 'title', 100), line('co', 'title', 90, 0.5)]
    : [line('lead', end, 100), line('co', end, 80, 0.4, 0.9)]
  if (won && !title) calls.splice(1, 0, line('lead', `#clubwin-${kits[won > 0 ? 0 : 1] + 1}`, 98, 0.2, won > 0 ? 0.6 : 0))
  for (const call of calls) call.until += 6
  sequence(calls, 1.5)
  audio.applause(1, 1.2)
  remember()
}

// A single named clip is addressed as #file, so it can sit in a sequence like any other call.
for (const row of [recorded.lead.name, recorded.lead.clublead, recorded.lead.clubgoal, recorded.lead.clubwin])
  for (const clip of row ?? []) tables.lead['#' + clip[0]] = [clip]

audio.onScene((scene) => {
  if (scene === 'menu') {
    if (match) remember()
    match = undefined
    silence(0.25)
  } else if (scene === 'walkout') {
    match = undefined
    sequence([line('lead', 'walkout', 60), line('co', 'walkout', 50, 0.45)], 0.9)
    prime()
  } else if (scene === 'lineup') {
    if (!current && !waiting && !queue.length) sequence([line('co', 'lineup', 50)], 0.5)
  } else if (scene === 'match' && !match) {
    // Skipping the walkout cuts the welcome, but a goal call may run on.
    silence(0.2)
  }
  if (scene !== 'replay') {
    queue = queue.filter(call => !call.review)
    if (waiting?.review || current?.review) silence(.16)
  }
})

/** Called once on entry to a replay, after the clip and its markers are known.
 * Never repeat the line when scrubbing, stepping or cutting to a second angle. */
export function review(marks: readonly Mark[], clip: readonly Frame[]) {
  if (!audio.canSpeak() || !match) return
  const subject = replaySubject(marks,clip)
  const goal = marks.some(m => m.kind === 'goal') && match.time - goalAt < 6
  if (!subject && (!goal || !outOf(.56))) return
  const now = audio.audioTime()
  if (now < (restUntil.get(subject || 'replay') ?? 0)) return
  restUntil.set(subject || 'replay', now + (subject ? 18 : 8))
  const calls = subject ? [line('co', subject, 44, .48)]
    : [line('lead', 'replay', 40, .72), line('co', lastGoalMine ? ['replay','replay.goal'] : 'replay', 38,.5,.26)]
  for (const call of calls) {
    call.review = true
    warm(call.who, next(call.who, call.events), true)
  }
  if (current || waiting || queue.length) queue.push(...calls)
  else sequence(calls,calls[0].gap)
}

/** Connect the settings dialog: a checkbox #commentary and a 0 to 100 range #commentaryMix. Either may be absent. */
export function bindControls(root: ParentNode = document) {
  const on = root.querySelector<HTMLInputElement>('#commentary')
  const level = root.querySelector<HTMLInputElement>('#commentaryMix')
  const show = () => {
    if (on) on.checked = audio.commentary
    if (level) {
      level.value = String(Math.round(audio.commentaryVolume * 100))
      level.disabled = !audio.commentary
    }
  }
  on?.addEventListener('change', () => {
    audio.setCommentary(on.checked)
    if (on.checked && match) prime()
    else silence(0.1)
    show()
  })
  level?.addEventListener('input', () => audio.setCommentaryVolume(level.valueAsNumber / 100))
  show()
}
