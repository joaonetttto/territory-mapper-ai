import type { LatLng } from "./overpass";

export function undoDrawingPoint(points: LatLng[]): LatLng[] {
  return points.slice(0, -1);
}