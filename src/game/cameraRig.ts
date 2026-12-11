import { PerspectiveCamera, Vector3 } from 'three';
import { smoothstep } from '../sim/planet';
import type { Robot } from './robot';

export const ZOOM_LEVELS = ['close', 'walk', 'planet'] as const;
export type ZoomLevel = (typeof ZOOM_LEVELS)[number];

interface Framing {
  back: number;
  height: number;
  lookHeight: number;
}

const CLOSE: Framing = { back: 4.5, height: 3.4, lookHeight: 0.9 };
const WALK: Framing = { back: 9.5, height: 9, lookHeight: 0.6 };
const PLANET_DISTANCE = 3.6;
/** how far the planet view leans back so the robot sits below centre */
const PLANET_LEAN = 0.3;
const YAW_SPEED = 1.8;
const PLANET = ZOOM_LEVELS.indexOf('planet');
const FOLLOW_RATE = 1.5;
/** how far the robot can wander from the centre of the frame before the camera follows, in metres */
const SLACK_CLOSE = 0.8;
const SLACK_WALK = 2.5;
const CATCH_UP_RATE = 2;

/**
 * A 3/4 view that follows the robot in its local frame, with a stepped zoom
 * that pulls right out to the whole planet. The camera sits behind the
 * robot, plus whatever yaw offset the player has added.
 */
export class CameraRig {
  readonly camera: PerspectiveCamera;
  /** unit tangent the camera faces, at the robot */
  readonly forward = new Vector3();
  level = 1;
  private zoom = 1;
  /** player's yaw offset from behind the robot, in radians */
  private offset = 0;
  /** yaw asked for since the last update */
  private pendingYaw = 0;
  /** how far the planet view has been swung round the globe, in radians */
  private orbit = 0;
  /** unit vector from the planet's centre to the point the camera frames */
  private readonly focusDir = new Vector3();
  private chasing = false;
  private glanceTime = 0;
  private glanceFrom = 1;

  constructor(
    private readonly robot: Robot,
    private readonly planetRadius: number,
  ) {
    this.camera = new PerspectiveCamera(45, 1, 0.1, 2500);
    this.forward.copy(robot.heading);
    this.focusDir.copy(robot.dir);
  }

  /** jump straight to the target framing, skipping the easing */
  snap(): void {
    this.offset += this.pendingYaw;
    this.pendingYaw = 0;
    this.forward.copy(this.robot.heading).applyAxisAngle(this.robot.dir, this.offset);
    this.focusDir.copy(this.robot.dir);
    this.zoom = this.level;
  }

  setLevel(level: ZoomLevel): void {
    this.level = ZOOM_LEVELS.indexOf(level);
    this.glanceTime = 0;
  }

  /** undo any swinging round the globe, so the planet view frames the robot again */
  resetOrbit(): void {
    this.orbit = 0;
  }

  /** pull out to the planet view for a few seconds, then come back */
  glance(seconds: number): void {
    if (this.glanceTime <= 0) this.glanceFrom = this.level;
    this.glanceTime = seconds;
    this.level = PLANET;
    this.orbit = 0;
  }

  /** whether the planet view, unswung, would show this world point */
  sees(point: Vector3): boolean {
    const pos = this.planetPosition(_s);
    const d = _v.subVectors(point, pos);
    const dist = d.length();
    d.divideScalar(dist);
    // the planet view looks at the centre with `forward` as up
    const look = _w.copy(pos).negate().normalize();
    const right = _u.crossVectors(look, this.forward).normalize();
    const up = _x.crossVectors(right, look);
    const depth = d.dot(look);
    const edge = Math.tan((this.camera.fov * Math.PI) / 360) * 0.9 * depth;
    if (depth <= 0 || Math.abs(d.dot(up)) > edge || Math.abs(d.dot(right)) > edge * this.camera.aspect) return false;
    // hidden if the ray meets the planet first
    const b = pos.dot(d);
    const disc = b * b - (pos.lengthSq() - this.planetRadius * this.planetRadius);
    return disc < 0 || -b - Math.sqrt(disc) > dist;
  }

  get levelName(): ZoomLevel {
    return ZOOM_LEVELS[this.level] as ZoomLevel;
  }

  /** swings the view round the robot, or round the globe in the planet view */
  rotate(radians: number): void {
    this.pendingYaw += radians;
  }

