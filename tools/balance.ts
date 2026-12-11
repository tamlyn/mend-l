/**
 * Plays a whole game headless with a scripted gardener and reports how the
 * planet comes along, for tuning how long rewilding takes.
 *
 *   npx tsx tools/balance.ts [--minutes 180] [--seed 1] [--idle] [--every 6]
 *
 * The bot does one thing every few seconds, roughly an attentive player's
 * pace once walking is counted: fetch landed comets, plant seeds where the
 * garden is thinnest (rarest species first), harvest seed heads, and cross
 * compatible flowers of different species. It never uses the grow beam.
 * --idle plants the starter seeds and then leaves the planet alone.
 */
import { Vector3 } from 'three';
import { Rng } from '../src/core/Seed';
import { Ecosystem } from '../src/sim/ecosystem';
import { compatible } from '../src/sim/genome';
import type { Plant } from '../src/sim/garden';
import { tangentOf } from '../src/sim/planet';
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

const DT = 0.5;
const WALK = 4;
const REPORT = 5 * 60;

const eco = new Ecosystem(seed);
eco.stockStarter();
const { planet, garden, library, comets } = eco;
const rng = new Rng(seed + 99);
const bot = planet.flatSpot(new Vector3(0.15, 0.2, 1), new Rng(seed));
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

function plantOne(): boolean {
  const stocked = library.stocked;
  if (stocked.length === 0) return false;
  const counts = census();
  const species = stocked.reduce((a, b) => ((counts.get(a.id) ?? 0) <= (counts.get(b.id) ?? 0) ? a : b));
  const genome = library.peek(species.id)!;
  // the emptiest of a few spots near the garden's edge
  let best: Vector3 | null = null;
  let bestCrowd = Infinity;
  for (let i = 0; i < 8; i++) {
    const near = garden.plants.length ? rng.pick(garden.plants).dir : bot;
    const dir = offset(near, rng.range(3, 9));
    if (garden.blocked(dir, genome)) continue;
    let crowd = 0;
    for (const _ of garden.near(planet.surfacePoint(dir), 6)) crowd++;
    if (crowd < bestCrowd) {
      best = dir;
      bestCrowd = crowd;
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
  const flowers = garden.plants.filter((p) => p.phase === 'flowering' && !p.pollen);
  for (let i = 0; i < 10 && flowers.length; i++) {
    const a = rng.pick(flowers);
    let b: Plant | null = null;
    for (const o of garden.near(a.position, 15)) {
      if (o.phase === 'flowering' && o.species !== a.species && compatible(a.genome, o.genome)) b = o;
    }
    if (!b) continue;
    walkTo(b.dir);
    walkTo(a.dir);
    garden.pollinate(a, b.genome);
    return true;
  }
  return false;
}

function act(): void {
  const landed = comets.comets.find((c) => comets.landed(c));
  if (landed) {
    walkTo(landed.dir);
    for (const c of comets.collect(landed.target, 3)) eco.unpack(c.payload);
    return;
  }
  actions++;
  // a mix of jobs, leaning towards whichever bar in the readout lags, as a
  // player would; falls through when a job has nothing to do
  const w = eco.wildness;
  const jobs = w.diversity < w.coverage ? [harvestOne, plantOne, crossOne, plantOne] : [plantOne, plantOne, harvestOne, crossOne];
  const first = actions % jobs.length;
  for (let k = 0; k < jobs.length; k++) if (jobs[(first + k) % jobs.length]!()) return;
}

if (idle) for (let i = 0; i < 5; i++) plantOne();

const started = performance.now();
let won: number | null = null;
console.log(' time  plants  species  eff  cover  diver  moths  hoppers  fauna  score');
for (let t = 0; t <= minutes * 60; t += DT) {
  eco.update(DT, bot);
  busy -= DT;
  if (!idle && busy <= 0) {
    busy = every;
    act();
  }
  const w = eco.wildness;
  if (won === null && w.score >= 1) won = t;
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
console.log(won === null ? `not rewilded after ${minutes} min` : `rewilded after ${(won / 60).toFixed(0)} min`);
console.log(`moths pollinated ${eco.fauna.pollinated}, hoppers sowed ${eco.fauna.sown}`);
console.log(`(${((performance.now() - started) / 1000).toFixed(1)} s)`);
console.log('\nPlants per species');
for (const [id, n] of [...census()].sort((a, b) => b[1] - a[1])) {
  const s = eco.taxonomy.species[id]!;
  const g = s.genome;
  const traits = `growth ${g.growthRate.toFixed(2)}  spread ${g.spread.toFixed(2)}  seeds ${g.seedCount.toFixed(2)}`;
  console.log(`${String(n).padStart(5)}  ${s.name.padEnd(26)} ${traits}`);
}
