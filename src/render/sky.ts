import {
  AdditiveBlending,
  AmbientLight,
  BackSide,
  Color,
  DirectionalLight,
  Fog,
  Matrix3,
  Mesh,
  SphereGeometry,
  Vector3,
  type Scene,
} from 'three';
import { MeshBasicNodeMaterial, type Node } from 'three/webgpu';
import {
  abs,
  cameraPosition,
  clamp,
  dot,
  float,
  floor,
  fract,
  length,
  max,
  mix,
  normalize,
  normalWorld,
  positionWorld,
  pow,
  sin,
  smoothstep,
  uniform,
  vec3,
} from 'three/tsl';
import { sunDirection, sunElevationHere } from './world';
import { smoothstep as smooth } from '../sim/planet';

interface Palette {
  zenith: Color;
  horizon: Color;
  sun: Color;
  sunIntensity: number;
  ambientSky: Color;
  ambientGround: Color;
  ambientIntensity: number;
  stars: number;
}

/** keyed by the sun's elevation (sine of its angle above the local horizon) */
const KEYS: [number, Palette][] = [
  [-0.35, palette('#0c0a20', '#2c2050', '#000000', 0, '#8a7ad8', '#4a3a70', 2.2, 1)],
  [-0.08, palette('#1c1440', '#5a3a6a', '#ff7a50', 0, '#8a72c8', '#4a3660', 1.9, 0.7)],
  [0.04, palette('#3e2c6e', '#d0807a', '#ff9a62', 1.8, '#9a7ab8', '#6a4858', 1.4, 0.15)],
  [0.3, palette('#7c66a0', '#d6a6a2', '#ffd9b0', 2.6, '#b8a8d8', '#8a6a68', 1.5, 0)],
  [1, palette('#7a6aa8', '#ccaab0', '#fff0dc', 3, '#c0b4e0', '#907870', 1.5, 0)],
];

function palette(
  zenith: string,
  horizon: string,
  sun: string,
  sunIntensity: number,
  ambientSky: string,
  ambientGround: string,
  ambientIntensity: number,
  stars: number,
): Palette {
  return {
    zenith: new Color(zenith),
    horizon: new Color(horizon),
    sun: new Color(sun),
    sunIntensity,
    ambientSky: new Color(ambientSky),
    ambientGround: new Color(ambientGround),
    ambientIntensity,
    stars,
  };
}

function paletteAt(elevation: number, out: Palette): Palette {
  let i = 0;
  while (i < KEYS.length - 2 && elevation > (KEYS[i + 1] as [number, Palette])[0]) i++;
  const [e0, a] = KEYS[i] as [number, Palette];
  const [e1, b] = KEYS[i + 1] as [number, Palette];
  const t = Math.min(1, Math.max(0, (elevation - e0) / (e1 - e0)));
  out.zenith.lerpColors(a.zenith, b.zenith, t);
  out.horizon.lerpColors(a.horizon, b.horizon, t);
  out.sun.lerpColors(a.sun, b.sun, t);
  out.sunIntensity = a.sunIntensity + (b.sunIntensity - a.sunIntensity) * t;
  out.ambientSky.lerpColors(a.ambientSky, b.ambientSky, t);
  out.ambientGround.lerpColors(a.ambientGround, b.ambientGround, t);
  out.ambientIntensity = a.ambientIntensity + (b.ambientIntensity - a.ambientIntensity) * t;
  out.stars = a.stars + (b.stars - a.stars) * t;
  return out;
}

/** the same piecewise-linear lookup as `paletteAt`, built as a shader node */
function paletteNode(elevation: Node<'float'>, pick: (p: Palette) => Color): Node<'vec3'> {
  const at = (i: number) => {
    const c = pick((KEYS[i] as [number, Palette])[1]);
    return vec3(c.r, c.g, c.b);
  };
  let out: Node<'vec3'> = at(0);
  for (let i = 0; i < KEYS.length - 1; i++) {
    const e0 = (KEYS[i] as [number, Palette])[0];
    const e1 = (KEYS[i + 1] as [number, Palette])[0];
    out = mix(out, at(i + 1), clamp(elevation.sub(e0).div(e1 - e0), 0, 1));
  }
  return out;
}

