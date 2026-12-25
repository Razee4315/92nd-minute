import assert from 'node:assert/strict'
import { simulate, stages } from './src/freekick'
import { Attack } from './src/attack'
import {
  BREAK_BONUS_POINTS,
  KICK_BONUS_POINTS,
  breakCoachingTip,
  breakObjectiveFor,
  breakTier,
  createChallengeBackHandler,
  evaluateBreakAttempt,
  evaluateKick,
  kickCoachingTip,
  kickObjectiveFor,
  kickTier,
  loadBreakProgress,
  loadKickProgress,
  recordBreakRun,
  recordKickRun,
  safeGet,
  safeSet,
  saveBreakProgress,
  saveKickProgress,
  type StorageLike,
} from './src/challenge'

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>(Object.entries(initial))
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v)
    },
  }
}

function throwingStorage(): StorageLike {
  return {
    getItem: () => {
      throw new Error('Blocked storage read')
    },
    setItem: () => {
      throw new Error('Blocked storage write')
    },
  }
}

// 1. Storage resilience & legacy PB migration
{
  const broken = throwingStorage()
  assert.equal(safeGet('92.best', broken), null)
  assert.doesNotThrow(() => safeSet('92.best', '123', broken))
  assert.equal(loadKickProgress(broken).bestClassic, 0)
  assert.equal(loadBreakProgress(broken).bestScore, 0)

  const legacy = memoryStorage({ '92.best': '825', '92.endless': '640' })
  const migrated = loadKickProgress(legacy)
  assert.equal(migrated.bestClassic, 825)
  assert.equal(migrated.bestEndless, 640)
  migrated.bestClassic = 1125
  saveKickProgress(migrated, legacy)
  assert.equal(legacy.getItem('92.best'), '1125')
  assert.equal(loadKickProgress(legacy).bestClassic, 1125)
}

// 2. Free kick objectives, evaluation, bonus points, tiers, and coaching tips
{
  // Stage 1 (index 1) has low bonus star (high: 0.58), should avoid asking for top-corner
  const stage2Obj = kickObjectiveFor('Free kick', 1, stages[1], 1)
  assert.notEqual(stage2Obj.id, 'top-corner')

  // Simulate real bullseye sweet-spot shot on Stage 0
  const s0 = stages[0]
  const aim0 = { z: s0.bonus, y: s0.high, curl: 0 }
  const shot0 = simulate(s0, aim0, 0.7)
  assert.equal(shot0.result, 'Bullseye')
  const obj0 = kickObjectiveFor('Free kick', 0, s0, 0)
  assert.equal(obj0.id, 'star-power')
  const ev0 = evaluateKick({
    shot: shot0,
    aim: aim0,
    setup: s0,
    objective: obj0,
    streakBefore: 2,
  })
  assert.equal(ev0.objectiveHit, true)
  assert.equal(ev0.bonusPoints, KICK_BONUS_POINTS)
  assert.equal(ev0.totalKickPoints, shot0.points + KICK_BONUS_POINTS)
  assert.equal(ev0.streakAfter, 3)
  assert.equal(ev0.callout, 'PINPOINT BULLSEYE')
  assert.ok(ev0.badges.some((b) => b.text.includes('Bonus +' + KICK_BONUS_POINTS)))
  assert.ok(ev0.badges.length <= 4)

  // Curled goal objective on Stage 2 (index 2)
  const s2 = stages[2]
  const aim2 = { z: s2.bonus, y: s2.high, curl: 1 }
  const shot2 = simulate(s2, aim2, 0.7)
  const obj2 = kickObjectiveFor('Free kick', 2, s2, 0)
  assert.equal(obj2.id, 'curl-goal')
  const ev2 = evaluateKick({
    shot: shot2,
    aim: aim2,
    setup: s2,
    objective: obj2,
    streakBefore: 0,
  })
  assert.equal(ev2.objectiveHit, true)
  assert.equal(ev2.bonusPoints, KICK_BONUS_POINTS)

  // Miss resets streak, yields 0 bonus, and gives contextual coaching tip
  const miss = evaluateKick({
    shot: { scored: false, result: 'Blocked', points: 0, power: 0.72, speed: 94 },
    aim: { z: 0, y: 1.5, curl: 0 },
    setup: s0,
    objective: obj0,
    streakBefore: 4,
  })
  assert.equal(miss.objectiveHit, false)
  assert.equal(miss.bonusPoints, 0)
  assert.equal(miss.streakAfter, 0)
  assert.match(miss.tip, /bend/i)
  assert.match(kickCoachingTip({ result: 'Crossbar', power: 0.7 }, aim0), /Inches away/i)
  assert.match(kickCoachingTip({ result: 'Too high', power: 0.92 }, aim0), /earlier/i)
  assert.match(kickCoachingTip({ result: 'Wide', power: 0.45 }, aim0), /longer/i)

  // Tiers & PB recording with baselineBest
  assert.equal(kickTier('Free kick', 200, 0).name, 'Contender')
  assert.equal(kickTier('Free kick', 450, 0).name, 'Club')
  assert.equal(kickTier('Free kick', 1050, 0).name, 'Maestro')
  assert.equal(kickTier('Free kick', 1400, 0).name, 'Legend')
  assert.equal(kickTier('Free kick', 1400, 0).nextTarget, null)
  assert.equal(kickTier('Sudden death', 900, 8).name, 'Clinical')

  const store = memoryStorage()
  const prog = loadKickProgress(store)
  // Simulate mid-run save before run end
  prog.bestClassic = 900
  saveKickProgress(prog, store)
  const run1 = recordKickRun(
    prog,
    { mode: 'Free kick', score: 900, streak: 4, baselineBest: 600 },
    store,
  )
  assert.equal(run1.isNewBest, true)
  assert.equal(run1.prevBest, 600)
  assert.equal(run1.delta, 300)
  assert.equal(run1.tier.name, 'Captain')
  assert.equal(loadKickProgress(store).bestClassic, 900)
  assert.equal(loadKickProgress(store).bestStreak, 4)

  // Duel records winner tally without overwriting solo PB
  recordKickRun(prog, { mode: 'Duel', score: 500, streak: 2, winner: 1 }, store)
  assert.deepEqual(loadKickProgress(store).duelWins, [0, 1])
}

