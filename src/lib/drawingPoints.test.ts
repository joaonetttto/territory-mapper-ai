import { describe, expect, it } from "vitest";
import { undoDrawingPoint } from "./drawingPoints";
import type { LatLng } from "./overpass";

describe("undo drawing point", () => {
  it("removes only the last point and preserves earlier points", () => {
    const points: LatLng[] = [[-15, -47], [-15.01, -47], [-15.01, -47.01]];
    expect(undoDrawingPoint(points)).toEqual(points.slice(0, 2));
    expect(points).toHaveLength(3);
  });

  it("allows going back one point at a time down to an empty drawing", () => {
    let points: LatLng[] = [[-15, -47], [-15.01, -47]];
    points = undoDrawingPoint(points);
    expect(points).toEqual([[-15, -47]]);
    points = undoDrawingPoint(points);
    expect(points).toEqual([]);
    expect(undoDrawingPoint(points)).toEqual([]);
  });
});