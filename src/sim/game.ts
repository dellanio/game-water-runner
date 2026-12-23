import { accelTime, comboMultiplier, cost, dropRate, echoesFor, portalSeconds, topSpeed, zeroLevels, type Levels, type UpgradeId } from './economy.ts';
import { MACH1, MILESTONES, SLICE_SPEED_CAP, speedFactor, sunRate, visualSpeed, type Milestone } from './milestones.ts';
import { PHASES, isPhase, phaseOf, type PhaseId } from './phases.ts';
import { missionAt, type Mission, type MissionKind } from './missions.ts';
import { EDGE, GRAVITY, JUMP_V, RAMP_V, SLOT, TRIAL, TRIALS, Track, clearance, slotX, type Coin, type PowerId, type Row, type RowKind } from './track.ts';

export type GameEvent =
  | { type: 'milestone'; milestone: Milestone } | { type: 'portal'; gain: number } | { type: 'hit' } | { type: 'jump' } | { type: 'land' } | { type: 'prestige'; echoes: number } | { type: 'unlock'; phase: PhaseId } | { type: 'phase'; phase: PhaseId }
  | { type: 'slide' } | { type: 'launch' } | { type: 'coin'; gain: number; streak: number } | { type: 'power'; power: PowerId } | { type: 'block' } | { type: 'near'; gain: number } | { type: 'pass'; kind: RowKind } | { type: 'mission'; text: string; gain: number } | { type: 'trial'; state: 'start' | 'clean' | 'lost'; name: string; hint: string; gain: number };
export interface SaveData { v: 1; drops: number; levels: Levels; echoes: number; total: number; run: number; reached: string[]; sun: number; phase?: PhaseId; unlocked?: PhaseId[]; mission?: [number, number] }

export const SLIDE_TIME = 0.78, POWER_TIME: Record<PowerId, number> = { ima: 10, dobro: 12, escudo: Infinity };
/** Seconds of income: one golden drop, a dodge at the last instant, a clean trial. */
const COIN = 0.16, NEAR = 0.8, CLEAN = 12;
/** Steering, in metres and seconds: how close counts as grazing, and how wide a portal and a ramp are. */
const GRAZE = 0.75, PORTAL = 1.8, RAMP = 1.55, { min, max, abs, exp } = Math;

export class Game {
  drops = 0; levels = zeroLevels(); echoes = 0;
  /** Real metres, double precision. Never sent to the GPU. */
  total = 0; run = 0;
  /** Visual metres; the world scrolls by this. */
  position = 0;
  speed = 1.4; boost = 0; combo = 0; stun = 0; sun = 0.9;
  x = 0; vx = 0; y = 0; vy = 0;
  /** Held steering, -1 to 1; and the place a finger points at, which wins over it. */
  axis = 0; aim: number | null = null; private lean = 0;
  /** How hard she is carving, -1 (left) to 1 (right): the body banks into it and the wave rises on the other side. */ carve = 0;
  reached = new Set<string>(['walk']);
  phase: PhaseId = 'laguna'; unlocked = new Set<PhaseId>(['laguna']);
  /** Seconds left of the slide; seconds left of each power (the shield lasts until it is spent). */
  sliding = 0; power: Record<PowerId, number> = { ima: 0, escudo: 0, dobro: 0 };
  missionIndex = 0; missionCount = 0; private streak = 0; private lastCoin = 9; private exposed = 9; private trialClean = false; private announced = new WeakSet<Row>();
  track = new Track();
  events: GameEvent[] = [];

  get top(): number { return Math.min(SLICE_SPEED_CAP, topSpeed(this.levels)); }
  get factor(): number { return speedFactor(this.speed); }
  get visual(): number { return visualSpeed(this.speed); }
  get income(): number { return this.speed * dropRate(this.levels, this.echoes) * comboMultiplier(this.combo); }
  get next(): Milestone | undefined { return phaseOf(this.phase).milestones.find((m) => !this.reached.has(m.id)); }
  get mission(): Mission { return missionAt(this.missionIndex); }
  get canPrestige(): boolean { return this.reached.has('mach1'); }

