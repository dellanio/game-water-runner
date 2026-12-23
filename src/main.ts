import { Color, NoToneMapping, PCFShadowMap, Scene, WebGPURenderer } from 'three/webgpu';
import { Sound } from './audio/audio.ts';
import { loadAssets, loadKit } from './render/assets.ts';
import { Atmosphere, sunTransmittance } from './render/atmosphere.ts';
import { ChaseCamera } from './render/camera.ts';
import { F, LOOKS, SCROLL_PERIOD, applyBiome, type N } from './render/frame.ts';
import { Pipeline } from './render/pipeline.ts';
import { DynamicResolution, QUALITY, isQuality, type QualityId } from './render/quality.ts';
import { Reflection } from './render/reflection.ts';
import { Sun } from './render/shadows.ts';
import { Impacts, createSpray } from './render/spray.ts';
import { PassTimer } from './render/timing.ts';
import { createWater } from './render/water.ts';
import { UPGRADES } from './sim/economy.ts';
import { Game } from './sim/game.ts';
import type { RowKind } from './sim/track.ts';
import { formatNumber } from './sim/format.ts';
import { PHASES, isPhase, phaseOf, type PhaseId } from './sim/phases.ts';
import { Hud } from './ui/hud.ts';
import { Rivals, Runner, flyingRival, furRival } from './world/characters.ts';
import { World } from './world/props.ts';

const params = new URLSearchParams(location.search), SAVE = 'waterrunner.v1', $ = (id: string) => document.getElementById(id)!, manual = params.has('manual');
const store = { get: (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string): void => { try { localStorage.setItem(k, v); } catch { /* private mode: play without saving */ } } };

