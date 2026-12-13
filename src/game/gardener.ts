import { Color, Raycaster, Sphere, Vector2, Vector3, type Camera } from 'three';
import type { Input } from '../core/input';
import { CursorRing, GrowBeam, grownFraction, plantCenter } from '../render/gardenView';
import { plantColors } from '../render/plants';
import { footprintOf, type Garden, type Plant } from '../sim/garden';
import type { Payload } from '../sim/pods';
import type { Ecosystem } from '../sim/ecosystem';
import type { Seed, SeedLibrary } from '../sim/library';
import type { Planet } from '../sim/planet';
import type { Taxonomy } from '../sim/species';
import type { Hud, ScanInfo } from '../ui/hud';
import { SHOWN_TRAITS, leafColor, petalColor } from '../ui/traits';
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
/** kinds of pollen the canister holds at once */
export const CANISTER = 4;
/** seconds the scanner takes to read a plant's genome */
const SCAN_TIME = 2.5;
/** how high the middle of the lab is above the ground, and how far round it the pointer counts as on it, in metres */
const LAB_CENTER = 1.2;
const LAB_SIZE = 2.8;

const VALID = new Color('#8ff0c8');
const INVALID = new Color('#ff8a8a');
const HARVEST = new Color('#f6d27a');
const POLLEN = new Color('#ffb8e8');
const SCAN = new Color('#8ffff0');
const NEUTRAL = new Color('#ffffff');

interface Target {
  point: Vector3;
  plant: Plant | null;
  lab: boolean;
}

/**
 * Turns pointing and clicking into gardening: planting the selected seed,
 * harvesting plants gone to seed, beaming energy into plants and, once the
 * lab is found, scanning plants' genomes, collecting pollen and taking it to
 * the lab to cross.
 */
