import { accelTime, comboMultiplier, cost, dropRate, echoesFor, portalSeconds, topSpeed, zeroLevels, type Levels, type UpgradeId } from './economy.ts';
import { MACH1, MILESTONES, SLICE_SPEED_CAP, speedFactor, sunRate, visualSpeed, type Milestone } from './milestones.ts';
import { PHASES, isPhase, phaseOf, type PhaseId } from './phases.ts';
import { LANE, Track } from './track.ts';

export type GameEvent =
  | { type: 'milestone'; milestone: Milestone } | { type: 'portal'; gain: number } | { type: 'hit' } | { type: 'jump' } | { type: 'land' } | { type: 'prestige'; echoes: number } | { type: 'unlock'; phase: PhaseId } | { type: 'phase'; phase: PhaseId };
export interface SaveData { v: 1; drops: number; levels: Levels; echoes: number; total: number; run: number; reached: string[]; sun: number; phase?: PhaseId; unlocked?: PhaseId[] }

const JUMP_V = 7.4, GRAVITY = 17;

export class Game {
  drops = 0; levels = zeroLevels(); echoes = 0;
  /** Real metres, double precision. Never sent to the GPU. */
  total = 0; run = 0;
  /** Visual metres; the world scrolls by this. */
  position = 0;
  speed = 1.4; boost = 0; combo = 0; stun = 0; sun = 0.9;
  lane = 0; x = 0; vx = 0; y = 0; vy = 0;
  reached = new Set<string>(['walk']);
  phase: PhaseId = 'laguna'; unlocked = new Set<PhaseId>(['laguna']);
  track = new Track();
  events: GameEvent[] = [];

  get top(): number { return Math.min(SLICE_SPEED_CAP, topSpeed(this.levels)); }
  get factor(): number { return speedFactor(this.speed); }
  get visual(): number { return visualSpeed(this.speed); }
  get income(): number { return this.speed * dropRate(this.levels, this.echoes) * comboMultiplier(this.combo); }
  get next(): Milestone | undefined { return phaseOf(this.phase).milestones.find((m) => !this.reached.has(m.id)); }
  get canPrestige(): boolean { return this.reached.has('mach1'); }

  /** Travel to another river: upgrades, drops and echoes come along; the run starts again from a walk so its animal can be raced. */
  setPhase(id: PhaseId): boolean {
    if (id === this.phase || !this.unlocked.has(id)) return false;
    this.phase = id; this.position = 0; this.speed = 1.4; this.boost = 0; this.combo = 0; this.stun = 0; this.lane = 0; this.x = 0; this.vx = 0; this.y = 0; this.vy = 0; this.track = new Track(7 + PHASES.findIndex((p) => p.id === id));
    for (const m of phaseOf(id).milestones) if (m.rival === 'onca' || m.rival === 'carcara') this.reached.delete(m.id);
    this.events.push({ type: 'phase', phase: id }); return true;
  }
  private unlock(milestone: string): void { for (const p of PHASES) if (p.unlock === milestone && !this.unlocked.has(p.id)) { this.unlocked.add(p.id); this.events.push({ type: 'unlock', phase: p.id }); } }

  steer(dir: -1 | 1): void { this.lane = Math.max(-1, Math.min(1, this.lane + dir)); }
  jump(): void { if (this.y === 0) { this.vy = JUMP_V; this.events.push({ type: 'jump' }); } }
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
    this.boost = Math.max(0, this.boost - dt); this.stun = Math.max(0, this.stun - dt);
    const target = Math.min(SLICE_SPEED_CAP, this.top * (this.boost > 0 ? 1.18 : 1));
    this.speed += (target - this.speed) * (1 - Math.exp(-dt / accelTime(this.levels)));

    // critically damped lane change
    const k = 15, dx = this.x - this.lane * LANE, a = -k * k * dx - 2 * k * this.vx;
    this.vx += a * dt; this.x += this.vx * dt;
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
      const lane = Math.round(this.x / LANE), clear = Math.abs(this.x - lane * LANE) < LANE * 0.5;
      if (row.kind === 'portal') {
        if (lane === row.lane - 1 && clear) {
          const gain = this.income * portalSeconds(this.levels);
          this.drops += gain; this.combo++; this.boost = 3; this.events.push({ type: 'portal', gain });
        }
      } else if (row.blocked[lane + 1] && !(row.kind === 'reef' && this.y > 0.55) && this.stun === 0) {
        row.broken = true; this.speed *= 0.55; this.combo = 0; this.boost = 0; this.stun = 1.4; this.events.push({ type: 'hit' });
      }
    }
    for (const m of phaseOf(this.phase).milestones) if (!m.locked && !this.reached.has(m.id) && this.speed >= m.speed) { this.reached.add(m.id); this.events.push({ type: 'milestone', milestone: m }); }
    // phases open by speed, whichever river it was reached on
    for (const p of PHASES) if (p.unlock && !this.unlocked.has(p.id) && this.speed >= MILESTONES.find((m) => m.id === p.unlock)!.speed) this.unlock(p.unlock);
  }

  drain(): GameEvent[] { const e = this.events; this.events = []; return e; }

  save(): SaveData { return { v: 1, drops: this.drops, levels: { ...this.levels }, echoes: this.echoes, total: this.total, run: this.run, reached: [...this.reached], sun: this.sun, phase: this.phase, unlocked: [...this.unlocked] }; }
  load(d: unknown): boolean {
    const s = d as Partial<SaveData> | null, num = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
    if (!s || s.v !== 1 || !s.levels || !num(s.drops) || !num(s.total) || !num(s.run) || !num(s.echoes) || !Array.isArray(s.reached)) return false;
    this.drops = s.drops; this.total = s.total; this.run = s.run; this.echoes = s.echoes; this.reached = new Set(s.reached);
    for (const k of Object.keys(this.levels) as UpgradeId[]) this.levels[k] = num(s.levels[k]) ? Math.floor(s.levels[k]) : 0;
    if (num(s.sun)) this.sun = s.sun;
    // saves from before the phases existed: open what their milestones already earned
    this.unlocked = new Set<PhaseId>(['laguna', ...(Array.isArray(s.unlocked) ? s.unlocked.filter(isPhase) : []), ...PHASES.filter((p) => p.unlock && this.reached.has(p.unlock)).map((p) => p.id)]);
    if (isPhase(s.phase) && this.unlocked.has(s.phase)) { this.phase = s.phase; this.track = new Track(7 + PHASES.findIndex((p) => p.id === s.phase)); }
    return true;
  }
  /** Debug and capture helper: jump straight to a speed. */
  warp(mps: number): void {
    this.levels.stride = Math.max(0, Math.ceil(Math.log(mps / 1.4) / Math.log(1.12))); this.speed = mps;
    for (const m of phaseOf(this.phase).milestones) if (m.speed <= mps && !m.locked) this.reached.add(m.id);
  }
  get mach(): number { return this.speed / MACH1; }
}
