export type QualityId = 'low' | 'medium' | 'high' | 'ultra';
export interface Quality {
  scale: number; cascades: number; shadowSize: number; shadowFar: number; ao: number; contact: number; /** Mirror pass resolution. */ mirror: number; taa: boolean; motionSamples: number;
  /** Mist march steps. */ mist: number; particles: number; bloom: boolean; lodBias: number;
}
export const QUALITY: Record<QualityId, Quality> = {
  low: { scale: 0.75, cascades: 2, shadowSize: 1024, shadowFar: 70, ao: 0, contact: 0, mirror: 0.25, taa: false, motionSamples: 0, mist: 0, particles: 3000, bloom: true, lodBias: 0.5 },
  medium: { scale: 0.85, cascades: 3, shadowSize: 1024, shadowFar: 110, ao: 0.5, contact: 0.5, mirror: 0.4, taa: true, motionSamples: 6, mist: 6, particles: 8000, bloom: true, lodBias: 0.75 },
  high: { scale: 1, cascades: 3, shadowSize: 2048, shadowFar: 150, ao: 0.5, contact: 0.5, mirror: 0.5, taa: true, motionSamples: 10, mist: 9, particles: 16000, bloom: true, lodBias: 1 },
  ultra: { scale: 1, cascades: 4, shadowSize: 2048, shadowFar: 220, ao: 1, contact: 1, mirror: 0.75, taa: true, motionSamples: 14, mist: 14, particles: 28000, bloom: true, lodBias: 1.5 },
};
export const isQuality = (s: string | null): s is QualityId => s !== null && s in QUALITY;

/** Render scale controller with hysteresis: reacts fast to drops, slowly to headroom. */
export class DynamicResolution {
  scale = 1; private avg = 16; private hold = 0;
  constructor(private budget = 1000 / 60, private min = 0.6) {}
  /** Returns true when the scale changed. */
  update(ms: number): boolean {
    this.avg += (Math.min(ms, 100) - this.avg) * 0.06;
    if (this.hold-- > 0) return false;
    const old = this.scale;
    if (this.avg > this.budget * 1.15) this.scale = Math.max(this.min, this.scale - 0.1);
    else if (this.avg < this.budget * 1.03 && this.scale < 1) this.scale = Math.min(1, this.scale + 0.05);
    if (old === this.scale) return false;
    // going back up costs a longer wait, otherwise it oscillates under vsync
    this.hold = this.scale < old ? 45 : 240;
    return true;
  }
}
