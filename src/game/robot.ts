import {
  AdditiveBlending,
  BoxGeometry,
  CapsuleGeometry,
  Color,
  ConeGeometry,
  IcosahedronGeometry,
  CylinderGeometry,
  Group,
  Matrix4,
  Mesh,
  Quaternion,
  SphereGeometry,
  Vector3,
  type BufferGeometry,
  type ColorRepresentation,
} from 'three';
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial } from 'three/webgpu';
import { stepSpring, type Spring } from '../core/Spring';
import { tangentOf, type Planet } from '../sim/planet';

const SPEED = 4;
/** speed multiplier while the rocket boosters fire */
const BOOST = 2.5;
/** radians per second */
export const TURN_RATE = 2.4;
const REVERSE_FACTOR = 0.5;
/** how fast the robot slides down ground too steep for its treads, in metres per second */
const SLIP_SPEED = 3;
/** how much steeper than it can climb the ground has to be for it to slide at full speed, as rise over run */
const SLIP_EXCESS = 0.25;
/** the share of full speed it slides at on ground only just too steep, so it visibly slips back */
const SLIP_START = 0.3;
const BODY_CLEARANCE = 0.55;
const GLASS = new Color('#6ee8e0');
/** just in front of the visor, in the head's frame */
const EYE = new Vector3(0, 0.06, 0.32);
const GLASS_GLOW = new Color('#3cc8c0');

/**
 * The player's robot: a little tracked gardener. Moves along the sphere by
 * stepping its direction from the planet's centre and carrying its heading
 * with it.
 */
export class Robot {
  readonly object = new Group();
  /** unit vector from the planet's centre */
  readonly dir: Vector3;
  /** unit tangent the robot faces */
  readonly heading = new Vector3();
  readonly position = new Vector3();
  readonly up = new Vector3();
  moving = 0;
  /** a world point the head turns to watch, or null to idle */
  lookTarget: Vector3 | null = null;

  private readonly body = new Group();
  private readonly head = new Group();
  private readonly antenna = new Group();
  private readonly antennaSway: Spring = { x: 0, v: 0 };
  private readonly tilt: Spring = { x: 0, v: 0 };
  /** radians per second, positive to the left */
  turnRate = 0;
  /** 0 to 1, how hard the boosters are firing */
  thrust = 0;
  /** 0 to 1, how hard it's sliding down ground too steep to climb */
  slipping = 0;
  private readonly flames: Mesh[] = [];
  /** dust kicked up behind the treads while slipping */
  private readonly dust: Mesh[] = [];
  private glass!: MeshStandardNodeMaterial;
  private t = 0;

  /**
   * @param grip the steepest grade the treads can climb at a point, as rise over run
   */
  constructor(
    private readonly planet: Planet,
    private readonly grip: (dir: Vector3) => number,
    start: Vector3,
    heading?: Vector3,
  ) {
    this.dir = start.clone().normalize();
    if (heading) this.heading.copy(heading).addScaledVector(this.dir, -heading.dot(this.dir)).normalize();
    else tangentOf(this.dir, this.heading);
    this.build();
    this.place(0);
  }

  /**
   * @param throttle -1 (reverse) to 1 (forward)
   * @param steer -1 (left) to 1 (right)
   * @param boost whether the rocket boosters are firing
   */
  update(dt: number, throttle: number, steer: number, boost = false): void {
    this.t += dt;
    const turn = -steer * TURN_RATE * dt;
    this.heading.applyAxisAngle(this.dir, turn);
    // a zero-length frame would make this NaN, which sticks in the head's eased rotation and hides it
    this.turnRate = dt > 0 ? turn / dt : 0;

    const speed = SPEED * throttle * (throttle < 0 ? REVERSE_FACTOR : boost ? BOOST : 1);
    this.thrust += ((boost ? 1 : 0) - this.thrust) * Math.min(1, dt * 10);
    const velocity = _vel.copy(this.heading).multiplyScalar(speed);
    const slip = this.traction(velocity);
    if (velocity.lengthSq() > 0) {
      this.dir.addScaledVector(velocity, dt / this.planet.surfaceRadius(this.dir)).normalize();
      this.collide();
    }
    this.heading.addScaledVector(this.dir, -this.heading.dot(this.dir)).normalize();
    this.moving += (Math.min(1, Math.abs(speed) / SPEED) - this.moving) * Math.min(1, dt * 8);
    this.slipping += (slip - this.slipping) * Math.min(1, dt * 6);
    this.place(dt);
  }

  /**
   * Where the ground is too steep for the treads to hold, they can't drive
   * uphill and the robot slides back down. Adjusts `velocity` in place.
   * @returns how hard it's slipping or spinning its treads, from 0 to 1
   */
  private traction(velocity: Vector3): number {
    const excess = this.planet.grade(this.dir) - this.grip(this.dir);
    if (excess <= 0) return 0;
    const normal = this.planet.surfaceNormal(this.dir, _n);
    const downhill = _down.copy(normal).addScaledVector(this.dir, -normal.dot(this.dir)).normalize();
    const along = velocity.dot(downhill);
    if (along < 0) velocity.addScaledVector(downhill, -along);
    const slide = Math.min(1, SLIP_START + excess / SLIP_EXCESS);
    velocity.addScaledVector(downhill, SLIP_SPEED * slide);
    // driving uphill against it spins the treads, even where it barely slides
    return Math.max(slide, Math.min(1, -along / SPEED));
  }

