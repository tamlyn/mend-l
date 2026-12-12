import { Vector3, type Camera } from 'three';
import { ENERGY_COLOR, SEED_COLOR } from '../render/podView';
import type { Pods } from '../sim/pods';
import type { Marker } from '../ui/hud';

const EDGE = 48;

/**
 * Screen markers for landed pods: a diamond over ones in view and an
 * arrow at the screen edge for the rest.
 */
export function podMarkers(pods: Pods, camera: Camera, robot: Vector3, width: number, height: number): Marker[] {
  const markers: Marker[] = [];
  for (const c of pods.pods) {
    if (!pods.landed(c)) continue;
    _p.copy(c.target).addScaledVector(c.dir, 2).project(camera);
    // behind the camera, projection mirrors the point; flip it back
    const behind = _p.z > 1;
    let x = behind ? -_p.x : _p.x;
    let y = behind ? -_p.y : _p.y;
    const onScreen = !behind && Math.abs(x) < 1 && Math.abs(y) < 1;
    let angle: number | null = null;
    if (!onScreen) {
      const scale = Math.max(Math.abs(x), Math.abs(y), 1e-6);
      x /= scale;
      y /= scale;
      angle = Math.atan2(x, y);
    }
    const px = Math.min(width - EDGE, Math.max(EDGE, ((x + 1) / 2) * width));
    const py = Math.min(height - EDGE, Math.max(EDGE, ((1 - y) / 2) * height));
    const metres = Math.round(c.target.angleTo(robot) * robot.length());
    const what = c.payload.kind === 'seeds' ? 'Seeds' : 'Energy';
    markers.push({
      x: px,
      y: py,
      angle,
      label: `${what} · ${metres} m`,
      color: `#${(c.payload.kind === 'seeds' ? SEED_COLOR : ENERGY_COLOR).getHexString()}`,
    });
  }
  return markers;
}

const _p = new Vector3();
