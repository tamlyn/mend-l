import { Vector3, type BufferGeometry } from 'three';
import { Role, plantGeometry, shapeKey, shapeOf } from '../render/plantMesh';
import { plantColors } from '../render/plants';
import type { Traits } from '../sim/genome';

/** width and height of a portrait, in pixels; drawn larger than it's shown so it stays crisp */
const SIZE = 144;
/** how far the plant is turned, and looked down on, in radians */
const TURN = 0.5;
const TILT = 0.28;
/** the share of the picture the shortest plant fills; the tallest fills it all */
const SHORTEST = 0.6;
const LIGHT = new Vector3(-0.45, 0.75, 0.5).normalize();

const drawn = new Map<string, string>();

interface Face {
  points: number[];
  depth: number;
  color: string;
}

/**
 * A little picture of a plant in flower, for the HUD and the lab, so plants
 * can be told apart at a glance. It's drawn triangle by triangle from the
 * plant's own mesh, on a 2D canvas, so it needs no render pass.
 *
 * @returns an image, whose drawing is shared between plants that look alike
 */
export function portrait(traits: Traits, className = 'portrait'): HTMLImageElement {
  const { foliage, accent, petal } = plantColors(traits);
  const key = [shapeKey(shapeOf(traits)), foliage.getHexString(), accent.getHexString(), petal.getHexString()].join();
  let url = drawn.get(key);
  if (!url) drawn.set(key, (url = draw(traits)));
  const img = document.createElement('img');
  img.className = className;
  img.src = url;
  img.alt = '';
  img.draggable = false;
  return img;
}

function draw(traits: Traits): string {
  const { foliage, accent, petal } = plantColors(traits);
  const grey = foliage.clone().offsetHSL(0, -0.2, -0.22);
  const colors = { [Role.Stem]: grey, [Role.Foliage]: foliage, [Role.Accent]: accent, [Role.Petal]: petal };
  const { body, flowers } = plantGeometry(traits);
  const faces: Face[] = [];
  let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity];

  const collect = (geo: BufferGeometry): void => {
    const pos = geo.getAttribute('position');
    const part = geo.getAttribute('part');
    const windows = geo.getAttribute('windows01');
    if (!pos) return;
    for (let i = 0; i < pos.count; i += 3) {
      // parts that shrink away as the plant grows, such as the seed
      if (windows.getY(i) < windows.getX(i)) continue;
      const corners = [_a, _b, _c].map((v, k) => v.fromBufferAttribute(pos, i + k).applyAxisAngle(_y, TURN).applyAxisAngle(_x, TILT));
      _n.subVectors(_b, _a).cross(_d.subVectors(_c, _a)).normalize();
      if (_n.z < 0) _n.negate();
      const points = corners.flatMap((v) => [v.x, -v.y]);
      for (let k = 0; k < 6; k += 2) {
        left = Math.min(left, points[k]!);
        right = Math.max(right, points[k]!);
        top = Math.min(top, points[k + 1]!);
        bottom = Math.max(bottom, points[k + 1]!);
      }
      const lit = (0.62 + 0.6 * Math.max(0, _n.dot(LIGHT))) * part.getY(i);
      const { r, g, b } = colors[part.getX(i) as Role].clone().multiplyScalar(lit).convertLinearToSRGB();
      const channel = (v: number): number => Math.round(Math.min(1, v) * 255);
      faces.push({ points, depth: _a.z + _b.z + _c.z, color: `rgb(${channel(r)} ${channel(g)} ${channel(b)})` });
    }
  };
  collect(body);
  collect(flowers);

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  const scale = ((SIZE - 4) / Math.max(right - left, bottom - top)) * (SHORTEST + (1 - SHORTEST) * traits.height);
  ctx.setTransform(scale, 0, 0, scale, SIZE / 2 - ((left + right) / 2) * scale, SIZE - 2 - bottom * scale);
  ctx.lineWidth = 0.8 / scale;
  ctx.lineJoin = 'round';
  for (const { points: p, color } of faces.sort((a, b) => a.depth - b.depth)) {
    ctx.fillStyle = ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(p[0]!, p[1]!);
    ctx.lineTo(p[2]!, p[3]!);
    ctx.lineTo(p[4]!, p[5]!);
    ctx.closePath();
    ctx.fill();
    // closes the hairline gaps between neighbouring faces
    ctx.stroke();
  }
  return canvas.toDataURL();
}

const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();
const _d = new Vector3();
const _n = new Vector3();
const _x = new Vector3(1, 0, 0);
const _y = new Vector3(0, 1, 0);