const SPACE = new Color('#05040c');
/** a full day–night cycle, in seconds */
export const DAY_LENGTH = 7 * 60;
const AXIAL_TILT = 0.3;
const SHADOW_EXTENT = 22;

/**
 * Sky dome, stars, sun, ambient light and fog. The planet spins, but it's
 * simpler to hold the planet still and swing the sun and stars around it.
 *
 * Lighting is worked out per fragment from that point's own sun elevation, so
 * one side of the planet is in day while the other is in night. The dome and
 * fog are what the camera sees, so they follow the sun's height above the
 * planet's visible edge, which on a planet this small sits well below the
 * camera's horizontal.
 */
export class Sky {
  /** fraction of a day; 0.25 is sunrise and 0.5 is noon at the spawn point */
  timeOfDay = 0.32;
  readonly sunDir = new Vector3();
  readonly fog: Fog;

  private readonly sun = new DirectionalLight();
  private readonly ambient = new AmbientLight();
  private readonly dome: Mesh;
  private readonly halo: Mesh;
  private readonly pal = palette('#000', '#000', '#000', 0, '#000', '#000', 0, 0);
  private readonly camUp = new Vector3();

  private readonly uZenith = uniform(new Color());
  private readonly uHorizon = uniform(new Color());
  private readonly uSunColor = uniform(new Color());
  private readonly uSunDir = uniform(new Vector3());
  private readonly uUp = uniform(new Vector3(0, 1, 0));
  /** sine of how far the planet's edge sits below the camera's horizontal */
  private readonly uHorizonDip = uniform(0);
  private readonly uStars = uniform(0);
  private readonly uSpace = uniform(0);
  private readonly uStarRotation = uniform(new Matrix3());

  constructor(
    scene: Scene,
    private readonly planetRadius: number,
  ) {
    this.fog = new Fog(0x000000, 30, 120);
    scene.fog = this.fog;

    // three's analytic lights use a `colorNode` in place of colour × intensity
    // when one is set; it isn't in the typings
    const elevation = sunElevationHere();
    Object.assign(this.sun, { colorNode: paletteNode(elevation, (p) => p.sun.clone().multiplyScalar(p.sunIntensity)) });
    const skyLight = paletteNode(elevation, (p) => p.ambientSky.clone().multiplyScalar(p.ambientIntensity));
    const groundLight = paletteNode(elevation, (p) => p.ambientGround.clone().multiplyScalar(p.ambientIntensity));
    const upness = dot(normalWorld, normalize(positionWorld)).mul(0.5).add(0.5);
    // from space the night side should read as night
    Object.assign(this.ambient, {
      colorNode: mix(groundLight, skyLight, upness).mul(float(1).sub(this.uSpace.mul(0.75))),
    });

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -SHADOW_EXTENT;
    cam.right = cam.top = SHADOW_EXTENT;
    cam.near = 1;
    cam.far = 160;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.03;
    scene.add(this.sun, this.sun.target, this.ambient);

    this.dome = new Mesh(new SphereGeometry(900, 32, 16), this.domeMaterial());
    this.dome.renderOrder = -1;
    this.dome.frustumCulled = false;
    scene.add(this.dome);

    this.halo = new Mesh(new SphereGeometry(planetRadius * 1.07, 64, 32), this.haloMaterial());
    scene.add(this.halo);
  }

  advance(dt: number): void {
    this.timeOfDay = (this.timeOfDay + dt / DAY_LENGTH) % 1;
  }

