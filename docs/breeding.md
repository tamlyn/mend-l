# Breeding for places — proposal

How to make the second chapter about breeding plants for the parts of the planet that are hard to grow in. It follows on from the lab (scanner, pollen canister, beds and genome bank), which is the toolkit for it. Steps 1 and 2 are built; `docs/plan.md` describes what the game does now, and "What was built" below says where it differs from this proposal.

## The problem with the genetics we have

A hybrid's traits land 20–80% of the way between its parents, plus a little mutation. That has three consequences that would kill breeding for places:

- **You can never beat your best parent.** Crossing only averages. The extremes a harsh place needs can only come from pods.
- **Combining two strengths halves both.** Crossing a frost-hardy plant with a drought-hardy one gives a plant that's middling at both, and crossing it back only drags it towards one parent.
- **There are no surprises.** The preview tells you everything. There's nothing to discover by growing seeds out.

Real breeding is fun (and was cracked by Mendel) because traits come in discrete genes that are shuffled, hidden and recombined. Offspring can be better than either parent, and a cross only shows what it's capable of a generation later. That's what we need, kept small enough to read at a glance.

## Places

Each condition is an analytic field over the planet, like the ground height, so it costs nothing to query and is the same in the sim, the shaders and the balance script.

| Condition | Where | What it asks of a plant |
|---|---|---|
| **Dry** | noise-shaped deserts, ridges, the rims of craters | drought tolerance |
| **Hot** | the equator band, dark rock fields | heat tolerance |
| **Frost** | the poles, deep crater floors where cold air pools | frost tolerance |
| **Thin air** | the highest ground (from the height function) | altitude tolerance |
| **Shade** | under tall canopy, so it's made by the player's own planting | shade tolerance |
| **Alien** | one or two set pieces, such as an ion field round a debris strike, or acid ash round a volcanic crater | a trait no starting plant has, found only in one pod |

Places combine conditions: a high cold desert is dry, frosty and thin-aired at once. Most of the planet is mild, so a new player isn't blocked, and the hard places are what's left once the easy ground is green.

**Plants don't die** (a pillar). A plant in a place it can't cope with grows slowly, doesn't flower and doesn't spread, and it looks it: pale, drooping, small. A plant that copes well grows faster and spreads further than it would on mild ground, because it has the place to itself. That turns tolerance into a reward, not only a gate.

**Plants change places.** Established plants make shade (opening the place to understorey plants), and the life field becomes real soil that softens dry and frost a little where it's high. So a hard place is cracked in stages: a tough pioneer first, then what it makes possible. Breeding goals change as you go, which keeps them from being one long grind towards a single super-plant.

**Reading a place**: the scanner works on bare ground too, and shows that spot's conditions as bars on the same scale as a plant's tolerances, so you can hold the two side by side. The planet view gets an overlay of conditions. The colour grade already tells you where life is; the overlay tells you why it stops.

## Genetics

Switch from blended values to a small diploid, Mendelian model.

- **Genes**: each trait is set by one to three genes. Each gene has two copies (one from each parent), and each copy is an allele with an effect size. A trait is the sum of its alleles' effects, run through a curve into [0, 1], so shape and colour code can carry on reading traits in [0, 1] as now.
- **Dominance**: some alleles are dominant, some recessive, and some add up. A recessive allele is invisible in a plant that has one copy, so a plant can carry a trait it doesn't show.
- **Crossing**: each parent passes on one copy of each gene at random. So the first cross (F1) of two pure lines is uniform, but crossing F1 plants with each other (F2) shuffles everything. Some F2 seedlings have the best alleles of both grandparents and beat them both, and recessive traits reappear.
- **Linkage**: genes sit on two or three chromosomes. Genes close together tend to be inherited together, so a frost gene might come tied to a dwarfing gene, and breaking the link takes luck and numbers.
- **Trade-offs**: each tolerance costs something. Drought-hardy alleles slow growth, frost-hardy ones shorten plants, heat-hardy ones cut nectar. So the right plant for a place is never the right plant for everywhere, and diversity becomes something the player needs rather than a score they can't see.
- **Species** stay clusters of what plants look like (shape, colour, flowers), measured on traits as now. Tolerances don't count towards the distance, so a frost-hardy line of a species is still that species.
- **Compatibility** stays a distance threshold, so bridging species through go-betweens is still a puzzle.
- **Self-pollination**: the lab can dust a plant with its own pollen. Selfing makes lines breed true over a few generations, which is how you lock in a variety you've found.

### What the player sees

The field scanner shows a plant's traits (what it is), as now. The lab sequences genes (what it carries). On the bench, each trait expands to show its genes as pairs of coloured chips, with recessive alleles outlined. The preview changes from a range bar to the odds: for each trait, the spread of outcomes, with the chance of the best one ("1 in 4 will be frost-hardy"). Odds are the interesting bit, because they tell you how many seeds you need to grow out.

### Where the genes come from

The planet starts barren, so all genetic material arrives in pods. Each catalogue species carries one specialist gene (a frost moss, a desert succulent, a shade fern) on an otherwise poor plant: slow, small, few seeds. Some also carry hidden recessive surprises (glow, giant size, an alien tolerance) that only show up in an F2. The core loop of the second chapter is **introgression**: cross the specialist gene into a vigorous plant, then cross back to the vigorous parent for a generation or two, keeping only the seedlings that kept the gene.

## The loop for one place

