function positiveId(value: string | undefined) {
  if (!value || !/^\d+$/.test(value)) return undefined;
  const id = Number(value);
  return id > 0 && id <= 0xffffffff ? id : undefined;
}

export function mapsetWebId(metadata: readonly ReadonlyMap<string, string>[]) {
  const setIds = new Set(metadata.flatMap((map) => {
    const id = positiveId(map.get("BeatmapSetID"));
    return id === undefined ? [] : [id];
  }));
  if (setIds.size > 1) return { conflicting: true };
  if (setIds.size === 1) return { setId: [...setIds][0] };
  return { beatmapId: metadata.map((map) => positiveId(map.get("BeatmapID"))).find((id) => id !== undefined) };
}
