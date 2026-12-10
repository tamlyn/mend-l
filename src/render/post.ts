import type { Camera, Scene } from 'three';
import { RenderPipeline, type WebGPURenderer } from 'three/webgpu';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { pass, saturation, uniform } from 'three/tsl';

/**
 * Bloom for the emissive bits and a saturation grade. The grade starts
 * muted and will open up as the planet comes alive.
 */
export class Post {
  readonly saturation = uniform(0.7);
  private readonly pipeline: RenderPipeline;

  constructor(renderer: WebGPURenderer, scene: Scene, camera: Camera) {
    const scenePass = pass(scene, camera);
    const colour = scenePass.getTextureNode('output');
    const glow = bloom(colour, 0.6, 0.4, 0.85);
    this.pipeline = new RenderPipeline(renderer, saturation(colour.add(glow), this.saturation));
  }

  render(): void {
    this.pipeline.render();
  }
}
