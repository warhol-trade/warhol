/** The ways the welcome banana can be rendered, and what each one layers. */
export type BananaVibe = "real" | "hologram" | "glitchy" | "realholo" | "hologlitch" | "realhologlitch" | "holopulse" | "pop";

export const BANANA_VIBES: {
  id: BananaVibe;
  label: string;
  real: boolean;
  holo: boolean;
  glitch: boolean;
  /** the real fruit turns fully into the projection in short bursts */
  pulse: boolean;
  /** the sequence: real, then fully projection, then a glitch tear, then back */
  cycle: boolean;
  /** cel-shaded like a screen print: flat bands of colour, a black outline, halftone in the shadow */
  pop?: boolean;
}[] = [
  { id: "real", label: "Real", real: true, holo: false, glitch: false, pulse: false, cycle: false },
  { id: "hologram", label: "Hologram", real: false, holo: true, glitch: false, pulse: false, cycle: false },
  { id: "glitchy", label: "Glitchy", real: true, holo: false, glitch: true, pulse: false, cycle: false },
  { id: "realholo", label: "Real + holo", real: true, holo: true, glitch: false, pulse: false, cycle: false },
  { id: "hologlitch", label: "Holo glitch", real: false, holo: true, glitch: true, pulse: false, cycle: false },
  { id: "realhologlitch", label: "Real holo glitch", real: true, holo: true, glitch: true, pulse: false, cycle: true },
  { id: "holopulse", label: "Holo pulse", real: true, holo: true, glitch: false, pulse: true, cycle: false },
  { id: "pop", label: "Pop art", real: false, holo: false, glitch: false, pulse: false, cycle: false, pop: true },
];

/** The one that ships: the classic fruit, real, turning hologram, tearing. */
export const DEFAULT_VIBE: BananaVibe = "realhologlitch";

export function vibeById(id: string | undefined): (typeof BANANA_VIBES)[number] {
  return BANANA_VIBES.find((v) => v.id === id) ?? BANANA_VIBES.find((v) => v.id === DEFAULT_VIBE)!;
}

/** The two bodies the banana can take. */
export type BananaShape = "classic" | "logo";
export const BANANA_SHAPES: { id: BananaShape; label: string }[] = [
  { id: "classic", label: "Classic" },
  { id: "logo", label: "Logo" },
];
export function shapeById(id: string | undefined): BananaShape {
  return BANANA_SHAPES.some((s) => s.id === id) ? (id as BananaShape) : "classic";
}

/** The stage: the dark one that ships, or the white one for comparison. */
export type BananaTone = "dark" | "white";
export const BANANA_TONES: { id: BananaTone; label: string }[] = [
  { id: "dark", label: "Dark" },
  { id: "white", label: "White" },
];
export function toneById(id: string | undefined): BananaTone {
  return id === "white" ? "white" : "dark";
}
