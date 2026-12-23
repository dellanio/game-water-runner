import { UPGRADES, type UpgradeId } from '../sim/economy.ts';
import { formatDistance, formatKmh, formatNumber } from '../sim/format.ts';
import { PHASES, type PhaseId } from '../sim/phases.ts';
import type { Game } from '../sim/game.ts';
import { echoesFor } from '../sim/economy.ts';

const el = <T extends HTMLElement>(id: string): T => { const e = document.getElementById(id); if (!e) throw new Error(`#${id}`); return e as T; };
const text = (e: HTMLElement, s: string): void => { if (e.textContent !== s) e.textContent = s; };

export class Hud {
  private speed = el('speed'); private distance = el('distance'); private drops = el('drops'); private rate = el('rate'); private nextName = el('next-name'); private nextSpeed = el('next-speed'); private nextBar = el('next-bar'); private toast = el('toast'); private combo = el('combo'); private prestige = el<HTMLButtonElement>('prestige'); private debug = el('debug'); private echoes = el('echoes'); private buttons = new Map<UpgradeId, HTMLButtonElement>(); private toastTimer = 0; private phases = new Map<PhaseId, HTMLButtonElement>();
  constructor(private game: Game, handlers: { buy(id: UpgradeId): void; prestige(): void; travel(id: PhaseId): void }) {
    const nav = el('phases'); for (const p of PHASES) { const b = document.createElement('button'); b.type = 'button'; b.innerHTML = '<b></b><span></span>'; b.querySelector('b')!.textContent = p.name; b.addEventListener('click', () => { if (game.unlocked.has(p.id)) handlers.travel(p.id); else this.say(p.name, `Chegue a ${p.unlockHint} para abrir`); b.blur(); }); nav.append(b); this.phases.set(p.id, b); }
    const box = el('upgrades'); UPGRADES.forEach((u, i) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'up'; b.innerHTML = `<kbd>${i + 1}</kbd><span class="up-name">${u.name}<i></i></span><span class="up-desc">${u.desc}</span><span class="up-cost"></span>`; b.addEventListener('click', () => { handlers.buy(u.id); b.blur(); }); box.append(b); this.buttons.set(u.id, b); });
    this.prestige.addEventListener('click', () => { handlers.prestige(); this.prestige.blur(); });
  }
  update(dt: number): void {
    const g = this.game, k = g.factor; text(this.speed, formatKmh(g.speed)); document.documentElement.style.setProperty('--k', k.toFixed(3)); text(this.distance, formatDistance(g.total)); text(this.drops, formatNumber(g.drops)); text(this.rate, `+${formatNumber(g.income)}/s`); text(this.echoes, g.echoes ? `${g.echoes} eco${g.echoes > 1 ? 's' : ''} · +${g.echoes * 25}%` : '');
    const n = g.next; if (n) { text(this.nextName, n.name); text(this.nextSpeed, n.locked ? 'próximo capítulo' : `${formatKmh(n.speed)} km/h`); this.nextBar.style.transform = `scaleX(${Math.min(1, g.speed / n.speed).toFixed(3)})`; }
    for (const p of PHASES) { const b = this.phases.get(p.id)!, open = g.unlocked.has(p.id), on = g.phase === p.id; b.classList.toggle('on', on); b.classList.toggle('locked', !open); b.setAttribute('aria-pressed', String(on)); text(b.querySelector('span')!, open ? p.place : `abre a ${p.unlockHint}`); }
    this.combo.classList.toggle('on', g.combo > 0); if (g.combo) text(this.combo, `combo ×${(1 + Math.min(g.combo, 10) * 0.1).toFixed(1).replace('.', ',')}`);
    for (const [id, b] of this.buttons) { const max = g.maxed(id), c = g.costOf(id), ok = !max && g.drops >= c; b.classList.toggle('ok', ok); b.setAttribute('aria-disabled', String(!ok)); text(b.querySelector('.up-cost')!, max ? 'máx.' : formatNumber(c)); text(b.querySelector('i')!, `nv ${g.levels[id]}`); }
    this.prestige.hidden = !g.canPrestige; if (g.canPrestige) text(el('prestige-gain'), `+${echoesFor(g.run)}`); if (this.toastTimer > 0 && (this.toastTimer -= dt) <= 0) this.toast.classList.remove('on');
  }
  say(title: string, sub: string, big = false): void { this.toast.innerHTML = ''; const a = document.createElement('strong'), b = document.createElement('span'); a.textContent = title; b.textContent = sub; this.toast.append(a, b); this.toast.classList.toggle('big', big); this.toast.classList.remove('on'); void this.toast.offsetWidth; this.toast.classList.add('on'); this.toastTimer = big ? 3.6 : 2.4; }
  setDebug(s: string): void { this.debug.hidden = !s; text(this.debug, s); }
}
