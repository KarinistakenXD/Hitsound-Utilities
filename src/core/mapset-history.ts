import { pathKey } from "./mapset-selection";

const MAX_VISITS = 50;

export interface MapsetHistory {
  paths: string[];
  index: number;
}

export function recordMapsetVisit(history: MapsetHistory, path: string): MapsetHistory {
  const current = history.paths[history.index];
  if (current && pathKey(current) === pathKey(path)) return history;
  const paths = [...history.paths.slice(0, history.index + 1), path].slice(-MAX_VISITS);
  return { paths, index: paths.length - 1 };
}
