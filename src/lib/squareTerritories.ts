import * as turf from "@turf/turf";
import type { LatLng } from "./overpass";
import { openVertices } from "./blockTerritories";

type Polygon = ReturnType<typeof turf.polygon>;

// Balanced rectangular cuts, measured in approximate ground distances.
// Clipping preserves the drawn outline; irregular borders need not be square.
function partition(poly: Polygon, count: number): Polygon[] | null {
  if (count === 1) return [poly];
  const [west, south, east, north] = turf.bbox(poly);
  const width = (east - west) * Math.max(0.01, Math.cos((south + north) * Math.PI / 360));
  const height = north - south;
  const axes = width >= height ? [0, 1] : [1, 0];
  const leftCount = Math.floor(count / 2);
  const ratio = leftCount / count;
  for (const axis of axes) {
    for (const fraction of [...new Set([ratio, 0.5, 0.4, 0.6, 0.25, 0.75])]) {
      const cut = axis === 0 ? west + (east - west) * fraction : south + (north - south) * fraction;
      const boxes: [number, number, number, number][] = axis === 0
        ? [[west, south, cut, north], [cut, south, east, north]]
        : [[west, south, east, cut], [west, cut, east, north]];
      const pieces = boxes.map((box) => turf.intersect(turf.featureCollection([poly, turf.bboxPolygon(box)])));
      const a = pieces[0], b = pieces[1];
      if (!a || !b || a.geometry.type !== "Polygon" || b.geometry.type !== "Polygon" ||
          a.geometry.coordinates.length !== 1 || b.geometry.coordinates.length !== 1 ||
          turf.area(a) <= 0 || turf.area(b) <= 0) continue;
      const left = partition(a as Polygon, leftCount);
      if (!left) continue;
      const right = partition(b as Polygon, count - leftCount);
      if (right) return [...left, ...right];
    }
  }
  return null;
}

export function splitIntoSquares(boundary: LatLng[], count: number): { coords: LatLng[][]; error?: string } {
  try {
    const vertices = openVertices(boundary);
    if (vertices.length < 3 || !Number.isInteger(count) || count < 1 || count > 200) {
      return { coords: [], error: "Desenhe uma área válida e escolha de 1 a 200 territórios." };
    }
    const ring = vertices.map(([lat, lng]) => [lng, lat]);
    const outer = turf.polygon([[...ring, ring[0]]]);
    if (turf.area(outer) <= 0 || turf.kinks(outer).features.length > 0) {
      return { coords: [], error: "O contorno se cruza ou não possui área. Ajuste os pontos e tente novamente." };
    }
    const pieces = partition(outer, count);
    if (!pieces) return { coords: [], error: "Não foi possível dividir este contorno em áreas conectadas. Ajuste os pontos e tente novamente." };
    pieces.sort((a, b) => {
      const ca = turf.centroid(a).geometry.coordinates, cb = turf.centroid(b).geometry.coordinates;
      return cb[1] - ca[1] || ca[0] - cb[0];
    });
    return { coords: pieces.map((piece) => piece.geometry.coordinates[0].map(([lng, lat]): LatLng => [lat, lng])) };
  } catch {
    return { coords: [], error: "Não foi possível dividir a área. Ajuste o contorno e tente novamente." };
  }
}