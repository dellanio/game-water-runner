import type { Game } from '../sim/game.ts';

/** Fully synthesised audio: wind, water, footsteps, chimes and the sonic boom. */
export class Sound {
  private ctx: AudioContext | null = null; private master!: GainNode; private wind!: { g: GainNode; f: BiquadFilterNode }; private water!: { g: GainNode; f: BiquadFilterNode }; private hum!: { g: GainNode; o: OscillatorNode }; private noise!: AudioBuffer; muted = false;
  /** Browsers only allow audio after a gesture. */
  unlock(): void {
    if (this.ctx) { void this.ctx.resume(); return; } const c = (this.ctx = new AudioContext()); this.master = c.createGain(); this.master.gain.value = this.muted ? 0 : 0.5; const comp = c.createDynamicsCompressor(); this.master.connect(comp).connect(c.destination);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const loop = (type: BiquadFilterType, q: number) => { const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; s.loop = true; f.type = type; f.Q.value = q; g.gain.value = 0; s.connect(f).connect(g).connect(this.master); s.start(); return { g, f }; };
    this.wind = loop('bandpass', 0.7); this.water = loop('highpass', 0.3); const o = c.createOscillator(), g = c.createGain(); o.type = 'sawtooth'; g.gain.value = 0; const lp = c.createBiquadFilter(); lp.frequency.value = 220; o.connect(lp).connect(g).connect(this.master); o.start(); this.hum = { g, o };
  }
  setMuted(m: boolean): void { this.muted = m; if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.5, this.ctx.currentTime, 0.05); }
  update(game: Game): void {
    if (!this.ctx) return; const t = this.ctx.currentTime, k = game.factor, set = (p: AudioParam, v: number) => p.setTargetAtTime(v, t, 0.12), super_ = game.mach >= 1 ? 0.35 : 1;
    set(this.wind.g.gain, k ** 2 * 0.34 * super_); set(this.wind.f.frequency, 220 + k ** 2 * 1700); const cut = game.y > 0 ? 0 : Math.abs(game.carve) * (0.35 + k); set(this.water.g.gain, (game.y > 0 ? 0.01 : 0.02 + k * 0.1 + cut * 0.13) * super_); set(this.water.f.frequency, 2600 - k * 1100 - cut * 900); /* the edge hisses in a turn */ set(this.hum.g.gain, Math.max(0, k - 0.6) * 0.16); set(this.hum.o.frequency, 34 + k * 46);
  }
  private burst(freq: number, q: number, gain: number, len: number, type: BiquadFilterType = 'bandpass', end = freq): void { const c = this.ctx; if (!c) return; const t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, end), t + len); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len); s.connect(f).connect(g).connect(this.master); s.start(t, Math.random()); s.stop(t + len); }
  private tone(freq: number, gain: number, len: number, delay = 0, end = freq, type: OscillatorType = 'sine'): void { const c = this.ctx; if (!c) return; const t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(end, t + len); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + len); o.connect(g).connect(this.master); o.start(t); o.stop(t + len); }
  step(k: number): void { this.burst(900 + Math.random() * 500, 1.2, 0.2 * (1 - k * 0.6), 0.09, 'bandpass', 300); }
  jump(): void { this.burst(500, 0.8, 0.22, 0.28, 'bandpass', 2400); }
  land(): void { this.burst(1400, 0.6, 0.36, 0.32, 'lowpass', 200); }
  hit(): void { this.burst(300, 0.5, 0.9, 0.4, 'lowpass', 60); this.tone(110, 0.4, 0.3, 0, 45); }
  portal(combo: number): void { const base = 523 * 2 ** ([0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24][Math.min(combo, 10)] / 12); this.tone(base, 0.17, 0.5); this.tone(base * 1.5, 0.12, 0.6, 0.06); this.tone(base * 2, 0.09, 0.8, 0.12); }
  /** Drops picked in a row climb a pentatonic scale. */
  coin(n: number): void { const f = 1047 * 2 ** ([0, 2, 4, 7, 9][n % 5] / 12 + Math.min(2, Math.floor(n / 5)) * 0.5); this.tone(f, 0.07, 0.16); this.tone(f * 2, 0.035, 0.2, 0.03); }
  power(): void { [523, 784, 1047, 1568].forEach((f, i) => this.tone(f, 0.1, 0.4, i * 0.055, f * 1.01, 'triangle')); }
  block(): void { this.burst(1800, 2, 0.5, 0.35, 'bandpass', 500); this.tone(880, 0.2, 0.5, 0, 220, 'triangle'); }
  near(): void { this.burst(700, 1.5, 0.3, 0.22, 'bandpass', 3200); this.tone(1319, 0.07, 0.18, 0.05); }
  slide(): void { this.burst(2600, 0.5, 0.32, 0.6, 'bandpass', 900); }
  launch(): void { this.burst(400, 0.7, 0.45, 0.55, 'bandpass', 3400); this.tone(196, 0.16, 0.5, 0, 784, 'triangle'); }
  boulder(): void { this.burst(900, 0.4, 0.8, 0.7, 'lowpass', 90); this.tone(82, 0.4, 0.5, 0, 32); }
  buy(): void { this.tone(660, 0.1, 0.1); this.tone(990, 0.08, 0.14, 0.05); }
  milestone(): void { [392, 523, 659, 784].forEach((f, i) => this.tone(f, 0.14, 0.9, i * 0.09, f, 'triangle')); }
  /** Double crack plus sub-bass tail: the N-wave of a real boom. */
  boom(): void { this.burst(3200, 0.3, 1.5, 0.12, 'lowpass', 300); setTimeout(() => this.burst(2200, 0.3, 1.2, 0.5, 'lowpass', 50), 110); this.tone(74, 0.9, 1.9, 0, 24); this.burst(160, 0.4, 0.9, 2.6, 'lowpass', 30); }
}
