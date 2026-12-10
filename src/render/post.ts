import type { Camera, Scene } from 'three';
import { RenderPipeline, type WebGPURenderer } from 'three/webgpu';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { pass, saturation, uniform } from 'three/tsl';

const MUTED = 0.7;
const VIVID = 1.45;

/**
 * Bloom for the emissive bits and a saturation grade. The grade starts
 * muted and opens up, past natural, as the planet comes alive.
 */
export class Post {
  readonly saturation = uniform(MUTED);
  private readonly bloom;
  private readonly pipeline: RenderPipeline;

  constructor(renderer: WebGPURenderer, scene: Scene, camera: Camera) {
    const scenePass = pass(scene, camera);
    const colour = scenePass.getTextureNode('output');
    const glow = bloom(colour, 0.6, 0.4, 0.85);
    this.bloom = glow;
    this.pipeline = new RenderPipeline(renderer, saturation(colour.add(glow), this.saturation));
  }

  setWildness(w: number): void {
    this.saturation.value = MUTED + (VIVID - MUTED) * w;
    this.bloom.strength.value = 0.6 + w * 0.4;
  }

  render(): void {
    this.pipeline.render();
  }
}
