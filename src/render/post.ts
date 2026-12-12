import { Matrix4, type Camera, type Scene } from 'three';
import { RenderPipeline, type WebGPURenderer } from 'three/webgpu';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { getViewPosition, mix, pass, saturation, screenUV, select, uniform, vec4 } from 'three/tsl';
import { wildnessToward } from './world';

const MUTED = 0.7;
const VIVID = 1.45;
const BLOOM = 0.6;
/** extra bloom when everything around is fully wild */
const WILD_BLOOM = 0.4;

/**
 * Bloom for the emissive bits and a saturation grade. The grade follows how
 * wild each pixel's bit of ground is, from muted on barren ground to past
 * natural in a lush garden, so from the planet view the living patches stand
 * out from the dust. The sky takes the wildness around the robot.
 */
export class Post {
  private readonly bloom: ReturnType<typeof bloom>;
  private readonly pipeline: RenderPipeline;
  private readonly projectionInverse = uniform(new Matrix4());
  private readonly cameraWorld = uniform(new Matrix4());
  /** wildness for pixels with no ground behind them */
  private readonly skyWildness = uniform(0);

  constructor(
    renderer: WebGPURenderer,
    scene: Scene,
    private readonly camera: Camera,
  ) {
    const scenePass = pass(scene, camera);
    const color = scenePass.getTextureNode('output');
    const depth = scenePass.getTextureNode('depth').r;
    const view = getViewPosition(screenUV, depth, this.projectionInverse);
    const world = this.cameraWorld.mul(vec4(view, 1)).xyz;
    // nothing drawn there writes depth, so it's sky
    const wild = select(depth.lessThan(1), wildnessToward(world), this.skyWildness);
    this.bloom = bloom(color, BLOOM, 0.4, 0.85);
    this.pipeline = new RenderPipeline(renderer, saturation(color.add(this.bloom), mix(MUTED, VIVID, wild)));
  }

  /** @param around how wild it is round the robot, from 0 to 1 */
  setWildness(around: number): void {
    this.skyWildness.value = around;
    this.bloom.strength.value = BLOOM + around * WILD_BLOOM;
  }

  render(): void {
    this.projectionInverse.value.copy(this.camera.projectionMatrixInverse);
    this.cameraWorld.value.copy(this.camera.matrixWorld);
    this.pipeline.render();
  }
}
