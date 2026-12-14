/**
 * Plays a whole game headless with a scripted gardener and reports how the
 * planet comes along, for tuning how long climbing out of the basin and
 * rewilding take.
 *
 *   npx tsx tools/balance.ts [--minutes 180] [--seed 1] [--idle] [--every 6] [--save shots/late.json]
 *
 * The bot does one thing every few seconds, roughly an attentive player's
 * pace once walking is counted. It never uses the grow beam. In the basin it
 * fetches landed pods, harvests seed heads and plants its way up the
 * landslide, only ever going as far up as the treads can climb. Once out, it
 * fetches pods, plants seeds where the garden is thinnest (rarest species
 * first), harvests seed heads, and takes pollen from a flower back to the lab
 * to grow a seed of another species with it, collecting whatever has ripened
 * on the lab's beds while it's there. --idle plants the starter seeds on the basin floor and then leaves
 * the planet alone. --save writes the end state as a game save, which
 * `tools/shoot.ts --load` can open in the browser.
 */
import { writeFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { Rng } from '../src/core/Seed';
import { Ecosystem } from '../src/sim/ecosystem';
import { compatible } from '../src/sim/genome';
import { CONDITIONS } from '../src/sim/climate';
import { struggles, type Plant } from '../src/sim/garden';
import { tangentOf } from '../src/sim/planet';
import { grip } from '../src/sim/traction';
import { SAVE_VERSION, type GameSave } from '../src/game/save';
import { TARGET_SPECIES } from '../src/sim/wildness';

const args = process.argv.slice(2);
const flag = (name: string, fallback: number): number => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? Number(args[i + 1]) : fallback;
};
const minutes = flag('minutes', 180);
const seed = flag('seed', 1);
const every = flag('every', 6);
const idle = args.includes('--idle');
const saveTo = args.includes('--save') ? args[args.indexOf('--save') + 1] : undefined;

const DT = 0.5;
/** a condition this harsh or more counts the ground as harsh in the report */
const HARSH = 0.5;
const WALK = 4;
const REPORT = 5 * 60;

const eco = new Ecosystem(seed);
eco.stockStarter();
const { planet, garden, library, pods } = eco;
const rng = new Rng(seed + 99);
const bot = planet.basin.spawn.clone();
/** how far from the robot it can plant, in metres */
const REACH = 7;
/** seconds until the bot finishes walking to its last job */
let busy = 0;
let actions = 0;

const metres = (a: Vector3, b: Vector3): number => a.distanceTo(b) * planet.radius;
const walkTo = (dir: Vector3): void => {
  busy += metres(bot, dir) / WALK;
  bot.copy(dir);
};

function offset(dir: Vector3, distance: number): Vector3 {
  const t = tangentOf(dir, new Vector3()).applyAxisAngle(dir, rng.range(0, Math.PI * 2));
  return dir.clone().addScaledVector(t, distance / planet.radius).normalize();
}

const { center, slide } = planet.basin;
const across = new Vector3().crossVectors(center, slide);
/** how far up the landslide's centre line the lab is, less its footprint */
const labDistance = planet.basin.lab.dir.angleTo(center) * planet.radius - planet.basin.lab.radius - 1;

/** a point `metres` from the basin's centre up the landslide, `lateral` metres to one side */
function onSlide(metres: number, lateral = 0): Vector3 {
  const a = metres / planet.radius;
  return center.clone().multiplyScalar(Math.cos(a)).addScaledVector(slide, Math.sin(a)).addScaledVector(across, lateral / planet.radius).normalize();
}

/**
 * How far up the landslide the robot can drive, or Infinity if right to the
 * lab. A player can't steer a perfect line, so the bound ground has to be
 * about two metres wide.
 */
function frontier(): number {
  for (let m = 0; m < labDistance; m += 0.5) {
    for (const lateral of [-1, 0, 1]) {
      const dir = onSlide(m, lateral);
      if (planet.grade(dir) > grip(planet, eco.life, dir)) return m;
    }
  }
  return Infinity;
}

