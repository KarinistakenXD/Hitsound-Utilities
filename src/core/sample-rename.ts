/**
 * Points a difficulty or storyboard at renamed samples, such as after converting Snare.wav to
 * Snare.ogg. Only the filename fields change, line by line, so the rest of the file stays as
 * written. `renames` maps each old filename, lowercase, to its new name.
 *
 * Hitsounds picked by sample set and index (soft-hitclap2) are found by name without the
 * extension, so only the explicit filenames need changing: a hit object's custom sample and
 * storyboard Sample events.
 */
export function renameSampleReferences(text: string, renames: Map<string, string>): string {
  const renamed = (name: string) => renames.get(name.trim().replaceAll("\\", "/").replace(/^(?:\.\/)+/, "").toLowerCase());
  let section = "";
  return text.split(/(\r?\n)/).map((line) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      section = trimmed;
      return line;
    }
    if (section === "[HitObjects]") {
      // The custom sample is the last colon field of the hit sample, the line's last field.
      const comma = line.lastIndexOf(",");
      const colon = line.lastIndexOf(":");
      if (comma < 0 || colon < comma) return line;
      const next = renamed(line.slice(colon + 1));
      return next === undefined ? line : line.slice(0, colon + 1) + next;
    }
    if (section === "[Events]") {
      // Sample,time,layer,"file",volume (or 5,...). Other events are left alone.
      const match = /^(Sample|5),([^,]*),([^,]*),("?)([^",]*)\4(,.*)?$/.exec(line);
      const next = match && renamed(match[5]!);
      if (!match || next === undefined) return line;
      return `${match[1]},${match[2]},${match[3]},${match[4]}${next}${match[4]}${match[6] ?? ""}`;
    }
    return line;
  }).join("");
}