export class Gardener {
  energy = 60;
  selected: number | null = null;
  readonly cursor = new CursorRing();
  readonly beam = new GrowBeam();
  /** what the player has done so far this session, which the tutorial watches */
  readonly tally = { planted: 0, beamed: 0, harvested: 0, gathered: 0, scanned: 0, crossed: 0, collected: 0 };
  /** the pollen in the canister, oldest first */
  readonly pollen: Seed[] = [];
  onOpenLab: () => void = () => {};
  private readonly raycaster = new Raycaster();
  private readonly lab: Sphere;
  /** the plant the scanner is reading, and for how long it has been */
  private scanning: { plant: Plant; time: number } | null = null;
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
    const { dir, radius } = eco.planet.basin.lab;
    this.lab = new Sphere(eco.planet.surfacePoint(dir).addScaledVector(dir, LAB_CENTER), Math.max(radius, LAB_SIZE));
  }

  /** whether the robot is close enough to the lab to use its bench */
  get atLab(): boolean {
    return this.lab.center.distanceTo(this.robot.position) < this.lab.radius + REACH;
  }

  /** what the lab can do, and the robot with it, once it's been found */
  private get labFound(): boolean {
    return this.eco.chapter >= 2;
  }

  /** plants a seed on one of the lab's beds to be dusted with pollen from the canister, using both up */
  cross(seed: Seed, pollen: Seed): boolean {
    if (!this.eco.lab.cross(seed, pollen)) return false;
    this.pollen.splice(this.pollen.indexOf(pollen), 1);
    this.tally.crossed++;
    return true;
  }

  /** takes a ripe bed's hybrid seeds */
  collect(bed: number): Seed[] {
    const seeds = this.eco.lab.collect(bed);
    if (seeds.length) this.tally.harvested++;
    return seeds;
  }

  /** stops pointing at anything, while the player's attention is on a screen */
  idle(): void {
    this.scanning = null;
    this.cursor.hide();
    this.beam.hide();
    this.robot.lookTarget = null;
    this.hud.setHint(null);
    this.hud.setScan(null);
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

    if (!target?.plant) this.scanning = null;
    if (target?.lab) {
      hint = this.aimAtLab(input);
    } else if (target?.plant) {
      hint = this.aimAtPlant(target.plant, input, dt);
    } else if (target) {
      hint = this.aimAtGround(target.point, input);
    }

    this.hud.setHint(hint);
    this.hud.setPollen(this.pollen.map((p) => ({ name: this.nameOf(p.species), color: petalColor(p.genome) })));
    const newest = this.pollen.at(-1);
    this.robot.setCanister(newest ? plantColors(newest.genome).petal : null);
    this.hud.setEnergy(this.energy / MAX_ENERGY);
    this.hud.setScan(target?.plant ? this.scanOf(target.plant) : null);
  }

  private aimAtLab(input: Input): string {
    const { dir, radius } = this.planet.basin.lab;
    const reachable = this.atLab;
    this.cursor.show(this.planet.surfacePoint(dir, _g), dir, radius + 0.6, SCAN, reachable ? 0.9 : 0.35);
    if (!reachable) return 'Too far away';
    if (input.pressed('Mouse0')) this.onOpenLab();
    return 'Click to open the lab';
  }

  private aimAtPlant(p: Plant, input: Input, dt: number): string | null {
    const reachable = p.position.distanceTo(this.robot.position) < REACH;
    const harvestable = this.harvestable(p);
    const gatherable = this.gatherable(p);
    const radius = Math.max(0.5, p.footprint * grownFraction(p.growth));
    const scanning = this.scan(p, reachable && input.held('KeyF'), dt);
    const color = scanning !== null ? SCAN : harvestable ? HARVEST : gatherable ? POLLEN : NEUTRAL;
    this.cursor.show(p.position, p.dir, radius, color, reachable ? 0.9 : 0.35);
    if (!reachable) return 'Too far away';
    if (scanning !== null) return `Scanning… ${Math.floor(scanning * 100)}%`;

    if (harvestable && input.pressed('Mouse0')) {
      this.harvest(p);
      return null;
    }
    if (gatherable && input.pressed('Mouse0')) {
      this.gather(p);
      return null;
    }

    if (input.held('Mouse2') && this.spend(BEAM_COST * dt)) {
      p.boost = BEAM_BOOST;
      this.tally.beamed += dt;
      this.beam.show(this.robot.headPosition(_a), plantCenter(p, _b), dt);
    }
    if (harvestable) return `Click to harvest ${p.seeds} seed${p.seeds === 1 ? '' : 's'}`;
    if (gatherable) return this.carrying(p) ? 'Carrying its pollen' : 'Click to collect pollen';
    if (this.labFound && !this.eco.lab.isScanned(p.genome)) return 'Hold F to scan its genome';
    return this.exhausted ? 'Out of energy' : 'Hold right mouse to grow';
  }

  /**
   * Reads a plant's genome while F is held on it, into the lab's bank.
   * @returns how far through it is, or null when not scanning
   */
  private scan(p: Plant, holding: boolean, dt: number): number | null {
    if (!holding || !this.labFound || this.eco.lab.isScanned(p.genome)) {
      this.scanning = null;
      return null;
    }
    if (this.scanning?.plant !== p) this.scanning = { plant: p, time: 0 };
    this.scanning.time += dt;
    if (this.scanning.time < SCAN_TIME) return this.scanning.time / SCAN_TIME;
    this.eco.lab.scan({ species: p.species, genome: p.genome });
    this.scanning = null;
    this.tally.scanned++;
    this.hud.toast(`Scanned a ${this.nameOf(p.species)} genome`);
    return null;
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

  /** puts a flower's pollen in the canister, which loses its oldest when it's full */
  private gather(p: Plant): void {
    if (this.carrying(p)) return;
    this.pollen.push({ species: p.species, genome: p.genome });
    this.tally.gathered++;
    const dropped = this.pollen.length > CANISTER ? this.pollen.shift() : undefined;
    const name = this.nameOf(p.species);
    this.hud.toast(dropped ? `Collected ${name} pollen, tipping out the ${this.nameOf(dropped.species)}` : `Collected ${name} pollen`);
  }

  private carrying(p: Plant): boolean {
    return this.pollen.some((s) => s.genome === p.genome);
  }

  private harvestable(p: Plant): boolean {
    return p.phase === 'seeding' && p.seeds > 0;
  }

  /** whether the robot can collect pollen here, which needs the lab to cross it */
  private gatherable(p: Plant): boolean {
    return p.phase === 'flowering' && this.labFound;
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
  private pick(ndc: { x: number; y: number }): Target | null {
    this.raycaster.setFromCamera(_ndc.set(ndc.x, ndc.y), this.camera);
    const ray = this.raycaster.ray;
    const ground = this.planet.raycast(ray.origin, ray.direction, _g);
    const groundDist = ground ? ground.distanceTo(ray.origin) : Infinity;
    const lab = this.labFound ? ray.intersectSphere(this.lab, _l) : null;
    if (lab && lab.distanceTo(ray.origin) < groundDist) return { point: lab, plant: null, lab: true };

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
      const actionable = this.harvestable(p) || this.gatherable(p);
      const score = (Math.sqrt(d2) / r) * (actionable ? ACTIONABLE_BIAS : 1);
      if (score < bestScore) {
        best = p;
        bestScore = score;
      }
    }
    if (best) return { point: plantCenter(best, _h), plant: best, lab: false };
    return ground ? { point: ground, plant: null, lab: false } : null;
  }

  private updateHotbar(input: Input): void {
    const stocked = this.library.stocked;
    for (let i = 0; i < 9; i++) {
      const s = stocked[i];
      if (s && input.pressed(`Digit${i + 1}`)) this.selected = s.id;
    }
    if (this.selected === null || this.library.count(this.selected) === 0) this.selected = stocked[0]?.id ?? null;
    this.hud.setHotbar(
      stocked.map((s) => ({ id: s.id, name: s.name, count: this.library.count(s.id), color: leafColor(s.genome) })),
      this.selected,
    );
  }

  /** what's known about a plant: just its name and how it's doing, until its genome is scanned */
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
    const scanned = this.labFound && this.eco.lab.isScanned(g);
    return {
      name: this.nameOf(p.species),
      status,
      traits: scanned ? SHOWN_TRAITS.map((c) => [c.label, g[c.trait], c.text(g)]) : [],
    };
  }
}

const _ndc = new Vector2();
const _a = new Vector3();
const _b = new Vector3();
const _d = new Vector3();
const _e = new Vector3();
const _g = new Vector3();
const _h = new Vector3();
const _l = new Vector3();
const _n = new Vector3();
