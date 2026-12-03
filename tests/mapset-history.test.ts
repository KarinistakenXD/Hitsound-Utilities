import { describe, expect, it } from "vitest";
import { type MapsetHistory, recordMapsetVisit } from "../src/core/mapset-history";

const empty: MapsetHistory = { paths: [], index: -1 };

describe("mapset history", () => {
  it("does not make a new visit for a reload or a Windows path spelling change", () => {
    const first = recordMapsetVisit(empty, "C:\\Songs\\First");
    expect(recordMapsetVisit(first, "c:/songs/first/")).toBe(first);
  });

  it("preserves the forward entry when moving back and replaces it when visiting a new map", () => {
    const history = { paths: ["first", "second", "third"], index: 1 };
    expect(recordMapsetVisit(history, "second")).toBe(history);
    expect(recordMapsetVisit(history, "fourth")).toEqual({ paths: ["first", "second", "fourth"], index: 2 });
  });

  it("bounds the session history", () => {
    const history = Array.from({ length: 53 }, (_, i) => String(i)).reduce(recordMapsetVisit, empty);
    expect(history.index).toBe(49);
    expect(history.paths[0]).toBe("3");
  });
});
