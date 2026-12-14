import { Vector3 } from 'three';
import type { Rng } from '../core/Seed';
import { CATALOGUE } from '../sim/catalogue';
import type { Garden, Phase } from '../sim/garden';
import { cross } from '../sim/genome';
import type { SeedLibrary } from '../sim/library';
import type { Taxonomy } from '../sim/species';
import { tangentOf } from '../sim/planet';

/**
 * Debug start (`?demo=1`): every catalogue species in the library and a
 * patch of plants at mixed stages around the robot.
 */
export function plantDemo(
  garden: Garden,
  library: SeedLibrary,
  taxonomy: Taxonomy,
  center: Vector3,
  radius: number,
  rng: Rng,
): void {
  for (const c of CATALOGUE.slice(1)) library.add({ species: taxonomy.register(c.name, c.genome).id, genome: c.genome }, 4);
  const t1 = tangentOf(center, new Vector3());
  const t2 = new Vector3().crossVectors(center, t1);
  const phases: Phase[] = ['growing', 'resting', 'flowering', 'seeding'];
  for (let i = 0; i < 80; i++) {
    const a = rng.range(0, Math.PI * 2);
    const d = rng.range(3, 16) / radius;
    const dir = center.clone().addScaledVector(t1, Math.cos(a) * d).addScaledVector(t2, Math.sin(a) * d).normalize();
    const species = rng.pick(taxonomy.species);
    const p = garden.plant({ species: species.id, genome: cross(species.genome, species.genome, rng) }, dir);
    if (!p) continue;
    p.phase = rng.pick(phases);
    p.growth = p.phase === 'growing' ? rng.float() : 1;
    if (p.phase === 'seeding') p.seeds = 3;
  }
}