  private collide(): void {
    const r = this.planet.radius;
    for (const o of this.planet.obstacles) {
      const minDist = (o.radius + 0.5) / r;
      const d = this.dir.distanceTo(o.dir);
      if (d < minDist && d > 1e-6) {
        const away = _v.subVectors(this.dir, o.dir).normalize();
        this.dir.copy(o.dir).addScaledVector(away, minDist).normalize();
      }
    }
  }

  private place(dt: number): void {
    const normal = this.planet.surfaceNormal(this.dir, _n);
    const targetUp = _v.copy(this.dir).lerp(normal, 0.6).normalize();
    if (dt === 0) this.up.copy(targetUp);
    else this.up.lerp(targetUp, Math.min(1, dt * 10)).normalize();

    this.planet.surfacePoint(this.dir, this.position);
    const forward = _f.copy(this.heading).addScaledVector(this.up, -this.heading.dot(this.up)).normalize();
    const right = _c.crossVectors(this.up, forward);
    this.object.position.copy(this.position);
    this.object.quaternion.setFromRotationMatrix(_m.makeBasis(right, this.up, forward));

    const sway = follow(this.antennaSway, -this.turnRate * 0.08, 140, 5, dt);
    const tilt = follow(this.tilt, this.moving * 0.1, 80, 9, dt);

    this.body.position.y = BODY_CLEARANCE + Math.sin(this.t * 18) * 0.02 * this.moving;
    this.body.rotation.x = tilt;
    let yaw = Math.sin(this.t * 0.7) * 0.35 * (1 - this.moving) - this.turnRate * 0.06;
    let pitch = -0.15 + Math.sin(this.t * 0.45) * 0.08 * (1 - this.moving);
    if (this.lookTarget) {
      this.object.updateMatrixWorld();
      const local = this.object.worldToLocal(_v.copy(this.lookTarget));
      local.y -= BODY_CLEARANCE + 1;
      yaw = Math.max(-1.6, Math.min(1.6, Math.atan2(local.x, local.z)));
      pitch = Math.max(-0.4, Math.min(0.7, -Math.atan2(local.y, Math.hypot(local.x, local.z))));
    }
    const ease = dt === 0 ? 1 : Math.min(1, dt * 8);
    this.head.rotation.y += (yaw - this.head.rotation.y) * ease;
    this.head.rotation.x += (pitch - this.head.rotation.x) * ease;
    this.antenna.rotation.z = sway;
    this.antenna.rotation.x = -tilt * 3;
    for (const [i, flame] of this.flames.entries()) {
      const flicker = 0.85 + Math.sin(this.t * 47 + i * 2.1) * 0.15;
      flame.visible = this.thrust > 0.02;
      flame.scale.set(this.thrust, this.thrust * flicker, this.thrust);
    }
    for (const [i, puff] of this.dust.entries()) {
      // each puff swells and drifts back over and over, out of step with the others
      const k = (this.t * 2.5 + i / this.dust.length) % 1;
      puff.visible = this.slipping > 0.05;
      puff.position.set(puff.position.x, 0.15 + k * 0.4, -0.5 - k * 0.6);
      puff.scale.setScalar(this.slipping * (0.3 + k * 0.7));
    }
  }

  /** fills the canister with pollen of this colour, or empties it */
  setCanister(color: Color | null): void {
    this.glass.color.copy(color ?? GLASS);
    this.glass.emissive.copy(color ?? GLASS_GLOW);
    this.glass.emissiveIntensity = color ? 1.2 : 0.6;
  }

  /** world position of the head, where the grow beam comes from */
  headPosition(out: Vector3): Vector3 {
    this.head.updateWorldMatrix(true, false);
    return out.setFromMatrixPosition(this.head.matrixWorld);
  }

  /** where the robot's eyes are and which way they look, for a first-person view of a camera looking down its -Z */
  eye(position: Vector3, quaternion: Quaternion): void {
    this.head.updateWorldMatrix(true, false);
    position.copy(EYE).applyMatrix4(this.head.matrixWorld);
    this.head.getWorldQuaternion(quaternion).multiply(_turnAround);
  }

