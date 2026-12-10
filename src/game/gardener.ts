import { Color, Raycaster, Vector2, Vector3, type Camera } from 'three';
import type { Input } from '../core/input';
import { CursorRing, GrowBeam, plantCentre, plantScale } from '../render/gardenView';
import { footprintOf, spreadRadius, type Garden, type Plant } from '../sim/garden';
import { heightFromTrait, type Genome } from '../sim/genome';
import type { Payload } from '../sim/comets';
import type { SeedLibrary } from '../sim/library';
import type { Planet } from '../sim/planet';
import type { Hud, ScanInfo } from '../ui/hud';
import type { Robot } from './robot';

/** how far from the robot it can plant, harvest or beam, in metres */
const REACH = 7;
const MAX_ENERGY = 100;
const BEAM_COST = 12;
/** passive recharge, so you're never stuck waiting */
const TRICKLE = 0.15;
/** how much faster a beamed plant lives */
export const BEAM_BOOST = 8;

const VALID = new Color('#8ff0c8');
const INVALID = new Color('#ff8a8a');
const HARVEST = new Color('#f6d27a');
const NEUTRAL = new Color('#ffffff');

/**
 * Turns pointing and clicking into gardening: planting the selected seed,
 * harvesting plants gone to seed and beaming energy into plants.
 */
export class Gardener {
  energy = 60;
  selected: number | null = null;
  readonly cursor = new CursorRing();
  readonly beam = new GrowBeam();
  private readonly raycaster = new Raycaster();

  constructor(
    private readonly planet: Planet,
    private readonly garden: Garden,
    private readonly library: SeedLibrary,
    private readonly robot: Robot,
    private readonly camera: Camera,
    private readonly hud: Hud,
  ) {
    hud.onSelect = (id) => (this.selected = id);
  }

  /** unpack a comet's cargo */
  receive(payload: Payload): void {
    if (payload.kind === 'energy') {
      this.energy = Math.min(MAX_ENERGY, this.energy + payload.amount);
      this.hud.toast(`+${payload.amount} energy`);
      return;
    }
    const species =
      this.library.species.find((s) => s.name === payload.name) ?? this.library.addSpecies(payload.name, payload.genome);
    this.library.add({ species: species.id, genome: payload.genome }, payload.count);
    this.hud.toast(
      payload.discovery ? `New species: ${payload.name}! +${payload.count} seeds` : `+${payload.count} ${payload.name} seeds`,
    );
  }

  update(dt: number, input: Input): void {
    this.energy = Math.min(MAX_ENERGY, this.energy + TRICKLE * dt);
    this.updateHotbar(input);

    const target = input.pointer ? this.pick(input.pointer) : null;
    this.robot.lookTarget = target && target.point.distanceTo(this.robot.position) < REACH * 2 ? target.point : null;
    this.beam.hide();
    this.cursor.hide();
    let hint: string | null = null;

    if (target?.plant) {
      hint = this.aimAtPlant(target.plant, input, dt);
    } else if (target) {
      hint = this.aimAtGround(target.point, input);
    }

    this.hud.setHint(hint);
    this.hud.setEnergy(this.energy / MAX_ENERGY);
    this.hud.setScan(target?.plant ? this.scanOf(target.plant) : null);
  }

  private aimAtPlant(p: Plant, input: Input, dt: number): string | null {
    const reachable = p.position.distanceTo(this.robot.position) < REACH;
    const harvestable = p.phase === 'seeding' && p.seeds > 0;
    const radius = Math.max(0.5, p.footprint * plantScale(p.growth));
    this.cursor.show(p.position, p.dir, radius, harvestable ? HARVEST : NEUTRAL, reachable ? 0.9 : 0.35);
    if (!reachable) return 'Too far away';

    if (harvestable && input.pressed('Mouse0')) {
      const seeds = this.garden.harvest(p);
      for (const s of seeds) this.library.add(s);
      const name = this.library.species[p.species]?.name ?? 'seed';
      this.hud.toast(`+${seeds.length} ${name} seed${seeds.length === 1 ? '' : 's'}`);
      this.selected ??= p.species;
      return null;
    }

    if (input.held('Mouse2') && this.energy > 0) {
      this.energy = Math.max(0, this.energy - BEAM_COST * dt);
      p.boost = BEAM_BOOST;
      this.beam.show(this.robot.headPosition(_a), plantCentre(p, _b), dt);
    }
    if (harvestable) return `Click to harvest ${p.seeds} seed${p.seeds === 1 ? '' : 's'}`;
    return this.energy > 0 ? 'Hold right mouse to grow' : 'Out of energy';
  }