/** plants on the least bound ground near the top of where the robot can climb */
function plantOnSlide(edge: number): boolean {
  const stocked = library.stocked;
  if (stocked.length === 0) return false;
  const species = stocked[0]!;
  const genome = library.peek(species.id)!;
  let best: Vector3 | null = null;
  let bestLife = Infinity;
  for (let i = 0; i < 12; i++) {
    const dir = onSlide(edge + rng.range(-2, REACH - 2), rng.range(-1.5, 1.5));
    if (garden.blocked(dir, genome)) continue;
    const life = eco.life.at(dir);
    if (life < bestLife) {
      best = dir;
      bestLife = life;
    }
  }
  if (!best) return false;
  walkTo(onSlide(Math.max(0, edge - 1)));
  garden.plant(library.take(species.id)!, best);
  return true;
}

/** a job in the basin, or once the landslide is bound, the drive out to the lab */
function actInBasin(): void {
  const edge = frontier();
  if (edge === Infinity) {
    walkTo(planet.basin.lab.dir);
    return;
  }
  if (plantOnSlide(edge)) return;
  if (harvestOne()) return;
  plantOne();
}

function plantOne(): boolean {
  const stocked = library.stocked;
  if (stocked.length === 0) return false;
  const counts = census();
  const species = stocked.reduce((a, b) => ((counts.get(a.id) ?? 0) <= (counts.get(b.id) ?? 0) ? a : b));
  const genome = library.peek(species.id)!;
  // the emptiest of a few spots near the garden's edge, preferring where it
  // would thrive; a player can see from the hint how a seed would do
  let best: Vector3 | null = null;
  let bestScore = Infinity;
  for (let i = 0; i < 8; i++) {
    const near = garden.plants.length ? rng.pick(garden.plants).dir : bot;
    const dir = offset(near, rng.range(3, 9));
    if (garden.blocked(dir, genome)) continue;
    const { stress, vigour } = garden.prospects(genome.traits, dir);
    if (struggles(stress)) continue;
    let crowd = 0;
    for (const _ of garden.near(planet.surfacePoint(dir), 6)) crowd++;
    const score = crowd - (vigour - 1) * 20;
    if (score < bestScore) {
      best = dir;
      bestScore = score;
    }
  }
  if (!best) return false;
  walkTo(best);
  garden.plant(library.take(species.id)!, best);
  return true;
}

/** plants per species */
function census(): Map<number, number> {
  const counts = new Map<number, number>();
  for (const p of garden.plants) counts.set(p.species, (counts.get(p.species) ?? 0) + 1);
  return counts;
}

/** the nearest seed heads, or the rarest species' when diversity is lagging */
function harvestOne(): boolean {
  const ready = garden.plants.filter((p) => p.phase === 'seeding' && p.seeds > 0);
  if (ready.length === 0) return false;
  const counts = census();
  const rare = eco.wildness.diversity < 1;
  const cost = (p: Plant): number => (rare ? (counts.get(p.species) ?? 0) * 10 : 0) + metres(p.dir, bot);
  const p = ready.reduce((a, b) => (cost(a) < cost(b) ? a : b));
  walkTo(p.dir);
  for (const s of garden.harvest(p)) library.add(s);
  return true;
}

function crossOne(): boolean {
  const flowers = garden.plants.filter((p) => p.phase === 'flowering');
  for (let i = 0; i < 10 && flowers.length; i++) {
    const flower = rng.pick(flowers);
    const pollen = { species: flower.species, genome: flower.genome };
    const species = library.stocked.find((s) => s.id !== flower.species && compatible(library.peek(s.id)!, flower.genome));
    if (!species) continue;
    walkTo(flower.dir);
    walkTo(planet.basin.lab.dir);
    eco.lab.beds.forEach((_, i) => eco.lab.collect(i));
    eco.lab.cross({ species: species.id, genome: library.peek(species.id)! }, pollen);
    return true;
  }
  return false;
}

