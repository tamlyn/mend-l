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
    this.forward.copy(this.robot.heading).applyAxisAngle(this.robot.dir, this.offset);
    this.focusDir.copy(this.robot.dir);
    this.zoom = this.level;
  }

  setLevel(level: ZoomLevel): void {
    this.level = ZOOM_LEVELS.indexOf(level);
    this.glanceTime = 0;
  }

  /** pull out to the planet view for a few seconds, then come back */
  glance(seconds: number): void {
    if (this.glanceTime <= 0) this.glanceFrom = this.level;
    this.glanceTime = seconds;
    this.level = ZOOM_LEVELS.indexOf('planet');
  }

  get levelName(): ZoomLevel {
    return ZOOM_LEVELS[this.level] as ZoomLevel;
  }

  rotate(radians: number): void {
    this.offset += radians;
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
    this.rotate(turn * YAW_SPEED * dt);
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
      const planetPos = _p
        .copy(this.focusDir)
        .multiplyScalar(Math.cos(PLANET_LEAN))
        .addScaledVector(this.forward, -Math.sin(PLANET_LEAN))
        .multiplyScalar(this.planetRadius * PLANET_DISTANCE);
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