  private aimAtGround(point: Vector3, input: Input): string | null {
    const dir = _d.copy(point).normalize();
    const normal = this.planet.surfaceNormal(dir, _n);
    const seed = this.selected === null ? undefined : this.library.peek(this.selected);
    if (!seed) {
      this.cursor.show(point, normal, 0.4, NEUTRAL, 0.3);
      return this.library.stocked.length ? null : 'No seeds. Harvest some from a plant gone to seed';
    }
    const reachable = point.distanceTo(this.robot.position) < REACH;
    const problem = reachable ? this.garden.blocked(dir, seed) : 'Too far away';
    this.cursor.show(point, normal, footprintOf(seed), problem ? INVALID : VALID, problem ? 0.45 : 0.9);
    if (problem) return problem;

    const name = this.library.species[this.selected as number]?.name ?? '';
    if (input.pressed('Mouse0')) {
      const taken = this.library.take(this.selected as number);
      if (taken) this.garden.plant(taken, dir);
      return null;
    }
    return `Click to plant ${name}`;
  }

  /** the plant or ground point under the pointer */
  private pick(ndc: { x: number; y: number }): { point: Vector3; plant: Plant | null } | null {
    this.raycaster.setFromCamera(_ndc.set(ndc.x, ndc.y), this.camera);
    const ray = this.raycaster.ray;
    const ground = this.planet.raycast(ray.origin, ray.direction, _g);
    const groundDist = ground ? ground.distanceTo(ray.origin) : Infinity;

    let best: Plant | null = null;
    let bestDist = Infinity;
    for (const p of this.garden.plants) {
      if (p.position.distanceToSquared(this.robot.position) > 60 * 60) continue;
      const scale = plantScale(p.growth);
      const top = _b.copy(p.position).addScaledVector(p.dir, p.height * scale);
      const along = _e;
      const d2 = ray.distanceSqToSegment(p.position, top, along);
      const r = Math.max(0.35, p.footprint * scale);
      const t = along.distanceTo(ray.origin);
      if (d2 < r * r && t < groundDist + r && t < bestDist) {
        best = p;
        bestDist = t;
      }
    }
    if (best) return { point: plantCentre(best, _h), plant: best };
    return ground ? { point: ground, plant: null } : null;
  }

  private updateHotbar(input: Input): void {
    const stocked = this.library.stocked;
    for (let i = 0; i < 9; i++) {
      const s = stocked[i];
      if (s && input.pressed(`Digit${i + 1}`)) this.selected = s.id;
    }
    if (this.selected === null || this.library.count(this.selected) === 0) this.selected = stocked[0]?.id ?? null;
    this.hud.setHotbar(
      stocked.map((s) => ({ id: s.id, name: s.name, count: this.library.count(s.id), colour: swatch(s.genome) })),
      this.selected,
    );
  }

  private scanOf(p: Plant): ScanInfo {
    const g = p.genome;
    const status = {
      growing: `Growing · ${Math.floor(p.growth * 100)}%`,
      resting: 'Mature',
      flowering: 'Flowering',
      seeding: p.seeds > 0 ? `Gone to seed · ${p.seeds} seed${p.seeds === 1 ? '' : 's'}` : 'Mature',
    }[p.phase];
    return {
      name: this.library.species[p.species]?.name ?? 'Unknown',
      status,
      traits: [
        ['Height', g.height, `${heightFromTrait(g.height).toFixed(1)} m`],
        ['Growth', g.growthRate, g.growthRate < 0.33 ? 'slow' : g.growthRate < 0.66 ? 'steady' : 'fast'],
        ['Spread', g.spread, `${spreadRadius(g).toFixed(0)} m`],
        ['Seeds', g.seedCount, `${1 + Math.round(g.seedCount * 4)} a time`],
        ['Nectar', g.nectar, `${Math.round(g.nectar * 100)}%`],
        ['Glow', g.glow, `${Math.round(g.glow * 100)}%`],
      ],
    };
  }
}

function swatch(g: Genome): string {
  return `hsl(${Math.round(g.foliageHue * 360)} 42% 50%)`;
}

const _ndc = new Vector2();
const _a = new Vector3();
const _b = new Vector3();
const _d = new Vector3();
const _e = new Vector3();
const _g = new Vector3();
const _h = new Vector3();
const _n = new Vector3();