  /**
   * @param focus the point the shadows should cover (the robot)
   * @param altitude camera height above the surface, used to fade the
   *   atmosphere out as the camera pulls back into space
   */
  update(focus: Vector3, cameraPos: Vector3, altitude: number): void {
    const a = (this.timeOfDay - 0.5) * Math.PI * 2;
    this.sunDir.set(Math.sin(a), AXIAL_TILT, Math.cos(a)).normalize();
    const camDistance = cameraPos.length();
    this.camUp.copy(cameraPos).divideScalar(camDistance);
    const dip = Math.acos(Math.min(1, this.planetRadius / camDistance));
    const sunAngle = Math.asin(Math.max(-1, Math.min(1, this.camUp.dot(this.sunDir)))) + dip;
    const p = paletteAt(Math.sin(Math.min(sunAngle, Math.PI / 2)), this.pal);
    const space = smooth(25, 120, altitude);

    this.sun.position.copy(focus).addScaledVector(this.sunDir, 80);
    this.sun.target.position.copy(focus);

    this.fog.color.copy(p.horizon).lerp(SPACE, space);
    this.fog.near = 28 + space * 2000;
    this.fog.far = 110 + space * 3000;

    this.uZenith.value.copy(p.zenith);
    this.uHorizon.value.copy(p.horizon);
    this.uSunColor.value.copy(p.sun);
    this.uSunDir.value.copy(this.sunDir);
    sunDirection.value.copy(this.sunDir);
    this.uUp.value.copy(this.camUp);
    this.uHorizonDip.value = Math.sin(dip);
    this.uStars.value = Math.max(p.stars, space);
    this.uSpace.value = space;
    // stars are fixed relative to the sun
    this.uStarRotation.value.set(Math.cos(a), 0, -Math.sin(a), 0, 1, 0, Math.sin(a), 0, Math.cos(a));

    this.dome.position.copy(cameraPos);
    this.halo.visible = space > 0.01;
  }

  private domeMaterial(): MeshBasicNodeMaterial {
    const dir = positionWorld.sub(cameraPosition).normalize();
    const h = dot(dir, this.uUp).add(this.uHorizonDip);
    const sky = mix(this.uHorizon, this.uZenith, pow(max(h, 0), 0.6));
    const below = mix(this.uHorizon, this.uZenith.mul(0.5), smoothstep(0, -0.4, h));
    let color = mix(below, sky, smoothstep(-0.02, 0.02, h));

    const sunDot = max(dot(dir, this.uSunDir), 0);
    const glow = pow(sunDot, 12).mul(0.35).add(smoothstep(0.9993, 0.9996, sunDot).mul(6));
    color = color.add(this.uSunColor.mul(glow).mul(float(1).sub(this.uSpace.mul(0.6))));
    color = mix(color, vec3(0.02, 0.015, 0.045), this.uSpace);

    const starDir = this.uStarRotation.mul(dir);
    const grid = starDir.mul(160);
    const cell = floor(grid);
    const rand = (k: number) => fract(sin(dot(cell, vec3(127.1 + k, 311.7, 74.7 - k))).mul(43758.5453));
    const center = cell.add(vec3(rand(1), rand(2), rand(3)).mul(0.6).add(0.2));
    const d = length(grid.sub(center));
    const isStar = smoothstep(0.975, 0.99, rand(4));
    const twinkle = rand(5).mul(0.7).add(0.3);
    const star = smoothstep(0.14, 0.0, d).mul(isStar).mul(twinkle).mul(this.uStars).mul(2.5);
    const tint = mix(vec3(0.75, 0.8, 1), vec3(1, 0.85, 0.95), rand(6));
    color = color.add(tint.mul(star));

    const mat = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false });
    mat.colorNode = color;
    return mat;
  }

  private haloMaterial(): MeshBasicNodeMaterial {
    const view = cameraPosition.sub(positionWorld).normalize();
    // back faces only, so the planet hides everything inside its own outline
    const facing = float(1).sub(abs(dot(normalWorld, view)));
    const rim = smoothstep(0.55, 0.7, facing).mul(smoothstep(1, 0.7, facing));
    // normals point inwards on back faces
    const lit = smoothstep(-0.3, 0.4, dot(normalWorld.negate(), this.uSunDir));
    const mat = new MeshBasicNodeMaterial({
      side: BackSide,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    mat.colorNode = mix(vec3(0.25, 0.2, 0.55), vec3(0.85, 0.55, 0.7), lit).mul(rim).mul(this.uSpace).mul(0.9);
    return mat;
  }
}