  /** Travel to another river: upgrades, drops and echoes come along; the run starts again from a walk so its animal can be raced. */
  setPhase(id: PhaseId): boolean {
    if (id === this.phase || !this.unlocked.has(id)) return false;
    this.phase = id; this.position = 0; this.speed = 1.4; this.boost = 0; this.combo = 0; this.stun = 0; this.x = 0; this.vx = 0; this.lean = 0; this.carve = 0; this.aim = null; this.y = 0; this.vy = 0; this.sliding = 0; this.power = { ima: 0, escudo: 0, dobro: 0 }; this.trialClean = false; this.track = this.trackFor(id);
    for (const m of phaseOf(id).milestones) if (m.rival === 'onca' || m.rival === 'carcara') this.reached.delete(m.id);
    this.events.push({ type: 'phase', phase: id }); return true;
  }
  private trackFor(id: PhaseId): Track { return new Track(7 + PHASES.findIndex((p) => p.id === id), id); }
  private unlock(milestone: string): void { for (const p of PHASES) if (p.unlock === milestone && !this.unlocked.has(p.id)) { this.unlocked.add(p.id); this.events.push({ type: 'unlock', phase: p.id }); } }

  /** Sideways speed at full lock: a skater's side-step at a walk, a surfer's bottom turn at speed. */
  get reach(): number { const t = min(1, max(0, (this.factor - 0.06) / 0.5)); return 4.6 + 7 * t * t * (3 - 2 * t); }
  /** Hold: -1 left, 1 right, 0 lets her glide straight again. */
  steer(axis: number): void { this.axis = max(-1, min(1, axis)); this.aim = null; }
  /** Point: she curves to that place and stays there. */
  head(x: number): void { this.aim = max(-EDGE, min(EDGE, x)); this.axis = 0; }
  /** One slot to the side, for a tap. */
  nudge(dir: -1 | 1): void { this.head((this.aim ?? this.x) + dir * SLOT); }
  private surf(dt: number): void {
    const v = this.reach, wet = this.y === 0, was = this.vx, ease = (rate: number): number => 1 - exp(-rate * dt); this.lean += (this.axis - this.lean) * ease(13);
    let want = this.aim === null ? this.lean * v : max(-v * 1.15, min(v * 1.15, (this.aim - this.x) * 5.5));
    // the bank pushes back softly instead of stopping her dead
    const side = Math.sign(want || was), room = max(0, EDGE - side * this.x) * 3.2, bank = room < abs(want) || room < abs(was); want = side * min(abs(want), room);
    this.vx += (want - this.vx) * ease((bank ? 13 : this.aim !== null ? 11 : abs(want) > abs(was) || want * was < 0 ? 7 : 4.6) * (wet ? 1 : 0.6)); this.x += this.vx * dt; if (abs(this.x) > EDGE) { this.x = Math.sign(this.x) * EDGE; this.vx = 0; }
    const push = (this.vx - was) / max(dt, 1e-3) / (v * 7), carve = max(-1, min(1, (this.vx / v) * 0.85 + push * 0.4)); this.carve += (carve - this.carve) * ease(9);
  }
  jump(): void { if (this.y === 0) { this.vy = JUMP_V; this.sliding = 0; this.events.push({ type: 'jump' }); } }
  /** Down: crouch and skid; in the air it also drops the runner back to the water. */
  slide(): void { if (this.y > 0) this.vy = Math.min(this.vy, -15); if (this.sliding < SLIDE_TIME * 0.6) { this.sliding = SLIDE_TIME; this.events.push({ type: 'slide' }); } }
  private earn(seconds: number): number { const gain = this.income * seconds * (this.power.dobro > 0 ? 2 : 1); this.drops += gain; return gain; }
  private progress(kind: MissionKind, n = 1): void {
    const m = this.mission; if (m.kind !== kind) return; this.missionCount += n; if (this.missionCount < m.goal) return;
    this.missionIndex++; this.missionCount = 0; this.events.push({ type: 'mission', text: m.text, gain: this.earn(m.reward) });
  }
  private hit(row: Row): void {
    row.broken = true; if (this.power.escudo > 0) { this.power.escudo = 0; this.stun = 0.5; this.events.push({ type: 'block' }); return; }
    this.speed *= 0.55; this.combo = 0; this.boost = 0; this.stun = 1.4; this.trialClean = false; if (this.mission.kind === 'clean') this.missionCount = 0; this.events.push({ type: 'hit' });
  }
  private cross(row: Row): void {
    const off = abs(this.x - slotX(row.lane)), trial = TRIALS[this.phase];
    if (row.trial === 0) this.trialClean = true;
    if (row.kind === 'portal') { if (off < PORTAL) { const gain = this.earn(portalSeconds(this.levels)); this.combo++; this.boost = 3; this.events.push({ type: 'portal', gain }); this.progress('portal'); } }
    else if (row.kind === 'ramp') { if (off < RAMP && this.y < 0.6) { this.vy = RAMP_V; this.y = Math.max(this.y, 0.01); this.sliding = 0; this.events.push({ type: 'launch' }); this.progress('ramp'); } }
    else {
      const over = row.kind === 'reef' ? this.y > 0.55 : row.kind === 'low' ? this.sliding > 0 || this.y > 2.6 : this.y > 2.4, gap = clearance(row, this.x);
      if (gap < 0 && !over) { if (this.stun === 0) this.hit(row); }
      else {
        this.progress('clean'); if (row.kind === 'reef') this.progress('jump'); if (row.kind === 'low' && this.sliding > 0) this.progress('slide');
        if (gap >= 0 && (gap < GRAZE || this.exposed < 0.36)) { this.events.push({ type: 'near', gain: this.earn(NEAR) }); this.progress('near'); }
      }
    }
    if (!row.broken) this.events.push({ type: 'pass', kind: row.kind });
    if (row.trial === TRIAL - 1) { const clean = this.trialClean; this.trialClean = false; this.events.push({ type: 'trial', state: clean ? 'clean' : 'lost', name: trial.name, hint: trial.hint, gain: clean ? this.earn(CLEAN) : 0 }); if (clean) this.progress('trial'); }
  }
  private collect(c: Coin): void {
    if (this.power.ima === 0 && (abs(this.x - c.x) > 1.4 || Math.abs((this.sliding > 0 ? 0.5 : this.y + 0.9) - c.y) > 1.2)) return;
    c.taken = true; c.gone = 0; this.streak = this.lastCoin < 0.9 ? this.streak + 1 : 0; this.lastCoin = 0;
    if (c.power) { this.power[c.power] = c.power === 'escudo' ? 1 : POWER_TIME[c.power]; this.events.push({ type: 'power', power: c.power }); } else { this.events.push({ type: 'coin', gain: this.earn(COIN), streak: this.streak }); this.progress('coin'); }
  }
  costOf(id: UpgradeId): number { return cost(id, this.levels[id]); }
  maxed(id: UpgradeId): boolean { return id === 'stride' && topSpeed(this.levels) >= SLICE_SPEED_CAP; }
  buy(id: UpgradeId): boolean {
    const c = this.costOf(id);
    if (this.drops < c || this.maxed(id)) return false;
    this.drops -= c; this.levels[id]++;
    return true;
  }
  prestige(): boolean {
    if (!this.canPrestige) return false;
    const gained = echoesFor(this.run);
    this.echoes += gained; this.drops = 0; this.levels = zeroLevels(); this.run = 0; this.speed = 1.4; this.combo = 0; this.boost = 0;
    this.reached = new Set(['walk']);
    this.events.push({ type: 'prestige', echoes: gained });
    return true;
  }

