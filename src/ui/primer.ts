export interface PrimerPage {
  title: string;
  body: string[];
  /** whether to show what the gene chips mean */
  legend?: boolean;
}

/**
 * The lab's crash course in genetics. This planet's plants are alien, but
 * they inherit their genes the way plants on Earth do, so what the player
 * learns here is real.
 */
export const PRIMER: PrimerPage[] = [
  {
    title: 'Genes',
    body: [
      "Every plant carries genes: instructions for how tall it grows, what colour its flowers are, and what it can survive. A plant has two copies of each gene, one from each of its parents.",
      'The copies can differ. The different versions of a gene are called alleles. The lab shows each copy as a chip, coloured by what it does: brighter means more.',
    ],
  },
  {
    title: 'Dominant and recessive',
    body: [
      "When a plant's two copies of a gene differ, one can mask the other. The one that shows is dominant, and the hidden one is recessive. Some copies are neither, and the two blend half way.",
      "A recessive allele only shows in a plant with two copies of it. A plant with one copy carries it without showing it, and can pass it on. So a plant can hold a surprise its looks give no hint of.",
    ],
    legend: true,
  },
  {
    title: 'Crossing',
    body: [
      'Each parent passes on one of its two copies of every gene, picked at random, like tossing a coin.',
      "A plant whose two copies of every gene are alike breeds true: its seeds are just like it. Cross two different true-breeding plants and every seedling gets the same pair, one copy from each. So the first generation, called the F1, is uniform.",
    ],
  },
  {
    title: 'The second generation',
    body: [
      'Cross two F1 plants, or let one pollinate itself, and the coin tosses start to count. Take a gene with a dominant allele A and a recessive one a. A quarter of the seedlings get AA, half get Aa and a quarter get aa.',
      "So a recessive trait that vanished in the F1 comes back in 1 seedling in 4. This is the 3 to 1 ratio that Gregor Mendel found by crossing pea plants in the 1860s, and it's how genetics began.",
      'A plant out in the garden that no moth has visited pollinates itself, so its seeds shuffle its own genes in just this way.',
    ],
  },
  {
    title: 'Beating both parents',
    body: [
      'Many traits are set by more than one gene. If one parent has a good allele of one gene and the other parent has a good allele of another, some seedlings in the second generation get both, and do better than either parent.',
      "That's why the lab shows the odds. Before you plant, it works out every way the parents' genes can pair up, and how likely each outcome is, so you know how many seeds you need to grow out to find the one you want.",
    ],
  },
  {
    title: 'Breeding for a place',
    body: [
      'Some ground is too dry, too hot, too cold or too high for most plants. A plant there struggles, and one that is far from coping withers and dies. Point the scanner at bare ground to read it, and at a plant to see what it copes with, on the same scale.',
      'The hardy plants that come down in pods tend to be small and slow. To bring a hardy gene into a better plant, cross the two, and then cross the best seedlings back to the better parent, keeping only those that kept the gene. Breeders call this backcrossing.',
      'Hardiness genes differ: some are dominant, so the F1 already shows them, and some are recessive, so you have to wait for the second generation.',
    ],
  },
];