1. **Find a wall.** The garden stops spreading at the edge of a dry plain. Scanning the ground shows dry and hot.
2. **Find donors.** The genome bank shows which plants you've scanned that carry drought or heat tolerance. Maybe nothing does yet, so watch for pods.
3. **Cross.** Donor × vigorous plant on a bed. F1 seeds are uniform: some tolerance, decent vigour.
4. **Grow out.** Cross F1 with F1 (or self it). Fifteen seconds later a head of F2 seeds comes off the bed, and the lab shows their genes. Most are mediocre, and one is what you wanted.
5. **Trial.** Plant it at the edge of the plain. The robot can see straight away whether it's thriving or struggling.
6. **Fix it.** Self your best plant for a generation or two until its seeds breed true, then name the variety. (Naming comes back here: it's earned.)
7. **Unlock the next ring.** Once the pioneer has spread, it has changed the place, and the next plant needs something different.

## Making it challenging and fun, not a chore

- **Odds you can see**: the preview gives chances, not certainties. Each cross is a small bet with a visible payoff.
- **Throughput is the resource**: three beds, a four-kind canister and the drive to the lab. Pick which experiments to run, rather than grinding.
- **Bigger heads in the lab**: the grow ray sets 8–12 seeds rather than a field head of 1–5, so an F2 is worth reading through. Seeds you don't want can be composted for a little energy, which keeps the library tidy.
- **Readable places**: every condition is shown on the plant (stress), on the ground (scan) and from orbit (overlay). The player should always know why something isn't growing.
- **No dead ends**: every place is reachable with genes from pods that are guaranteed to come, in a fixed order, and the bot proves it.
- **Discovery**: hidden recessives and transgressive F2s are moments of surprise ("this one glows!"), not just number-crunching.
- **Places as goals**: progress could become *these places brought to life* rather than an invisible score. A place counts once it's covered, and the planet is rewilded when they all are. This would replace the hidden diversity and fauna parts of the score with something the player can see. (Animals could still be needed to finish, by tying them to places: moths only in warm, flowery ones.)

## How to build it

Each step is playable and can be balanced before the next.

1. **Places with the genetics we have.** Condition fields, tolerance traits, stress, ground scanning and the overlay, with pods bringing specialist donors. This tests whether breeding for a place is fun at all, and how hard the places should be.
2. **Mendelian genes.** Diploid genes, dominance and the lab's gene view and odds. Saves change shape completely. `encodeGenome` becomes the genotype, and traits are worked out from it.
3. **Trade-offs, linkage and selfing**, then bigger lab heads and composting.
4. **Plants change places**: shade and soil, so pioneers open the way.
5. **Alien places** as set pieces, one at a time.
6. **Places as goals**, if step 1 shows the hidden score is confusing.

### What was built

Steps 1 and 2, with these choices:

- **Conditions**: dry, hot, frost and thin air. Shade waits for step 4 and alien places for step 5. Round the basin and the lab the planet is mild.
- **Plants die.** A plant more than 0.1 short of its place struggles (slow, no flowers, no life for the ground, pale); more than 0.3 short, it withers and dies within a minute or two. Plants that cope with a harsh place live faster and spread further. Struggling plants don't bring the ground to life, so the grow beam can't paper over a hard place.
- **Donors**: four hardy, poor catalogue species arrive by pod among the others: Rime moss (frost, recessive), Sand gourd (drought, dominant), Ember fan (heat, blending) and Cloud spire (altitude, dominant). Each crosses with a vigorous species. Coral fan carries a hidden recessive for height and Puff tree one for glow. Pip gourd and Glow reed have a little drought and altitude tolerance.
- **Genetics**: diploid, one to three genes a trait, three kinds of dominance, independent assortment and no linkage. A trait is the mean of its genes rather than a sum through a curve, which keeps every trait in [0, 1] without tuning. Body plans don't blend: between equally dominant plan alleles the earlier plan wins.
- **Field plants self-pollinate** when no moth has visited them, which replaces the old pull back towards the species' leader. Lab selfing is still step 3.
- **Numbers everywhere**: the field scanner is instant and shows traits and tolerances as bars with numbers on hover; F keeps a genome in the bank. Bare ground shows its conditions the same way.
- **The lab** shows genes as chips and the odds as histograms with exact fractions, and has a six-page genetics primer that opens the first time.

**What the balance bot shows**: rewilding takes 210–244 minutes, against 153–178 before, and almost all of it is on mild ground, because the bot never breeds for places and hardy plants barely spread into harsh places by themselves. The target of 25% coverage can still be met on mild ground alone, so harsh places are optional for the win for now.

The balance script needs a breeder: a bot that picks parents that move it towards a place's needs, grows out F2s and keeps the best. It answers the question that matters most for difficulty: how many generations, and how many minutes, each place takes. A good target is 2–3 generations for a first hard place and 5–6 for the hardest.

## Open questions

- **Is diploid genetics too much?** It's the only model where breeding beats averaging, but the gene view has to be very clear. A fallback is one gene per trait with dominance and no linkage. That still segregates and still surprises.
A: let's try it. It would be nice if it taught real Earth science despite being an alien setting.
- **How hard is "hard"?** Should a struggling plant grow at all? Slow-but-alive keeps the no-failure pillar, but it lets the player paper over a hard place with grow-beam energy. Decide by playtesting step 1.
A: "no failure" is not a pillar. I think it's time to add dying plants.
- **Numbers or only visuals?** Bars and odds help planning, but the game has so far avoided showing numbers. The lab seems the right place for them, and the field the place for visuals only.
A: numbers
- **Does the lab stay at the crater?** With longer breeding programmes the drive matters more. Pods could bring field beds that can be set up anywhere, without the gene view.
A: let's keep it at the pod for now.

Make the field scanner instant. Effectively it augments the existing plant name view to a plant trait view. (Done.)

We'll also need a genetics and cross breeding crash course as most players won't be familiar with the process. This should be presented as a feature of the lab. (Done: the lab's genetics primer.)
