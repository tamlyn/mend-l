import {
  AdditiveBlending,
  BoxGeometry,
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
import type { Pod, Pods } from '../sim/pods';

/** where a pod is in the sky `age` seconds after it appears */
export function podHead(p: Pod, age: number, out: Vector3): Vector3 {
  // accelerates as it falls
  const t = Math.pow(Math.min(1, age / p.flight), 1.25);
  return out.lerpVectors(p.start, p.target, t);
}

export const SEED_COLOR = new Color('#ffa8d4');
export const ENERGY_COLOR = new Color('#8ffff0');
const HEAT = new Color('#ffb070');
const FLASH_TIME = 0.6;
const BEACON_HEIGHT = 70;

interface Visual {
  root: Group;
  head: Group;
  pod: Group;
  cargo: Group;
  flash: Mesh;
  beacon: Mesh;
}

/** Draws pods burning in through the sky, the flash when they land and the pod left open on the ground. */
export class PodView {
  readonly object = new Group();
  private readonly visuals = new Map<number, Visual>();
  private t = 0;

  sync(pods: Pods, dt: number): void {
    this.t += dt;
    const live = new Set<number>();
    for (const p of pods.pods) {
      live.add(p.id);
      let v = this.visuals.get(p.id);
      if (!v) {
        v = this.build(p);
        this.visuals.set(p.id, v);
        this.object.add(v.root);
      }
      this.pose(p, v, pods.landed(p));
    }
    for (const [id, v] of this.visuals) {
      if (live.has(id)) continue;
      this.object.remove(v.root);
      v.root.traverse((o) => o instanceof Mesh && o.geometry.dispose());
      this.visuals.delete(id);
    }
  }

  private pose(p: Pod, v: Visual, landed: boolean): void {
    v.head.visible = !landed;
    v.pod.visible = v.beacon.visible = landed;
    if (!landed) {
      podHead(p, p.age, v.head.position);
      v.head.quaternion.setFromUnitVectors(_y, _v.subVectors(p.target, p.start).normalize());
      v.flash.visible = false;
      return;
    }
    const since = p.age - p.flight;
    v.flash.visible = since < FLASH_TIME;
    if (v.flash.visible) {
      v.flash.scale.setScalar(0.5 + since * 5);
      (v.flash.material as MeshBasicNodeMaterial).opacity = 0.7 * (1 - since / FLASH_TIME);
    }
    v.cargo.rotation.y = this.t * 0.4;
    v.cargo.position.y = 0.75 + Math.sin(this.t * 1.6 + p.id) * 0.06;
  }

  private build(p: Pod): Visual {
    const color = p.payload.kind === 'seeds' ? SEED_COLOR : ENERGY_COLOR;
    const root = new Group();
    const hull = new MeshStandardNodeMaterial({ color: new Color('#d8d0c8'), flatShading: true, roughness: 0.5 });
    const trim = new MeshStandardNodeMaterial({ color: new Color('#e0a23c'), flatShading: true, roughness: 0.55 });

    // falling: a capsule with its heat shield leading and a fiery trail
    const head = new Group();
    const capsule = new Mesh(new CylinderGeometry(1.3, 0.9, 2.2, 6), hull);
    capsule.position.y = -1.3;
    head.add(capsule, new Mesh(new IcosahedronGeometry(1.5, 1), glow(HEAT, 3, 0.8)));
    // the tail trails back up the flight path, which is the head's -Y
    const tailMat = glow(HEAT, 1.5, 1);
    // bright at the head, fading out along the tail
    tailMat.opacityNode = pow(uv().y, 1.5).mul(0.6);
    const tail = new Mesh(new ConeGeometry(1.8, 45, 8, 1, true), tailMat);
    tail.position.y = -22.5;
    head.add(tail);
    root.add(head);

    // everything on the ground lives in a frame standing on the landing site
    const site = new Group();
    site.position.copy(p.target);
    site.quaternion.copy(new Quaternion().setFromUnitVectors(_y, p.dir));
    root.add(site);

    // landed: half buried and tipped over, its lid blown off and its cargo floating out
    const pod = new Group();
    const body = new Mesh(new CylinderGeometry(0.55, 0.75, 1.3, 6), hull);
    body.rotation.z = 0.35;
    body.position.y = 0.4;
    const band = new Mesh(new CylinderGeometry(0.78, 0.78, 0.18, 6), trim);
    band.rotation.z = 0.35;
    band.position.set(0.08, 0.2, 0);
    const lid = new Mesh(new BoxGeometry(1, 0.12, 1), trim);
    lid.position.set(1.3, 0.06, 0.4);
    lid.rotation.set(0.2, 0.6, 0.1);
    for (const m of [body, band, lid]) m.castShadow = true;
    pod.add(body, band, lid);

    const cargo = new Group();
    const shardMat = new MeshStandardNodeMaterial({ color, flatShading: true, roughness: 0.3 });
    shardMat.emissive = color;
    shardMat.emissiveIntensity = 0.8;
    for (let i = 0; i < 3; i++) {
      const shard = new Mesh(new OctahedronGeometry(0.22, 0), shardMat);
      const a = (i / 3) * Math.PI * 2;
      shard.position.set(Math.cos(a) * 0.25, i * 0.05, Math.sin(a) * 0.25);
      shard.scale.set(1, 2 - i * 0.3, 1);
      shard.rotation.set(Math.cos(a) * 0.35, 0, Math.sin(a) * 0.35);
      cargo.add(shard);
    }
    pod.add(cargo);
    site.add(pod);

    const beaconMat = glow(color, 1, 1);
    beaconMat.opacityNode = pow(float(1).sub(uv().y), 2).mul(0.45);
    const beacon = new Mesh(new CylinderGeometry(0.2, 0.35, BEACON_HEIGHT, 8, 1, true), beaconMat);
    beacon.position.y = BEACON_HEIGHT / 2;
    site.add(beacon);

    const flash = new Mesh(new IcosahedronGeometry(1, 2), glow(HEAT, 3, 1));
    site.add(flash);

    return { root, head, pod, cargo, flash, beacon };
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
