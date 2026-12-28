/** Korgens mått i meter. Källa för både fysik och modell. */
export const BASKET = {
  poleRadius: 0.024,
  poleTop: 1.5,
  /** Korgens (burens) överkant och botten. PDGA: överkant 82 cm ± 6. */
  rimHeight: 0.82,
  cageRadius: 0.33,
  cageDepth: 0.2,
  cageWireRadius: 0.004,
  cageUprights: 32,
  rimTubeRadius: 0.008,
  /** Bandet runt kedjehållaren. */
  bandRadius: 0.3,
  bandBottom: 1.34,
  bandTop: 1.44,
  /** Kedjor: yttre och inre ring. Slängarna hänger från hållaren till en ring kring stolpen. */
  outerStrands: 18,
  innerStrands: 9,
  outerTopRadius: 0.275,
  innerTopRadius: 0.15,
  chainTop: 1.35,
  chainBottomRadius: 0.045,
  chainBottomY: 0.75,
  /** Kedjelängd delat med avståndet mellan fästpunkterna. */
  chainSlack: 1.06,
  nodesPerStrand: 9,
  /** Länkens innermått längs kedjan; bestämmer antal länkar i modellen. */
  linkPitch: 0.034,
  linkWireRadius: 0.0023,
} as const;