async function start(): Promise<void> {
  const canvas = $('view') as HTMLCanvasElement, renderer = new WebGPURenderer({ canvas, antialias: false, forceWebGL: params.has('webgl'), powerPreference: 'high-performance' } as N);
  renderer.toneMapping = NoToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFShadowMap; await renderer.init();
  const timer = new PassTimer(renderer); (renderer as N).inspector = timer;
  const assets = await loadAssets(renderer, (f) => { $('load-bar').style.transform = `scaleX(${f})`; }); $('load-text').textContent = 'Compilando a luz';

  const game = new Game(), scene = new Scene(), chase = new ChaseCamera(), sound = new Sound(), camera = chase.camera; scene.name = 'Cena HDR';
  if (!manual) { try { game.load(JSON.parse(store.get(SAVE) ?? 'null')); } catch { /* corrupted save: start fresh */ } }
  const sun = new Sun(scene, camera), air = new Atmosphere(renderer, assets.textures.masks, manual ? 1536 : 2048), pipeline = new Pipeline(renderer, scene, camera, sun.light, assets.textures.masks), world = new World(assets.world, assets.textures), runner = new Runner(assets), rivals = new Rivals(assets), dyn = new DynamicResolution(), impacts = new Impacts(assets.textures);
  scene.backgroundNode = air.background(); scene.fogNode = air.fogNode(); scene.environmentIntensity = 0.85; scene.add(world.group, runner.group, runner.scarf, rivals.group, impacts.mesh);

  const qp = params.get('q'), sq = store.get('waterrunner.q'); let quality: QualityId = isQuality(qp) ? qp : isQuality(sq) ? sq : matchMedia('(pointer: coarse)').matches ? 'low' : 'high', water: ReturnType<typeof createWater> | null = null, spray: ReturnType<typeof createSpray> | null = null, mirror: Reflection | null = null;
  const draw = (dt: number): void => { camera.updateMatrixWorld(); sun.freeze(true); mirror?.render(renderer, scene, camera); sun.freeze(false); pipeline.render(dt); };
  const resize = () => { const q = QUALITY[quality], w = innerWidth, h = innerHeight; renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5) * q.scale * dyn.scale); renderer.setSize(w, h, false); chase.resize(w, h); };
  const applyQuality = (id: QualityId) => {
    quality = id; const q = QUALITY[id]; sun.configure(q); pipeline.prepare(q); if (water) { scene.remove(water.main, water.pre); water.dispose(); } if (spray) scene.remove(spray);
    mirror?.dispose(); mirror = new Reflection(q.mirror); water = createWater(assets.textures, air, mirror, pipeline.occlusion); spray = createSpray(assets.textures, q.particles); scene.add(water.main, water.pre, spray); pipeline.build(q); world.lodBias = q.lodBias; resize();
  };

  const color = new Color(); let time = 0, runnerX = 0, shock = 9, vapor = 0;
  const syncSun = (force = false) => {
    // the sun stays low and ahead, drifting from one bank to the other
    const a = game.sun, [mean, swing, wide] = LOOKS[game.phase].sun, el = (mean + swing * Math.sin(a)) * (Math.PI / 180), az = -Math.PI / 2 + wide * (Math.PI / 180) * Math.cos(a); F.sunDir.value.set(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
    sunTransmittance(el, color); F.sunColor.value.copy(color).multiplyScalar(5.6); sun.light.color.copy(color); sun.light.intensity = 5.6; F.skyColor.value.setRGB(0.4, 0.47, 0.58).multiplyScalar(0.3 + 1.1 * Math.sin(el)); sun.update(F.sunDir.value); air.update(scene, force);
  };
  const buy = (i: number) => { const u = UPGRADES[i]; if (u && game.buy(u.id)) sound.buy(); };
  const hud = new Hud(game, { buy: (id) => { if (game.buy(id)) sound.buy(); }, prestige: () => game.prestige(), travel: (id) => { void travel(id); } });
  // --- phases: fetch the river once, swap everything behind a curtain
  const curtain = $('curtain'), ready = new Set<PhaseId>(); let paused = false;
  const prepare = async (id: PhaseId): Promise<void> => { if (ready.has(id)) return; const kit = await loadKit(renderer, id); world.install(id, kit); if (kit.rival) rivals.install(id === 'amazonia' ? 'onca' : 'carcara', kit.rival, id === 'amazonia' ? furRival() : flyingRival(assets.textures)); ready.add(id); };
  const enter = (): void => { applyBiome(game.phase); world.setPhase(game.phase); rivals.reset(); syncSun(true); };
  const travel = async (id: PhaseId): Promise<void> => {
    if (paused || id === game.phase || !game.unlocked.has(id)) return; paused = true; $('curtain-name').textContent = phaseOf(id).name; curtain.classList.add('on');
    try { await Promise.all([prepare(id), new Promise((r) => setTimeout(r, 450))]); game.setPhase(id); enter(); step(1 / 60); draw(1 / 60); await new Promise(requestAnimationFrame); save(); hud.say(phaseOf(id).name, phaseOf(id).place); } catch (e) { console.error(e); hud.say('Sem conexão', 'Não deu para carregar esse rio. Tente de novo.'); }
    curtain.classList.remove('on'); paused = false;
  };
  runner.onStep = () => { sound.step(game.factor); };
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // --- hints: each obstacle explains itself until it has been beaten once
  const coarse = matchMedia('(pointer: coarse)').matches, key = (k: string, t: string): string => (coarse ? t : k), learned = new Set<string>((manual ? '' : store.get('waterrunner.dicas') ?? '').split(',').filter(Boolean));
  const HINTS: Record<RowKind | 'buy', string> = { buy: `${key('Tecla 1', 'Toque em Passada')}: gaste gotas para correr mais rápido`, rocks: `${key('← →', 'Deslize para o lado')}: troque de faixa`, reef: `${key('Espaço', 'Deslize para cima')}: pule`, low: `${key('↓', 'Deslize para baixo')}: passe por baixo`, mover: 'Atravessando: vá para onde ele já passou', ramp: 'Entre na rampa para voar', portal: 'Passe dentro do portal: gotas e impulso', fall: 'Pedra caindo: saia da faixa marcada' };
  const learn = (k: string): void => { if (!learned.has(k)) { learned.add(k); if (!manual) store.set('waterrunner.dicas', [...learned].join(',')); } };
  const POWERS = { ima: ['Ímã', 'Puxa as gotas de todas as faixas'], escudo: ['Escudo', 'Aguenta uma batida'], dobro: ['Gotas em dobro', 'Tudo vale duas vezes'] } as const;
  world.onImpact = (x, at) => { impacts.add(x, at, 3.4); sound.boulder(); chase.punch(0.14); };

  const step = (dt: number) => {
    time += dt; const before = game.position; game.step(dt);
    for (const e of game.drain()) {
      if (e.type === 'jump') sound.jump(); if (e.type === 'land') { sound.land(); chase.punch(0.16); impacts.add(game.x, game.position + game.visual * 0.13, 1.3 + game.factor * 1.5); } if (e.type === 'hit') { sound.hit(); chase.punch(0.62); impacts.add(game.x, game.position + 0.6, 3); } if (e.type === 'portal') { sound.portal(game.combo); chase.punch(0.1); }
      if (e.type === 'portal') learn('portal'); if (e.type === 'launch') { learn('ramp'); sound.launch(); chase.punch(0.22); impacts.add(game.x, game.position, 2.2); } if (e.type === 'pass' && e.kind !== 'portal' && e.kind !== 'ramp') learn(e.kind);
      if (e.type === 'slide') sound.slide(); if (e.type === 'coin') sound.coin(e.streak); if (e.type === 'power') { sound.power(); const [name, what] = POWERS[e.power]; hud.say(name, what); } if (e.type === 'block') { sound.block(); chase.punch(0.3); impacts.add(game.x, game.position + 0.6, 2.4); hud.pop('Escudo gasto'); }
      if (e.type === 'near') { sound.near(); hud.pop(`Por um triz +${formatNumber(e.gain)}`); } if (e.type === 'mission') { sound.milestone(); hud.say('Missão cumprida', `${e.text}: +${formatNumber(e.gain)} gotas`); }
      if (e.type === 'trial') { if (e.state === 'start') hud.say(e.name, e.hint); else if (e.state === 'clean') { sound.milestone(); hud.say('Passou limpo', `${e.name}: +${formatNumber(e.gain)} gotas`); } }
      if (e.type === 'unlock') { void prepare(e.phase).catch(() => undefined); setTimeout(() => hud.say(phaseOf(e.phase).name, 'Novo rio aberto: escolha no topo da tela'), 2600); }
      if (e.type === 'prestige') { rivals.reset(); hud.say(`+${e.echoes} eco${e.echoes > 1 ? 's' : ''}`, 'A onda recomeça mais forte'); }
      if (e.type === 'milestone') { const m = e.milestone; if (m.rival) rivals.defeat(m.rival); if (m.id === 'mach1') { shock = 0; vapor = 1.7; sound.boom(); chase.punch(1); if (!reduced) pipeline.flash.value = 0.75; hud.say('MACH 1', m.toast, true); } else { sound.milestone(); chase.punch(0.3); hud.say(m.name, m.toast); } }
    }
    shock += dt; vapor = Math.max(0, vapor - dt * 0.42); const m = game.mach, trans = m > 0.86 && m < 1 ? ((m - 0.86) / 0.14) * 0.75 : 0; F.shock.value = shock; F.vapor.value = Math.min(1, Math.max(vapor, trans)); pipeline.flash.value = Math.max(0, pipeline.flash.value - dt * 3.2);
    F.time.value = time % 3600; F.dt.value = dt; F.speed.value = game.visual; F.factor.value = game.factor; F.scroll.value = game.position % SCROLL_PERIOD; F.scrollDelta.value = game.position - before;
    F.runnerPrev.value.set(runnerX, game.y, 0); F.runner.value.set(game.x, game.y, 0); runnerX = game.x;
    runner.update(game, dt); rivals.update(game, dt, time); world.update(game, time); impacts.update(game.position, dt); chase.update(game, dt, reduced, world.over); syncSun(); sound.update(game); hud.update(dt); if (game.levels.stride > 0) learn('buy');
    const ahead = game.track.rows.find((r) => !r.done), soon = ahead && (ahead.at - game.position) / Math.max(game.visual, 1) < 2.7 && !learned.has(ahead.kind); hud.hint(soon ? HINTS[ahead.kind] : !learned.has('buy') && game.drops >= game.costOf('stride') ? HINTS.buy : '');
  };

  // --- input
  const gesture = () => { sound.unlock(); $('help').classList.add('off'); };
  addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement).tagName === 'SELECT') return; const k = e.key.toLowerCase(); if (k !== 'p') gesture(); if (e.repeat) return;
    if (k === 'arrowleft' || k === 'a') game.steer(-1); else if (k === 'arrowright' || k === 'd') game.steer(1); else if (k === ' ' || k === 'arrowup' || k === 'w') { if ((e.target as HTMLElement).tagName !== 'BUTTON' || k !== ' ') { game.jump(); e.preventDefault(); } } else if (k === 'arrowdown' || k === 's') { game.slide(); e.preventDefault(); } else if (k >= '1' && k <= '4') buy(+k - 1); else if (k === 'p') { timer.active = !timer.active; timer.reset(); frames = 0; hud.setDebug(''); }
  });
  let touch: { x: number; y: number } | null = null; canvas.addEventListener('pointerdown', (e) => { gesture(); touch = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); /* a swipe may end over the panels */ });
  canvas.addEventListener('pointerup', (e) => { if (!touch) return; const dx = e.clientX - touch.x, dy = e.clientY - touch.y; touch = null; if (Math.abs(dy) > 30 && Math.abs(dy) > Math.abs(dx)) { if (dy < 0) game.jump(); else game.slide(); } else if (Math.abs(dx) > 24) game.steer(dx > 0 ? 1 : -1); else game.steer(e.clientX > innerWidth / 2 ? 1 : -1); });
  const sel = $('quality') as HTMLSelectElement; sel.value = quality; sel.addEventListener('change', () => { if (isQuality(sel.value)) { store.set('waterrunner.q', sel.value); dyn.scale = 1; applyQuality(sel.value); } sel.blur(); });
  const mute = $('mute') as HTMLButtonElement; mute.addEventListener('click', () => { sound.setMuted(!sound.muted); mute.textContent = sound.muted ? 'Som desligado' : 'Som ligado'; mute.setAttribute('aria-pressed', String(sound.muted)); mute.blur(); });
  addEventListener('resize', resize); const save = () => { if (!manual) store.set(SAVE, JSON.stringify(game.save())); }; setInterval(save, 5000); addEventListener('pagehide', save); document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });

  if (import.meta.env.MODE === 'demo') for (const p of PHASES) game.unlocked.add(p.id); // preview build: every river open from the start
  const fase = params.get('fase'); if (isPhase(fase)) { game.unlocked.add(fase); game.setPhase(fase); game.drain(); } $('load-text').textContent = game.phase === 'laguna' ? 'Esperando o sol nascer' : `Descendo o ${phaseOf(game.phase).name}`; await prepare(game.phase);
  let frames = 0; enter(); applyQuality(quality); syncSun(true); step(1 / 60); draw(1 / 60);
  const backend = (renderer.backend as N).isWebGPUBackend ? 'WebGPU' : 'WebGL2';
  if (manual) { // deterministic driver for captures and tests
    document.body.classList.add('shot'); Object.assign(window, { wr: { game, impacts, chase, F, rivals, timer, world, scene, pipeline, renderer, backend, syncSun, hud, setQuality: applyQuality, travel, rowLooks: (r: Parameters<World['looks']>[0]) => world.looks(r), mach: () => { shock = 0; vapor = 1.7; }, sim: (n: number, dt = 1 / 60) => { for (let i = 0; i < n; i++) step(dt); }, frame: async (n = 1, dt = 1 / 60) => { for (let i = 0; i < n; i++) { step(dt); draw(dt); await new Promise(requestAnimationFrame); } } } }); $('load').remove(); return;
  }
  let last = performance.now(), shown = 0;
  renderer.setAnimationLoop((now: number) => {
    const ms = now - last; last = now; const dt = Math.min(ms / 1000, 0.05); if (dt <= 0 || paused) return; step(dt); draw(dt); if (ms < 250 && dyn.update(ms)) resize();
    if (timer.active && ++frames % 60 === 0) { const r = timer.report(60), total = Object.values(r).reduce((a, b) => a + b, 0); hud.setDebug([`${backend}  ${(1000 / ms).toFixed(0)} fps  escala ${(renderer.getPixelRatio()).toFixed(2)}`, `GPU ${total.toFixed(2)} ms  instâncias ${world.stats.instances}`, ...Object.entries(r).map(([k, v]) => `${v.toFixed(2).padStart(6)}  ${k}`)].join('\n')); timer.reset(); }
    if (++shown === 3) { $('load').classList.add('off'); setTimeout(() => $('load').remove(), 800); }
  });
}
start().catch((e: unknown) => { console.error(e); $('load-text').textContent = 'Não foi possível iniciar o render. Use um navegador atualizado com WebGPU ou WebGL2.'; });
