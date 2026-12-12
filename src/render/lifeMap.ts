import { Vector3 } from 'three';
import type { LifeField } from '../sim/life';
import { LOCAL_REACH, localWildness } from '../sim/wildness';
import { WILD_MAP_HEIGHT as H, WILD_MAP_WIDTH as W, wildMap } from './world';

/** seconds between redraws; wildness changes far more slowly than this */
const INTERVAL = 1;

/**
 * Keeps the GPU's wildness map in step with the life field. Each texel takes
 * the life of its nearest sample, then a box blur over about LOCAL_REACH
 * averages it out, so a texel holds the wildness of its surroundings rather
 * than of a single spot.
 */
export class LifeMap {
  /** the life sample each texel reads */
  private readonly sample = new Uint32Array(W * H);
  /** half the blur's width in each row, in texels; rows near the poles cover less ground */
  private readonly reachX = new Uint32Array(H);
  private readonly reachY: number;
  private readonly raw = new Float32Array(W * H);
  private readonly across = new Float32Array(W * H);
  private version = -1;
  private wait = 0;

  constructor(private readonly field: LifeField) {
    const radius = field.radius;
    const dir = new Vector3();
    // a square of the same area as the circle of reach
    const half = LOCAL_REACH * Math.sqrt(Math.PI) * 0.5;
    this.reachY = Math.max(1, Math.round(half / ((Math.PI * radius) / H)));
    for (let y = 0; y < H; y++) {
      const lat = ((y + 0.5) / H - 0.5) * Math.PI;
      const texel = ((Math.PI * 2 * radius) / W) * Math.max(0.05, Math.cos(lat));
      this.reachX[y] = Math.min(W / 2, Math.max(1, Math.round(half / texel)));
      for (let x = 0; x < W; x++) {
        const lon = ((x + 0.5) / W - 0.5) * Math.PI * 2;
        // the inverse of TSL's equirectUV
        dir.set(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon));
        this.sample[y * W + x] = field.nearest(dir);
      }
    }
    this.redraw();
  }

  sync(dt: number): void {
    this.wait -= dt;
    if (this.wait > 0 || this.field.version === this.version) return;
    this.redraw();
  }

  private redraw(): void {
    this.version = this.field.version;
    this.wait = INTERVAL;
    const { raw, across, sample } = this;
    const life = this.field.life;
    for (let i = 0; i < raw.length; i++) raw[i] = life[sample[i] as number] as number;
    // box blur round each row, wrapping at the date line
    for (let y = 0; y < H; y++) {
      const r = this.reachX[y] as number;
      const row = y * W;
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += raw[row + ((k + W) % W)] as number;
      for (let x = 0; x < W; x++) {
        across[row + x] = sum / (2 * r + 1);
        sum += (raw[row + ((x + r + 1) % W)] as number) - (raw[row + ((x - r + W) % W)] as number);
      }
    }
    // then up and down each column, stopping at the poles
    const out = wildMap.image.data as Uint8Array;
    const r = this.reachY;
    for (let x = 0; x < W; x++) {
      for (let y = 0; y < H; y++) {
        let sum = 0;
        let n = 0;
        for (let k = Math.max(0, y - r); k <= Math.min(H - 1, y + r); k++, n++) sum += across[k * W + x] as number;
        out[y * W + x] = Math.round(localWildness(sum / n) * 255);
      }
    }
    wildMap.needsUpdate = true;
  }
}
