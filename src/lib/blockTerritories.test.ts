import { describe, it, expect } from "vitest";
import * as turf from "@turf/turf";
import { splitByBlocks, insertVertex, openVertices } from "./blockTerritories";
import type { LatLng } from "./overpass";

const boundary: LatLng[] = [[0, 0], [0, 0.03], [0.03, 0.03], [0.03, 0]];
const roads = [
  { coords: [[-0.01, 0.01], [0.04, 0.01]] as LatLng[] },
  { coords: [[-0.01, 0.02], [0.04, 0.02]] as LatLng[] },
  { coords: [[0.015, -0.01], [0.015, 0.04]] as LatLng[] },
];
const polygon = (coords: LatLng[]) => {
  const ring = openVertices(coords).map(([lat, lng]) => [lng, lat]);
  return turf.polygon([[...ring, ring[0]]]);
};

describe("whole-block territories", () => {
  it("groups real closed blocks without cutting across any block", () => {
    const blocks = splitByBlocks(boundary, roads, 6);
    const result = splitByBlocks(boundary, roads, 3);
    expect(blocks.error).toBeUndefined();
    expect(blocks.coords).toHaveLength(6);
    expect(result.error).toBeUndefined();
    expect(result.coords).toHaveLength(3);
    for (const block of blocks.coords) {
      const area = turf.area(polygon(block));
      const owners = result.coords.filter((coords) => {
        const intersection = turf.intersect(turf.featureCollection([polygon(block), polygon(coords)]));
        return intersection && turf.area(intersection) > area * 0.999;
      });
      expect(owners).toHaveLength(1);
    }
  });
  it("covers only the drawn boundary with no gaps or overlaps", () => {
    const result = splitByBlocks(boundary, roads, 3);
    expect(result.coords).toHaveLength(3);
    const total = result.coords.reduce((sum, coords) => sum + turf.area(polygon(coords)), 0);
    expect(total / turf.area(polygon(boundary))).toBeCloseTo(1, 6);
    for (const coords of result.coords) {
      for (const [lat, lng] of coords) expect(turf.booleanPointInPolygon(turf.point([lng, lat]), polygon(boundary))).toBe(true);
    }
    for (let i = 0; i < result.coords.length; i++) for (let j = i + 1; j < result.coords.length; j++) {
      const intersection = turf.intersect(turf.featureCollection([polygon(result.coords[i]), polygon(result.coords[j])]));
      expect(intersection ? turf.area(intersection) : 0).toBeLessThan(0.01);
    }
  });
  it("reaches the exact requested count, cutting only the missing subdivisions", () => {
    const result = splitByBlocks(boundary, roads, 8);
    expect(result.error).toBeUndefined();
    expect(result.coords).toHaveLength(8);
    expect(result.cutCount).toBe(2);
    expect(splitByBlocks(boundary, roads, 3).cutCount).toBe(0);
    const area = result.coords.reduce((sum, coords) => sum + turf.area(polygon(coords)), 0);
    expect(area / turf.area(polygon(boundary))).toBeCloseTo(1, 6);
  });
  it("uses reproducible cuts when no closed street blocks are available", () => {
    const result = splitByBlocks(boundary, [], 3);
    expect(result.error).toBeUndefined();
    expect(result.coords).toHaveLength(3);
    expect(result.cutCount).toBe(2);
    expect(result).toEqual(splitByBlocks(boundary, [], 3));
  });
  it("can merge along partial edges left by a previous merge", () => {
    const result = splitByBlocks(boundary, roads, 2);
    expect(result.error).toBeUndefined();
    expect(result.coords).toHaveLength(2);
    expect(result.cutCount).toBe(0);
  });
  it("produces the same grouping on regeneration", () => {
    expect(splitByBlocks(boundary, roads, 3)).toEqual(splitByBlocks(boundary, roads, 3));
  });
  it("adds a movable point without changing the outline, including the closing edge", () => {
    const closed = [...boundary, boundary[0]];
    const result = insertVertex(closed, 3);
    expect(result).toHaveLength(5);
    expect(result[4]).toEqual([0.015, 0]);
    expect(turf.area(polygon(result))).toBeCloseTo(turf.area(polygon(boundary)), 5);
    expect(closed).toHaveLength(5);
  });
});