// 3. Counterattack (3v2) objectives, skill scoring, coaching tips, and PB progression
{
  const obj0 = breakObjectiveFor(0, 0)
  const obj1 = breakObjectiveFor(1, 0)
  const obj2 = breakObjectiveFor(2, 0)
  const obj3 = breakObjectiveFor(3, 0)
  const obj4 = breakObjectiveFor(4, 0)
  assert.deepEqual(
    [obj0.id, obj1.id, obj2.id, obj3.id, obj4.id],
    ['team-move', 'lob-assist', 'beat-clock', 'curled-finish', 'star-strike'],
  )
  // Second run rotates objective set for replay variety
  assert.notEqual(breakObjectiveFor(0, 1).id, obj0.id)

  // Lob-assisted top-bins star strike with curl and 8.4s left
  const ev = evaluateBreakAttempt({
    scored: true,
    result: 'Top bins',
    passes: 2,
    usedLob: true,
    curl: -1,
    left: 8.4,
    elapsedToGoal: 5.6,
    power: 0.72,
    speed: 102,
    hasFlight: true,
    objective: obj1,
    streakBefore: 2,
  })
  // 100 base + 50 top bins + 25 star + 60 (2+ pass) + 25 lob + 20 curl + 40 pace (8*5) + 75 objective = 395
  assert.equal(ev.objectiveHit, true)
  assert.equal(ev.bonusPoints, BREAK_BONUS_POINTS)
  assert.equal(ev.points, 395)
  assert.equal(ev.streakAfter, 3)
  assert.ok(ev.headline.includes('+395'))
  assert.ok(ev.badges.length <= 4)

  // Failed attack (tackled, intercepted, time up, saved) gives 0 pts + tailored tip
  const tackled = evaluateBreakAttempt({
    scored: false,
    result: 'Tackled',
    passes: 0,
    usedLob: false,
    curl: 0,
    left: 7.2,
    elapsedToGoal: 0,
    power: 0,
    speed: 0,
    hasFlight: false,
    objective: obj0,
    streakBefore: 3,
  })
  assert.equal(tackled.points, 0)
  assert.equal(tackled.streakAfter, 0)
  assert.equal(tackled.objectiveHit, false)
  assert.match(tackled.tip, /pass early/i)
  assert.match(breakCoachingTip('Intercepted', 0, 1, false), /lob/i)
  assert.match(breakCoachingTip('Time up', 0, 1, false), /clock/i)
  assert.match(breakCoachingTip('Saved', 0.7, 1, true), /corner/i)

  // Verify real Attack physics integrates cleanly with evaluateBreakAttempt
  const liveAttack = new Attack(0)
  liveAttack.startCharge()
  for (let i = 0; i < 36; i++) liveAttack.tick(1 / 120, { forward: 0, right: Math.sign(liveAttack.aim.z), sprint: false })
  for (let i = 0; i < 46; i++) liveAttack.tick(1 / 120, { forward: 0, right: 0, sprint: false })
  liveAttack.shoot()
  for (let i = 0; i < 700 && !liveAttack.result; i++) liveAttack.tick(1 / 120, { forward: 0, right: 0, sprint: false })
  assert.equal(liveAttack.flight?.scored, true)
  const soloObj = breakObjectiveFor(0, 2)
  assert.equal(soloObj.id, 'solo-break')
  const physEval = evaluateBreakAttempt({
    scored: true,
    result: liveAttack.result,
    passes: liveAttack.passes,
    usedLob: false,
    curl: liveAttack.aim.curl,
    left: liveAttack.left,
    elapsedToGoal: 14 - liveAttack.left,
    power: liveAttack.flight!.power,
    speed: liveAttack.flight!.speed,
    hasFlight: true,
    objective: soloObj,
    streakBefore: 0,
  })
  assert.equal(physEval.objectiveHit, true)
  assert.ok(physEval.points >= 175)

  // Progression & PB persistence
  const store = memoryStorage()
  const bp = loadBreakProgress(store)
  const first = recordBreakRun(
    bp,
    { score: 780, goals: 4, bestRunStreak: 3, fastestGoal: 4.2, baselineBest: 0 },
    store,
  )
  assert.equal(first.isNewBest, true)
  assert.equal(first.tier.name, 'Clinical')
  assert.equal(loadBreakProgress(store).bestScore, 780)
  assert.equal(loadBreakProgress(store).bestGoals, 4)
  assert.equal(loadBreakProgress(store).fastestGoal, 4.2)
  assert.equal(loadBreakProgress(store).sweeps, 0)

  const second = recordBreakRun(
    bp,
    { score: 1260, goals: 5, bestRunStreak: 5, fastestGoal: 3.1, baselineBest: 780 },
    store,
  )
  assert.equal(second.isNewBest, true)
  assert.equal(second.delta, 480)
  assert.equal(second.tier.name, '92nd Legend')
  assert.equal(breakTier(1260).nextTarget, null)
  const saved = loadBreakProgress(store)
  assert.equal(saved.bestScore, 1260)
  assert.equal(saved.bestGoals, 5)
  assert.equal(saved.fastestGoal, 3.1)
  assert.equal(saved.sweeps, 1)
  assert.equal(saved.runs, 2)
}

// 4. Android window.minuteBack handler state machine
{
  let dialogOpen = false
  let activeGame = false
  const log: string[] = []
  const minuteBack = createChallengeBackHandler({
    isDialogOpen: () => dialogOpen,
    closeDialog: () => {
      dialogOpen = false
      log.push('close')
    },
    isActiveGame: () => activeGame,
    pauseGame: () => {
      dialogOpen = true
      log.push('pause')
    },
    toMainMenu: () => {
      log.push('menu')
    },
  })

  // Idle / pre-start or full-time -> returns to main menu and returns true
  assert.equal(minuteBack(), true)
  assert.deepEqual(log, ['menu'])

  // Active game -> pauses (opens dialog) and returns true
  activeGame = true
  assert.equal(minuteBack(), true)
  assert.equal(dialogOpen, true)
  assert.deepEqual(log, ['menu', 'pause'])

  // Dialog open -> closes dialog and returns true
  assert.equal(minuteBack(), true)
  assert.equal(dialogOpen, false)
  assert.deepEqual(log, ['menu', 'pause', 'close'])
}

console.log('Challenge objectives, scoring, progression, tiers, storage resilience and Android back handler passed')
