import { Color, Raycaster, Vector2, Vector3, type Camera } from 'three';
import type { Input } from '../core/input';
import { CursorRing, GrowBeam, grownFraction, plantCenter } from '../render/gardenView';
import { plantColors } from '../render/plants';
import { footprintOf, spreadRadius, type Garden, type Plant } from '../sim/garden';
import { heightFromTrait, type Genome } from '../sim/genome';
import type { Payload } from '../sim/pods';
import type { Ecosystem } from '../sim/ecosystem';
import type { SeedLibrary } from '../sim/library';
import type { Planet } from '../sim/planet';
import type { Taxonomy } from '../sim/species';
import type { Hud, ScanInfo } from '../ui/hud';
import type { Robot } from './robot';

/** how far from the robot it can plant, harvest or beam, in metres */
const REACH = 7;
const MAX_ENERGY = 100;
const BEAM_COST = 6;
/** energy per second the rocket boosters burn */
const BOOST_COST = 10;
/** passive recharge, so you're never stuck waiting */
const TRICKLE = 0.15;
/**
 * energy needed before an empty bar can be used again, so the trickle
 * doesn't keep the boosters and beam running indefinitely
 */
const RECOVERED = 10;
/** how much faster a beamed plant lives; a full bar takes most plants from seed to seed */
export const BEAM_BOOST = 40;

/** how much more readily the pointer picks a plant ready to harvest or pollinate */
const ACTIONABLE_BIAS = 0.5;

const VALID = new Color('#8ff0c8');
const INVALID = new Color('#ff8a8a');
const HARVEST = new Color('#f6d27a');
const POLLEN = new Color('#ffb8e8');
const NEUTRAL = new Color('#ffffff');

interface Pollen {
  genome: Genome;
  species: number;
  from: Plant;
}

/**
 * Turns pointing and clicking into gardening: planting the selected seed,
 * harvesting plants gone to seed, carrying pollen between flowers and
 * beaming energy into plants.
 */
export class Gardener {
  energy = 60;
  selected: number | null = null;
  readonly cursor = new CursorRing();
  readonly beam = new GrowBeam();
  /** what the player has done so far this session, which the tutorial watches */
  readonly tally = { planted: 0, beamed: 0, harvested: 0, dusted: 0, collected: 0 };
  private readonly raycaster = new Raycaster();
  private pollen: Pollen | null = null;
  /** ran dry and hasn't yet recharged to RECOVERED */
  private depleted = false;
  /** species already announced */
  private known: number;

  private readonly planet: Planet;
  private readonly garden: Garden;
  private readonly library: SeedLibrary;
  private readonly taxonomy: Taxonomy;

  constructor(
    private readonly eco: Ecosystem,
    private readonly robot: Robot,
    private readonly camera: Camera,
    private readonly hud: Hud,
  ) {
    this.planet = eco.planet;
    this.garden = eco.garden;
    this.library = eco.library;
    this.taxonomy = eco.taxonomy;
    hud.onSelect = (id) => (this.selected = id);
    this.known = eco.taxonomy.species.length;
  }

  /** burns energy for the rocket boosters; false when there's none left */
  boost(dt: number): boolean {
    return this.spend(BOOST_COST * dt);
  }

  private get exhausted(): boolean {
    return this.depleted && this.energy < RECOVERED;
  }

  private spend(amount: number): boolean {
    if (this.exhausted) return false;
    this.energy = Math.max(0, this.energy - amount);
    this.depleted = this.energy === 0;
    return true;
  }

  /** unpack a pod's cargo */
  receive(payload: Payload): void {
    this.tally.collected++;
    if (payload.kind === 'energy') {
      this.energy = Math.min(MAX_ENERGY, this.energy + payload.amount);
      this.hud.toast(`+${payload.amount} energy`);
      return;
    }
    const species = this.eco.unpack(payload);
    this.hud.toast(`+${payload.count} ${species?.name} seeds`);
  }

  update(dt: number, input: Input): void {
    this.energy = Math.min(MAX_ENERGY, this.energy + TRICKLE * dt);
    for (; this.known < this.taxonomy.species.length; this.known++) {
      this.hud.toast(`New species: ${this.taxonomy.species[this.known]?.name}!`);
    }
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
    this.hud.setPollen(this.pollen && { name: this.nameOf(this.pollen.species), color: petal(this.pollen.genome) });
    this.robot.setCanister(this.pollen && plantColors(this.pollen.genome).petal);
    this.hud.setEnergy(this.energy / MAX_ENERGY);
    this.hud.setScan(target?.plant ? this.scanOf(target.plant) : null);
  }

  private aimAtPlant(p: Plant, input: Input, dt: number): string | null {
    const reachable = p.position.distanceTo(this.robot.position) < REACH;
    const harvestable = this.harvestable(p);
    const dustable = this.dustable(p);
    const radius = Math.max(0.5, p.footprint * grownFraction(p.growth));
    const color = harvestable ? HARVEST : dustable ? POLLEN : NEUTRAL;
    this.cursor.show(p.position, p.dir, radius, color, reachable ? 0.9 : 0.35);
    if (!reachable) return 'Too far away';

    if (harvestable && input.pressed('Mouse0')) {
      this.harvest(p);
      return null;
    }
    const pollenHint = dustable ? this.dust(p, input) : null;

    if (input.held('Mouse2') && this.spend(BEAM_COST * dt)) {
      p.boost = BEAM_BOOST;
      this.tally.beamed += dt;
      this.beam.show(this.robot.headPosition(_a), plantCenter(p, _b), dt);
    }
    if (harvestable) return `Click to harvest ${p.seeds} seed${p.seeds === 1 ? '' : 's'}`;
    if (pollenHint) return pollenHint;
    return this.exhausted ? 'Out of energy' : 'Hold right mouse to grow';
  }