  /** @param turn yaw input from -1 to 1 */
  update(dt: number, turn: number, zoomSteps: number): void {
    if (zoomSteps !== 0) this.glanceTime = 0;
    if (this.glanceTime > 0) {
      this.glanceTime -= dt;
      if (this.glanceTime <= 0) this.level = this.glanceFrom;
    }
    this.level = Math.min(2, Math.max(0, this.level + Math.sign(zoomSteps)));
    this.zoom += (this.level - this.zoom) * Math.min(1, dt * 4);

    this.updateFocus(dt);
    const up = this.focusDir;
    const yaw = this.pendingYaw + turn * YAW_SPEED * dt;
    this.pendingYaw = 0;
    if (this.level === PLANET) {
      this.orbit += yaw;
    } else {
      this.offset += yaw;
      // turn the view now rather than waiting for the lazy follow below
      this.forward.applyAxisAngle(up, yaw);
    }
    if (this.zoom < 1) this.orbit = 0;
    // only swing round behind the robot while it's driving, so turning on
    // the spot doesn't spin the view
    const target = _t.copy(this.robot.heading).applyAxisAngle(this.robot.dir, this.offset);
    target.addScaledVector(up, -target.dot(up)).normalize();
    this.forward.addScaledVector(up, -this.forward.dot(up)).normalize();
    const angle = Math.atan2(_c.crossVectors(this.forward, target).dot(up), this.forward.dot(target));
    this.forward.applyAxisAngle(up, angle * Math.min(1, dt * FOLLOW_RATE * this.robot.moving));

    const surfaceCam = this.surfaceView(_a, _b);
    const pos = surfaceCam.pos;
    const look = surfaceCam.look;
    const camUp = _u.copy(up);

    if (this.zoom > 1) {
      const s = smoothstep(0, 1, this.zoom - 1);
      // the camera's up is `forward`, so turning round it swings the view across the globe
      const planetPos = this.planetPosition(_p).applyAxisAngle(this.forward, this.orbit);
      pos.lerp(planetPos, s);
      look.lerp(_o.set(0, 0, 0), s);
      camUp.lerp(this.forward, s).normalize();
    }

    this.camera.position.copy(pos);
    this.camera.up.copy(camUp);
    this.camera.lookAt(look);
    this.camera.updateMatrixWorld();
  }

  /**
   * The camera frames a focus point that trails the robot. The robot can
   * roam a little way from it before the camera starts to chase, and once
   * chasing it keeps going until the robot is centred again.
   */
  private updateFocus(dt: number): void {
    const r = this.robot.position.length();
    const near = Math.min(1, this.zoom);
    const slack = (SLACK_CLOSE + (SLACK_WALK - SLACK_CLOSE) * near) / r;
    const gap = this.focusDir.angleTo(this.robot.dir);
    if (gap > slack) this.chasing = true;
    if (this.chasing) {
      const step = gap * Math.min(1, dt * CATCH_UP_RATE);
      // never let the robot get more than twice the slack away
      const moved = Math.max(step, gap - slack * 2);
      this.focusDir.lerp(this.robot.dir, gap > 0 ? Math.min(1, moved / gap) : 1).normalize();
      if (gap * r < 0.05) this.chasing = false;
    }
  }

  /** where the planet view sits before any swinging round */
  private planetPosition(out: Vector3): Vector3 {
    return out
      .copy(this.focusDir)
      .multiplyScalar(Math.cos(PLANET_LEAN))
      .addScaledVector(this.forward, -Math.sin(PLANET_LEAN))
      .multiplyScalar(this.planetRadius * PLANET_DISTANCE);
  }

  /** the camera's height above the ground, for fading the atmosphere */
  get altitude(): number {
    return this.camera.position.length() - this.planetRadius;
  }

  private surfaceView(pos: Vector3, look: Vector3): { pos: Vector3; look: Vector3 } {
    const t = Math.min(1, this.zoom);
    const f = lerpFraming(CLOSE, WALK, smoothstep(0, 1, t));
    const up = this.focusDir;
    const base = _f.copy(up).multiplyScalar(this.robot.position.length());
    pos.copy(base).addScaledVector(up, f.height).addScaledVector(this.forward, -f.back);
    look.copy(base).addScaledVector(up, f.lookHeight);
    return { pos, look };
  }
}

function lerpFraming(a: Framing, b: Framing, t: number): Framing {
  return {
    back: a.back + (b.back - a.back) * t,
    height: a.height + (b.height - a.height) * t,
    lookHeight: a.lookHeight + (b.lookHeight - a.lookHeight) * t,
  };
}

const _a = new Vector3();
const _b = new Vector3();
const _u = new Vector3();
const _p = new Vector3();
const _o = new Vector3();
const _t = new Vector3();
const _c = new Vector3();
const _f = new Vector3();
const _s = new Vector3();
const _v = new Vector3();
const _w = new Vector3();
const _x = new Vector3();
