import type { Camera, Scene } from 'three';
import { RenderPipeline, type WebGPURenderer } from 'three/webgpu';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { pass, saturation, uniform } from 'three/tsl';

const MUTED = 0.7;
const VIVID = 1.45;
const BLOOM = 0.6;
/** extra bloom on a fully wild planet */
const WILD_BLOOM = 0.4;

/**
 * Bloom for the emissive bits and a saturation grade. The grade starts
 * muted and opens up, past natural, as the planet comes alive.
 */
export class Post {
  readonly saturation = uniform(MUTED);
  private readonly bloom: ReturnType<typeof bloom>;
  private readonly pipeline: RenderPipeline;

  constructor(renderer: WebGPURenderer, scene: Scene, camera: Camera) {
    const color = pass(scene, camera).getTextureNode('output');
    this.bloom = bloom(color, BLOOM, 0.4, 0.85);
    this.pipeline = new RenderPipeline(renderer, saturation(color.add(this.bloom), this.saturation));
  }

  setWildness(w: number): void {
    this.saturation.value = MUTED + (VIVID - MUTED) * w;
    this.bloom.strength.value = BLOOM + w * WILD_BLOOM;
  }

  render(): void {
    this.pipeline.render();
  }
}
