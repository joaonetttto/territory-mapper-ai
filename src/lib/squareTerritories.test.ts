import { describe, expect, it } from "vitest";
import * as turf from "@turf/turf";
import { splitIntoSquares } from "./squareTerritories";

const boundary: [number, number][] = [[0, 0], [0, 0.04], [0.04, 0.04], [0.04, 0]];
const polygon = (coords: [number, number][]) => {
  const ring = coords.map(([lat, lng]) => [lng, lat]);
  return turf.polygon([[...ring, ring[0]]]);
};

describe("geometric territories without road data", () => {
  it.each([1, 3, 15, 20, 30, 200])("generates exactly %i territories without roads", (count) => {
    const result = splitIntoSquares(boundary, count);
    expect(result.error).toBeUndefined();
    expect(result.coords).toHaveLength(count);
    expect(result).toEqual(splitIntoSquares(boundary, count));
  });
  it("makes square cells for a square outline with 16 territories", () => {
    const result = splitIntoSquares(boundary, 16);
    expect(result.coords).toHaveLength(16);
    for (const coords of result.coords) {
      const [w, s, e, n] = turf.bbox(polygon(coords));
      expect((e - w) / (n - s)).toBeCloseTo(1, 5);
    }
  });
  it("clips irregular borders without gaps, overlaps or points outside", () => {
    const outline: [number, number][] = [[0, 0], [0, 0.04], [0.02, 0.04], [0.02, 0.02], [0.04, 0.02], [0.04, 0]];
    const result = splitIntoSquares(outline, 15);
    const outer = polygon(outline);
    expect(result.error).toBeUndefined();
    expect(result.coords).toHaveLength(15);
    const polys = result.coords.map(polygon);
    expect(polys.reduce((area, p) => area + turf.area(p), 0) / turf.area(outer)).toBeCloseTo(1, 6);
    for (const coords of result.coords) for (const [lat, lng] of coords) {
      expect(turf.booleanPointInPolygon([lng, lat], outer)).toBe(true);
    }
    for (let i = 0; i < polys.length; i++) for (let j = i + 1; j < polys.length; j++) {
      const intersection = turf.intersect(turf.featureCollection([polys[i], polys[j]]));
      expect(intersection ? turf.area(intersection) : 0).toBeLessThan(0.01);
    }
  });
  it("rejects a crossed outline rather than silently losing area", () => {
    expect(splitIntoSquares([[0, 0], [0.02, 0.02], [0, 0.02], [0.02, 0]], 3).error).toBeDefined();
  });
});