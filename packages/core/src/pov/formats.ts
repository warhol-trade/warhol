export const POV_FORMATS = {
  "16:9": [1600, 900],
  "1:1": [1080, 1080],
  "4:5": [1080, 1350],
  "9:16": [1080, 1920],
  "1.91:1": [1200, 630],
} as const;
export type PovFormat = keyof typeof POV_FORMATS;
export const formatOf = (value: unknown, fallback: PovFormat = "16:9"): PovFormat =>
  typeof value === "string" && Object.hasOwn(POV_FORMATS, value) ? value as PovFormat : fallback;
export const printOf = (value: unknown, fallback = "paper") =>
  value === "paper" || value === "banana" || value === "ink" ? value : fallback;