  step(dt: number): void {
    this.boost = Math.max(0, this.boost - dt); this.stun = Math.max(0, this.stun - dt); this.power.ima = Math.max(0, this.power.ima - dt); this.power.dobro = Math.max(0, this.power.dobro - dt); this.exposed += dt; this.lastCoin += dt; if (this.y === 0) this.sliding = Math.max(0, this.sliding - dt);
    const target = Math.min(SLICE_SPEED_CAP, this.top * (this.boost > 0 ? 1.18 : 1));
    this.speed += (target - this.speed) * (1 - Math.exp(-dt / accelTime(this.levels)));

    this.surf(dt); const next = this.track.rows.find((r) => !r.done); if (next && next.kind !== 'reef' && next.kind !== 'low' && clearance(next, this.x) < 0) this.exposed = 0; // still in harm's way
    if (this.y > 0 || this.vy > 0) {
      this.vy -= GRAVITY * dt; this.y += this.vy * dt;
      if (this.y <= 0) { this.y = 0; this.vy = 0; this.events.push({ type: 'land' }); }
    }

    const metres = this.speed * dt, from = this.position;
    this.total += metres; this.run += metres; this.drops += this.income * dt;
    this.position += this.visual * dt;
    this.sun = (this.sun + sunRate(this.speed) * dt) % (Math.PI * 2);
    this.track.update(this.position, this.visual, this.factor, Math.max(140, this.visual * 5));
    for (const row of this.track.rows) {
      if (row.at > this.position) break;
      if (row.done || row.at <= from - 1) continue;
      row.done = true;
      this.cross(row);
    }
    // a trial announces itself in time to be read
    const first = this.track.rows.find((r) => !r.done); if (first?.trial === 0 && !this.announced.has(first) && first.at - this.position < this.visual * 2.6) { this.announced.add(first); const t = TRIALS[this.phase]; this.events.push({ type: 'trial', state: 'start', name: t.name, hint: t.hint, gain: 0 }); }
    for (const c of this.track.coins) { if (c.taken) c.gone = (c.gone ?? 0) + dt; else if (c.at <= this.position && c.at > from - 0.5) this.collect(c); }
    for (const m of phaseOf(this.phase).milestones) if (!m.locked && !this.reached.has(m.id) && this.speed >= m.speed) { this.reached.add(m.id); this.events.push({ type: 'milestone', milestone: m }); }
    // phases open by speed, whichever river it was reached on
    for (const p of PHASES) if (p.unlock && !this.unlocked.has(p.id) && this.speed >= MILESTONES.find((m) => m.id === p.unlock)!.speed) this.unlock(p.unlock);
  }

