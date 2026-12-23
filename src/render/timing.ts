import { GPUTimer, InspectorBase, type WebGPURenderer } from 'three/webgpu';
import type { N } from './frame.ts';

/** Collects GPU time per render pass. Nested passes (shadows inside the scene pass) are subtracted from their parent. */
export class PassTimer extends (InspectorBase as N) {
  passes = new Map<string, { sum: number; n: number }>(); active = false; private stack: N[] = [];
  constructor(private r: WebGPURenderer) { super(); }
  beginRender(_uid: unknown, scene: N, _camera: N, target: N): void {
    if (!this.active) return;
    const raw: string = scene?.isQuadMesh ? scene.name || scene.material?.name : scene?.name || 'Cena', name = label(raw || 'Passe', target), timer = new GPUTimer(this.r); timer.begin(); this.stack.push({ name, timer, children: [] });
  }
  finishRender(): void {
    const s = this.stack.pop(); if (!s) return;
    const done = s.timer.end().then((t: N) => t?.delta ?? 0) as Promise<number>; this.stack.at(-1)?.children.push(done);
    Promise.all([done, ...s.children]).then(([total, ...kids]) => { const e = this.passes.get(s.name) ?? { sum: 0, n: 0 }; e.sum += Math.max(0, total - kids.reduce((a, b) => a + b, 0)); e.n++; this.passes.set(s.name, e); }).catch(() => undefined);
  }
  /** Mean ms per frame for each pass. */
  report(frames: number): Record<string, number> { return Object.fromEntries([...this.passes].map(([k, v]): [string, number] => [k, +(v.sum / frames).toFixed(3)]).sort((a, b) => b[1] - a[1])); }
  reset(): void { this.passes.clear(); }
}
function label(n: string, target: N): string {
  if (/Shadow Map|^Shadow|Sol/i.test(n)) return 'Sombras (CSM)';
  if (/bloom/i.test(n)) return 'Bloom'; if (/PMREM|Cube|Background/i.test(n)) return 'PMREM';
  return n === 'RTT' && target?.texture?.name ? `RTT ${target.texture.name}` : n;
}
