import {
  AdditiveBlending,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  Mesh,
  OctahedronGeometry,
  Quaternion,
  Vector3,
} from 'three';
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial } from 'three/webgpu';
import { float, pow, uv } from 'three/tsl';
import type { Comet, Comets } from '../sim/comets';

/** where a comet is in the sky `age` seconds after it appears */
export function cometHead(c: Comet, age: number, out: Vector3): Vector3 {
  // accelerates as it falls
  const t = Math.pow(Math.min(1, age / c.flight), 1.25);
  return out.lerpVectors(c.start, c.target, t);
}

const SEED_COLOR = new Color('#ffa8d4');
const ENERGY_COLOR = new Color('#8ffff0');
const FLASH_TIME = 0.6;
const BEACON_HEIGHT = 70;

interface Visual {
  root: Group;
  head: Group;
  pod: Group;
  flash: Mesh;
  beacon: Mesh;
}

/** Draws comets falling, the flash when they land and the pods they leave. */
export class CometView {
  readonly object = new Group();
  private readonly visuals = new Map<number, Visual>();
  private t = 0;

  sync(comets: Comets, dt: number): void {
    this.t += dt;
    const live = new Set<number>();
    for (const c of comets.comets) {
      live.add(c.id);
      let v = this.visuals.get(c.id);
      if (!v) {
        v = this.build(c);
        this.visuals.set(c.id, v);
        this.object.add(v.root);
      }
      this.pose(c, v, comets.landed(c));
    }
    for (const [id, v] of this.visuals) {
      if (live.has(id)) continue;
      this.object.remove(v.root);
      v.root.traverse((o) => o instanceof Mesh && o.geometry.dispose());
      this.visuals.delete(id);
    }
  }

  private pose(c: Comet, v: Visual, landed: boolean): void {
    v.head.visible = !landed;
    v.pod.visible = v.beacon.visible = landed;
    if (!landed) {
      cometHead(c, c.age, v.head.position);
      v.head.quaternion.setFromUnitVectors(_y, _v.subVectors(c.target, c.start).normalize());
      v.flash.visible = false;
      return;
    }
    const since = c.age - c.flight;
    v.flash.visible = since < FLASH_TIME;
    if (v.flash.visible) {
      v.flash.scale.setScalar(0.5 + since * 5);
      (v.flash.material as MeshBasicNodeMaterial).opacity = 0.7 * (1 - since / FLASH_TIME);
    }
    v.pod.rotation.y = this.t * 0.4;
    v.pod.position.y = -0.15 + Math.sin(this.t * 1.6 + c.id) * 0.06;
  }

  private build(c: Comet): Visual {
    const color = c.payload.kind === 'seeds' ? SEED_COLOR : ENERGY_COLOR;
    const root = new Group();

    const head = new Group();
    head.add(new Mesh(new IcosahedronGeometry(2.4, 1), glow(color, 4, 1)));
    // the tail trails back up the flight path, which is the head's -Y
    const tailMat = glow(color, 1.5, 1);
    // bright at the head, fading out along the tail
    tailMat.opacityNode = pow(uv().y, 1.5).mul(0.6);
    const tail = new Mesh(new ConeGeometry(2.2, 50, 8, 1, true), tailMat);
    tail.position.y = -25;
    head.add(tail);
    root.add(head);

    // everything on the ground lives in a frame standing on the landing site
    const site = new Group();
    site.position.copy(c.target);
    site.quaternion.copy(new Quaternion().setFromUnitVectors(_y, c.dir));
    root.add(site);

    const pod = new Group();
    const shardMat = new MeshStandardNodeMaterial({ color, flatShading: true, roughness: 0.3 });
    shardMat.emissive = color;
    shardMat.emissiveIntensity = 0.8;
    for (let i = 0; i < 3; i++) {
      const shard = new Mesh(new OctahedronGeometry(0.4, 0), shardMat);
      const a = (i / 3) * Math.PI * 2;
      shard.position.set(Math.cos(a) * 0.3, 0.45 - i * 0.05, Math.sin(a) * 0.3);
      shard.scale.set(1, 2.2 - i * 0.4, 1);
      shard.rotation.set(Math.cos(a) * 0.35, 0, Math.sin(a) * 0.35);
      shard.castShadow = true;
      pod.add(shard);
    }
    site.add(pod);

    const beaconMat = glow(color, 1, 1);
    beaconMat.opacityNode = pow(float(1).sub(uv().y), 2).mul(0.45);
    const beacon = new Mesh(new CylinderGeometry(0.2, 0.35, BEACON_HEIGHT, 8, 1, true), beaconMat);
    beacon.position.y = BEACON_HEIGHT / 2;
    site.add(beacon);

    const flash = new Mesh(new IcosahedronGeometry(1, 2), glow(color, 3, 1));
    site.add(flash);

    return { root, head, pod, flash, beacon };
  }
}

export function glow(color: Color, intensity: number, opacity: number): MeshBasicNodeMaterial {
  return new MeshBasicNodeMaterial({
    color: color.clone().multiplyScalar(intensity),
    transparent: true,
    opacity,
    blending: AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
}

const _v = new Vector3();
const _y = new Vector3(0, 1, 0);