  drain(): GameEvent[] { const e = this.events; this.events = []; return e; }

  save(): SaveData { return { v: 1, drops: this.drops, levels: { ...this.levels }, echoes: this.echoes, total: this.total, run: this.run, reached: [...this.reached], sun: this.sun, phase: this.phase, unlocked: [...this.unlocked], mission: [this.missionIndex, this.missionCount] }; }
  load(d: unknown): boolean {
    const s = d as Partial<SaveData> | null, num = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
    if (!s || s.v !== 1 || !s.levels || !num(s.drops) || !num(s.total) || !num(s.run) || !num(s.echoes) || !Array.isArray(s.reached)) return false;
    this.drops = s.drops; this.total = s.total; this.run = s.run; this.echoes = s.echoes; this.reached = new Set(s.reached);
    for (const k of Object.keys(this.levels) as UpgradeId[]) this.levels[k] = num(s.levels[k]) ? Math.floor(s.levels[k]) : 0;
    if (num(s.sun)) this.sun = s.sun;
    // saves from before the phases existed: open what their milestones already earned
    this.unlocked = new Set<PhaseId>(['laguna', ...(Array.isArray(s.unlocked) ? s.unlocked.filter(isPhase) : []), ...PHASES.filter((p) => p.unlock && this.reached.has(p.unlock)).map((p) => p.id)]);
    if (isPhase(s.phase) && this.unlocked.has(s.phase)) { this.phase = s.phase; this.track = this.trackFor(s.phase); }
    if (Array.isArray(s.mission) && s.mission.every(num)) { this.missionIndex = Math.floor(s.mission[0]); this.missionCount = Math.min(Math.floor(s.mission[1]), this.mission.goal - 1); }
    return true;
  }
  /** Debug and capture helper: jump straight to a speed. */
  warp(mps: number): void {
    this.levels.stride = Math.max(0, Math.ceil(Math.log(mps / 1.4) / Math.log(1.12))); this.speed = mps;
    for (const m of phaseOf(this.phase).milestones) if (m.speed <= mps && !m.locked) this.reached.add(m.id);
  }
  get mach(): number { return this.speed / MACH1; }
}
