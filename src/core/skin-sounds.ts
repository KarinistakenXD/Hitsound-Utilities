// Sounds osu! can play from the beatmap folder without a chart naming them. Names follow the
// "beatmap skinnable" gameplay sounds on the osu! wiki (Skinning/Sounds). Nightcore sounds come
// only from the player's skin, so they are not listed.

const SET = "(?:normal|soft|drum)";
// Played at a moment in the map, so a late attack is audible.
const TIMED = [
  new RegExp(`^${SET}-(?:hit(?:normal|clap|finish|whistle)|slidertick)\\d*$`),
  new RegExp(`^taiko-${SET}-hit(?:normal|clap|finish|whistle)\\d*$`),
  /^(?:spinnerbonus(?:-max)?|count|count[123]s|gos|readys)$/,
];
// Loops, results and feedback sounds, where a slow start is normal.
const UNTIMED = [
  new RegExp(`^${SET}-(?:sliderslide|sliderwhistle)\\d*$`),
  /^(?:spinnerspin|comboburst(?:-\d+)?|combobreak|failsound|sectionpass|sectionfail|fountain-shoot|applause(?:-[sabcd])?|pause-loop|rank-up|rank-down)$/,
];

export const sampleStem = (file: string) => file.toLowerCase().replace(/\.(wav|ogg|mp3)$/, "");

export function isSkinSound(file: string): boolean {
  const stem = sampleStem(file);
  return [...TIMED, ...UNTIMED].some((pattern) => pattern.test(stem));
}

/** False for skin sounds that do not play on a beat; every other sample is checked. */
export function checksSampleDelay(file: string): boolean {
  const stem = sampleStem(file);
  return !UNTIMED.some((pattern) => pattern.test(stem));
}