  private build(): void {
    const paint = mat('#e0a23c', 0.55);
    const trim = mat('#5a4a5e', 0.8);
    const dark = mat('#2c2632', 0.9);
    const glass = mat(GLASS, 0.2, GLASS_GLOW, 0.6);
    this.glass = glass;
    const visor = mat('#0d1a20', 0.15);
    const eye = mat('#9ffcff', 0.3, '#7ff8ff', 3);
    const tip = mat('#ff7ab8', 0.4, '#ff5aa8', 3);

    for (const side of [-1, 1]) {
      const tread = part(new BoxGeometry(0.28, 0.42, 1.05), dark, side * 0.42, 0.24, 0);
      flatten(tread);
      this.object.add(tread);
      for (const z of [-0.35, 0, 0.35]) {
        const wheel = part(new CylinderGeometry(0.15, 0.15, 0.3, 8), trim, side * 0.42, 0.22, z);
        wheel.rotation.z = Math.PI / 2;
        this.object.add(wheel);
      }
    }

    this.object.add(this.body);
    this.body.add(part(new BoxGeometry(0.72, 0.55, 0.78), paint, 0, 0.28, 0));
    this.body.add(part(new BoxGeometry(0.76, 0.08, 0.82), trim, 0, 0.02, 0));
    const canister = part(new CapsuleGeometry(0.16, 0.32, 3, 8), glass, 0, 0.55, -0.38);
    this.body.add(canister);
    this.body.add(part(new CylinderGeometry(0.19, 0.19, 0.06, 8), trim, 0, 0.8, -0.38));

    this.body.add(part(new CylinderGeometry(0.06, 0.08, 0.38, 6), trim, 0, 0.72, 0.1));
    this.head.position.set(0, 0.95, 0.12);
    this.body.add(this.head);
    this.head.add(part(new BoxGeometry(0.62, 0.34, 0.4), paint, 0, 0.05, 0));
    this.head.add(part(new BoxGeometry(0.5, 0.2, 0.06), visor, 0, 0.06, 0.2));
    for (const x of [-0.12, 0.12]) {
      this.head.add(part(new SphereGeometry(0.055, 8, 6), eye, x, 0.06, 0.22));
    }

    const flame = new MeshBasicNodeMaterial({
      color: new Color('#ffb070').multiplyScalar(2.5),
      transparent: true,
      opacity: 0.85,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    for (const side of [-1, 1]) {
      const nozzle = part(new CylinderGeometry(0.07, 0.1, 0.16, 6), trim, side * 0.27, 0.22, -0.44);
      nozzle.rotation.x = Math.PI / 2;
      this.body.add(nozzle);
      // the cone's base sits at the nozzle so scaling stretches the flame out behind
      const cone = new Mesh(new ConeGeometry(0.08, 0.6, 6).translate(0, 0.3, 0), flame);
      cone.position.set(side * 0.27, 0.22, -0.52);
      cone.rotation.x = -Math.PI / 2;
      cone.visible = false;
      this.body.add(cone);
      this.flames.push(cone);
    }

    const dust = new MeshBasicNodeMaterial({ color: new Color('#b8a088'), transparent: true, opacity: 0.6, depthWrite: false });
    const puff = new IcosahedronGeometry(0.25, 0);
    for (let i = 0; i < 6; i++) {
      const m = new Mesh(puff, dust);
      m.position.x = (i % 2 ? 1 : -1) * 0.42;
      m.visible = false;
      this.object.add(m);
      this.dust.push(m);
    }

    this.antenna.position.set(0.2, 0.22, -0.08);
    this.head.add(this.antenna);
    this.antenna.add(part(new CylinderGeometry(0.012, 0.018, 0.42, 4), trim, 0, 0.21, 0));
    this.antenna.add(part(new SphereGeometry(0.045, 8, 6), tip, 0, 0.44, 0));

    this.object.traverse((o) => {
      if (o instanceof Mesh && !this.flames.includes(o) && !this.dust.includes(o)) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
  }
}

interface Follower extends Spring {
  target?: number;
}

/** springy value chasing `target`; returns the current value */
function follow(s: Follower, target: number, k: number, c: number, dt: number): number {
  // the spring rests at 0, so track the offset from the target
  s.x += (s.target ?? target) - target;
  s.target = target;
  stepSpring(s, k, c, dt);
  return target + s.x;
}

function mat(color: ColorRepresentation, roughness: number, emissive?: ColorRepresentation, emissiveIntensity = 0): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial({ color: new Color(color), roughness, flatShading: true });
  if (emissive) {
    m.emissive = new Color(emissive);
    m.emissiveIntensity = emissiveIntensity;
  }
  return m;
}

function part(geo: BufferGeometry, material: MeshStandardNodeMaterial, x: number, y: number, z: number): Mesh {
  const m = new Mesh(geo, material);
  m.position.set(x, y, z);
  return m;
}

/** squash a tread box's top edge so it reads as a track rather than a brick */
function flatten(tread: Mesh): void {
  const pos = tread.geometry.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (y < 0) pos.setZ(i, z * 0.82);
  }
  tread.geometry.computeVertexNormals();
}

const _v = new Vector3();
const _c = new Vector3();
const _n = new Vector3();
const _f = new Vector3();
const _m = new Matrix4();
const _vel = new Vector3();
const _down = new Vector3();
const _turnAround = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI);
