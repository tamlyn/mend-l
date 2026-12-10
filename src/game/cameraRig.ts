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
const FOLLOW_RATE = 4;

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

  constructor(
    private readonly robot: Robot,
    private readonly planetRadius: number,
  ) {
    this.camera = new PerspectiveCamera(45, 1, 0.1, 2500);
    this.forward.copy(robot.heading);
  }

  /** jump straight to the target framing, skipping the easing */
  snap(): void {
    this.forward.copy(this.robot.heading).applyAxisAngle(this.robot.dir, this.offset);
    this.zoom = this.level;
  }

  setLevel(level: ZoomLevel): void {
    this.level = ZOOM_LEVELS.indexOf(level);
  }

  get levelName(): ZoomLevel {
    return ZOOM_LEVELS[this.level] as ZoomLevel;
  }

  rotate(radians: number): void {
    this.offset += radians;
  }

  /** @param turn yaw input from -1 to 1 */
  update(dt: number, turn: number, zoomSteps: number): void {
    this.level = Math.min(2, Math.max(0, this.level + Math.sign(zoomSteps)));
    this.zoom += (this.level - this.zoom) * Math.min(1, dt * 4);

    const up = this.robot.dir;
    this.rotate(turn * YAW_SPEED * dt);
    // swing round behind the robot, lagging a little so turns feel smooth
    const target = _t.copy(this.robot.heading).applyAxisAngle(up, this.offset);
    this.forward.addScaledVector(up, -this.forward.dot(up)).normalize();
    const angle = Math.atan2(_c.crossVectors(this.forward, target).dot(up), this.forward.dot(target));
    this.forward.applyAxisAngle(up, angle * Math.min(1, dt * FOLLOW_RATE));

    const surfaceCam = this.surfaceView(_a, _b);
    const pos = surfaceCam.pos;
    const look = surfaceCam.look;
    const camUp = _u.copy(up);

    if (this.zoom > 1) {
      const s = smoothstep(0, 1, this.zoom - 1);
      const planetPos = _p
        .copy(up)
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

  /** the camera's height above the ground, for fading the atmosphere */
  get altitude(): number {
    return this.camera.position.length() - this.planetRadius;
  }

  private surfaceView(pos: Vector3, look: Vector3): { pos: Vector3; look: Vector3 } {
    const t = Math.min(1, this.zoom);
    const f = lerpFraming(CLOSE, WALK, smoothstep(0, 1, t));
    const up = this.robot.dir;
    const base = this.robot.position;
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
