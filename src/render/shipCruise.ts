import { Color, DirectionalLight, Group, HemisphereLight, InstancedMesh, Matrix4, Mesh, OctahedronGeometry, Quaternion, Scene, Vector3, type PerspectiveCamera } from 'three';
import { MeshBasicNodeMaterial, type RenderPipeline, type WebGPURenderer } from 'three/webgpu';
import { Rng } from '../core/Seed';
import { smoothstep } from '../sim/planet';
import { VIVID } from './facets';
import { buildNebula } from './nebula';
import { vividPipeline } from './post';
import { buildSeedShip } from './seedShip';
import { barrenPlanet } from './shipInterior';

/** radians per second the habitat ring turns */
const RING_SPIN = 0.25;
/** the dust the ship flies through: how many shards, how fast they pass in metres per second, and the box they're in */
const DUST = 170;
const SPEED = 34;
const BOX = new Vector3(50, 34, 90);
/** how close to the ship's axis dust comes, so none flies through it, in metres */
const CLEAR = 13;

/** where the camera cruises alongside, off the bow and a little below, and what it frames, leaving room for the title on the left */
const ALONGSIDE = new Vector3(-23, -7, 29);
const FRAMED = new Vector3(-7, 0.5, 0);
/** how far the camera sways as it cruises, in metres */
const SWAY = 1.6;
/** where the lab hangs, and where the camera ends up as it pushes in on its window */
const LAB = new Vector3(0, -3.8, 1.4);
const AT_LAB = new Vector3(-0.4, -3.3, 4.5);

/**
 * The seed ship under way, before anything goes wrong: behind the Begin
 * card and then as the intro's opening shot, which pushes in on the lab
 * slung underneath, where Mend-L works. It's a scene of its own, so nothing
 * depends on where the planet or its sun are.
 */
export class ShipCruise {
  private readonly scene = new Scene();
  private readonly ring = new Group();
  private readonly ship = new Group();
  private readonly dust: InstancedMesh;
  private readonly specks: { at: Vector3; length: number }[] = [];
  private readonly pipeline: RenderPipeline;
  private t = 0;

  constructor(
    renderer: WebGPURenderer,
    private readonly camera: PerspectiveCamera,
  ) {
    const rng = new Rng(0xc2a5);
    for (const part of buildSeedShip()) {
      part.object.position.copy(part.rest);
      (part.ring ? this.ring : this.ship).add(part.object);
    }
    this.ship.add(this.ring);
    const sun = new DirectionalLight(new Color('#ffe2c0'), 3.2);
    sun.position.set(-30, 26, 34);
    // the planet they've come for, still a way off
    const planet = barrenPlanet(rng);
    planet.position.set(250, 60, -430);
    this.scene.add(this.ship, sun, new HemisphereLight(new Color('#a08cff'), new Color('#d0509a'), 1.3), buildNebula(700), planet);

    this.dust = new InstancedMesh(new OctahedronGeometry(0.05), new MeshBasicNodeMaterial(), DUST);
    this.dust.frustumCulled = false;
    for (let i = 0; i < DUST; i++) {
      const at = new Vector3();
      do at.set(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).multiply(BOX);
      while (Math.hypot(at.x, at.y) < CLEAR);
      this.specks.push({ at, length: rng.range(8, 26) });
      this.dust.setColorAt(i, rng.pick([VIVID.teal, VIVID.magenta, VIVID.amber, new Color('#cfe4ff')]));
    }
    this.scene.add(this.dust);
    this.pipeline = vividPipeline(renderer, this.scene, camera);
  }

  /** @param push how far the camera has pushed in on the lab, from 0 to 1 */
  sync(dt: number, push: number): void {
    this.t += dt;
    const t = this.t;
    this.ring.rotation.z = t * RING_SPIN;
    this.ship.rotation.z = Math.sin(t * 0.3) * 0.03;
    this.ship.position.y = Math.sin(t * 0.45) * 0.25;
    for (const [i, { at, length }] of this.specks.entries()) {
      _p.copy(at);
      const depth = BOX.z * 2;
      _p.z = ((((at.z - t * SPEED) % depth) + depth) % depth) - BOX.z;
      this.dust.setMatrixAt(i, _m.compose(_p, _q, _s.set(0.6, 0.6, length)));
    }
    this.dust.instanceMatrix.needsUpdate = true;

    const k = smoothstep(0, 1, push);
    // it turns to the lab sooner than it reaches it, so the player sees where it's going
    const turn = smoothstep(0, 0.6, push);
    _p.copy(ALONGSIDE);
    _p.x += Math.sin(t * 0.13) * SWAY;
    _p.y += Math.sin(t * 0.19) * SWAY;
    this.camera.position.copy(_p).lerp(AT_LAB, k);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(_s.lerpVectors(FRAMED, LAB, turn));
    this.camera.updateMatrixWorld();
  }

  render(): void {
    this.pipeline.render();
  }

  dispose(): void {
    this.pipeline.dispose();
    this.scene.traverse((o) => o instanceof Mesh && o.geometry.dispose());
  }
}

const _p = new Vector3();
const _q = new Quaternion();
const _s = new Vector3();
const _m = new Matrix4();