  private harvest(p: Plant): void {
    const counts = new Map<number, number>();
    const seeds = this.garden.harvest(p);
    this.tally.harvested++;
    for (const s of seeds) {
      this.library.add(s);
      counts.set(s.species, (counts.get(s.species) ?? 0) + 1);
    }
    const parts = [...counts].map(([id, n]) => `${n} ${this.nameOf(id)}`);
    this.hud.toast(`+${parts.join(', +')} seed${seeds.length === 1 ? '' : 's'}`);
    this.selected ??= seeds[0]?.species ?? null;
  }

  /**
   * Clicking a flower either collects its pollen or, if carrying pollen
   * that can cross with it, fertilises it. Any click does something.
   */
  private dust(p: Plant, input: Input): string {
    const click = input.pressed('Mouse0');
    const carried = this.pollen;
    if (carried && carried.from !== p) {
      const problem = this.garden.unpollinatable(p, carried.genome);
      if (!problem) {
        if (!click) return `Click to dust with ${this.nameOf(carried.species)} pollen`;
        this.garden.pollinate(p, carried.genome);
        this.pollen = null;
        this.tally.dusted++;
        this.hud.toast(carried.species === p.species ? 'Pollinated' : 'Cross-pollinated! Its seeds will be hybrids');
        return '';
      }
      if (!click) return `${problem} · click to take its pollen instead`;
    } else if (!click) {
      if (carried) return 'Carrying pollen from this flower';
      return p.pollen ? 'Pollinated · click to collect pollen' : 'Click to collect pollen';
    }
    if (carried?.from === p) return 'Carrying pollen from this flower';
    this.pollen = { genome: p.genome, species: p.species, from: p };
    this.hud.toast(`Collected ${this.nameOf(p.species)} pollen`);
    return '';
  }

  private harvestable(p: Plant): boolean {
    return p.phase === 'seeding' && p.seeds > 0;
  }

  /** whether the robot can take or give pollen here; crossing by hand needs the lab */
  private dustable(p: Plant): boolean {
    return p.phase === 'flowering' && this.eco.chapter >= 2;
  }

  private nameOf(species: number): string {
    return this.taxonomy.species[species]?.name ?? 'Unknown';
  }

  private aimAtGround(point: Vector3, input: Input): string | null {
    const dir = _d.copy(point).normalize();
    const normal = this.planet.surfaceNormal(dir, _n);
    const selected = this.selected;
    const seed = selected === null ? undefined : this.library.peek(selected);
    if (selected === null || !seed) {
      this.cursor.show(point, normal, 0.4, NEUTRAL, 0.3);
      return this.library.stocked.length ? null : 'No seeds. Harvest some from a plant gone to seed';
    }
    const reachable = point.distanceTo(this.robot.position) < REACH;
    const problem = reachable ? this.garden.blocked(dir, seed) : 'Too far away';
    this.cursor.show(point, normal, footprintOf(seed), problem ? INVALID : VALID, problem ? 0.45 : 0.9);
    if (problem) return problem;

    if (input.pressed('Mouse0')) {
      const taken = this.library.take(selected);
      if (taken && this.garden.plant(taken, dir)) this.tally.planted++;
      return null;
    }
    return `Click to plant ${this.nameOf(selected)}`;
  }

  /** the plant or ground point under the pointer */
  private pick(ndc: { x: number; y: number }): { point: Vector3; plant: Plant | null } | null {
    this.raycaster.setFromCamera(_ndc.set(ndc.x, ndc.y), this.camera);
    const ray = this.raycaster.ray;
    const ground = this.planet.raycast(ray.origin, ray.direction, _g);
    const groundDist = ground ? ground.distanceTo(ray.origin) : Infinity;

    // In a dense patch the pointer is over several plants at once. Rather
    // than the front one, take the one it's most nearly centred on, leaning
    // towards plants that a click would do something to.
    let best: Plant | null = null;
    let bestScore = Infinity;
    for (const p of this.garden.plants) {
      if (p.position.distanceToSquared(this.robot.position) > 60 * 60) continue;
      const scale = grownFraction(p.growth);
      const top = _b.copy(p.position).addScaledVector(p.dir, p.height * scale);
      const along = _e;
      const d2 = ray.distanceSqToSegment(p.position, top, along);
      const r = Math.max(0.35, p.footprint * scale);
      if (d2 >= r * r || along.distanceTo(ray.origin) >= groundDist + r) continue;
      const actionable = this.harvestable(p) || this.dustable(p);
      const score = (Math.sqrt(d2) / r) * (actionable ? ACTIONABLE_BIAS : 1);
      if (score < bestScore) {
        best = p;
        bestScore = score;
      }
    }
    if (best) return { point: plantCenter(best, _h), plant: best };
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
      stocked.map((s) => ({ id: s.id, name: s.name, count: this.library.count(s.id), color: swatch(s.genome) })),
      this.selected,
    );
  }

  private scanOf(p: Plant): ScanInfo {
    const g = p.genome;
    const status = {
      growing: `Growing · ${Math.floor(p.growth * 100)}%`,
      resting: 'Mature',
      flowering: p.pollen ? `Flowering · pollinated` : 'Flowering',
      seeding:
        p.seeds > 0
          ? `Gone to seed · ${p.seeds} ${p.pollen ? 'hybrid ' : ''}seed${p.seeds === 1 ? '' : 's'}`
          : 'Mature',
    }[p.phase];
    return {
      name: this.nameOf(p.species),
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

function petal(g: Genome): string {
  return `hsl(${Math.round(g.flowerHue * 360)} 70% 62%)`;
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