function act(): void {
  const landed = pods.pods.find((c) => pods.landed(c));
  if (landed) {
    walkTo(landed.dir);
    for (const c of pods.collect(landed.target, 3)) eco.unpack(c.payload);
    return;
  }
  if (eco.chapter === 1) return actInBasin();
  actions++;
  // a mix of jobs, leaning towards whichever bar in the readout lags, as a
  // player would; falls through when a job has nothing to do
  const w = eco.wildness;
  const jobs = w.diversity < w.coverage ? [harvestOne, plantOne, crossOne, plantOne] : [plantOne, plantOne, harvestOne, crossOne];
  const first = actions % jobs.length;
  for (let k = 0; k < jobs.length; k++) if (jobs[(first + k) % jobs.length]!()) return;
}

if (idle) for (let i = 0; i < 5; i++) plantOne();
let climbed: number | null = null;

const started = performance.now();
let won: number | null = null;
console.log(' time  plants  species  eff  cover  diver  moths  hoppers  fauna  score');
let elapsed = 0;
for (let t = 0; t <= minutes * 60; t += DT) {
  elapsed = t;
  eco.update(DT, bot);
  busy -= DT;
  if (!idle && busy <= 0) {
    busy = every;
    act();
  }
  const w = eco.wildness;
  if (won === null && w.score >= 1) won = t;
  if (climbed === null && eco.chapter > 1) {
    climbed = t;
    console.log(`climbed out of the basin after ${(t / 60).toFixed(1)} min`);
  }
  if (t % REPORT === 0 || (won === t)) {
    const present = new Set(garden.plants.map((p) => p.species)).size;
    const eff = 1 + w.diversity * (TARGET_SPECIES - 1);
    console.log(
      [
        `${String(Math.round(t / 60)).padStart(4)}m`,
        String(garden.plants.length).padStart(7),
        String(present).padStart(8),
        eff.toFixed(1).padStart(4),
        `${(eco.life.coverage * 100).toFixed(1)}%`.padStart(6),
        w.diversity.toFixed(2).padStart(6),
        String(eco.fauna.moths.length).padStart(6),
        String(eco.fauna.hoppers.length).padStart(8),
        w.fauna.toFixed(2).padStart(6),
        `${Math.round(w.score * 100)}%`.padStart(6),
      ].join(' '),
    );
  }
  if (won !== null) break;
}
if (climbed === null) console.log(`still in the basin after ${minutes} min`);
console.log(won === null ? `not rewilded after ${minutes} min` : `rewilded after ${(won / 60).toFixed(0)} min`);
console.log(`moths pollinated ${eco.fauna.pollinated}, hoppers sowed ${eco.fauna.sown}, ${garden.deaths} plants died`);
const harsh = garden.plants.filter((p) => CONDITIONS.some((c) => eco.climate.at(p.dir)[c] >= HARSH));
const hardy = harsh.filter((p) => !struggles(p.stress)).length;
console.log(`${harsh.length} plants on harsh ground, of which ${hardy} cope; ${garden.plants.filter((p) => struggles(p.stress)).length} struggling anywhere`);
console.log(`(${((performance.now() - started) / 1000).toFixed(1)} s)`);
console.log('\nPlants per species');
for (const [id, n] of [...census()].sort((a, b) => b[1] - a[1])) {
  const s = eco.taxonomy.species[id]!;
  const g = s.genome.traits;
  const traits = `growth ${g.growthRate.toFixed(2)}  spread ${g.spread.toFixed(2)}  seeds ${g.seedCount.toFixed(2)}`;
  console.log(`${String(n).padStart(5)}  ${s.name.padEnd(26)} ${traits}`);
}

if (saveTo) {
  const heading = tangentOf(bot, new Vector3());
  const save: GameSave = { version: SAVE_VERSION, played: elapsed, won: false, energy: 1, pollen: [], timeOfDay: 0.4, robot: { dir: bot.toArray(), heading: heading.toArray() }, eco: eco.save() };
  writeFileSync(saveTo, JSON.stringify(save));
  console.log(`saved to ${saveTo}`);
}
