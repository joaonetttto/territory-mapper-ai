import * as turf from "@turf/turf";
import type { LatLng } from "./overpass";

type XY = [number, number];
type Segment = { a: XY; b: XY; cuts: number[] };
type Polygon = ReturnType<typeof turf.polygon>;
const cross = (a: XY, b: XY) => a[0] * b[1] - a[1] * b[0];
const sub = (a: XY, b: XY): XY => [a[0] - b[0], a[1] - b[1]];
const snap = (p: XY): XY => [Number(p[0].toFixed(9)), Number(p[1].toFixed(9))];
const key = (p: number[]) => p.join(",");

export function openVertices(coords: LatLng[]): LatLng[] {
  const first = coords[0], last = coords[coords.length - 1];
  return first && last && first[0] === last[0] && first[1] === last[1]
    ? coords.slice(0, -1) : coords.slice();
}

export function insertVertex(coords: LatLng[], edge: number): LatLng[] {
  const vertices = openVertices(coords);
  const a = vertices[edge], b = vertices[(edge + 1) % vertices.length];
  if (!a || !b) return vertices;
  vertices.splice(edge + 1, 0, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
  return vertices;
}

// Node the road network at every crossing, including the drawn outer boundary.
function nodeSegments(segments: Segment[]) {
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i], r = sub(s.b, s.a);
    for (let j = i + 1; j < segments.length; j++) {
      const t = segments[j], d = sub(t.b, t.a);
      if (Math.max(s.a[0], s.b[0]) < Math.min(t.a[0], t.b[0]) ||
          Math.max(t.a[0], t.b[0]) < Math.min(s.a[0], s.b[0]) ||
          Math.max(s.a[1], s.b[1]) < Math.min(t.a[1], t.b[1]) ||
          Math.max(t.a[1], t.b[1]) < Math.min(s.a[1], s.b[1])) continue;
      const delta = sub(t.a, s.a), denominator = cross(r, d);
      if (Math.abs(denominator) > 1e-20) {
        const u = cross(delta, d) / denominator, v = cross(delta, r) / denominator;
        if (u >= -1e-9 && u <= 1 + 1e-9 && v >= -1e-9 && v <= 1 + 1e-9) {
          s.cuts.push(Math.max(0, Math.min(1, u)));
          t.cuts.push(Math.max(0, Math.min(1, v)));
        }
      } else if (Math.abs(cross(delta, r)) < 1e-20) {
        // Shared/overlapping OSM ways must not create duplicate graph edges.
        for (const [target, ends] of [[s, [t.a, t.b]], [t, [s.a, s.b]]] as const) {
          const vector = sub(target.b, target.a);
          const axis = Math.abs(vector[0]) > Math.abs(vector[1]) ? 0 : 1;
          for (const p of ends) {
            const u = (p[axis] - target.a[axis]) / vector[axis];
            if (u > 0 && u < 1) target.cuts.push(u);
          }
        }
      }
    }
  }
}

function splitClosedArea(poly: Polygon): Polygon[] | null {
  const [west, south, east, north] = turf.bbox(poly);
  const axes = east - west >= north - south ? [0, 1] : [1, 0];
  for (const axis of axes) for (const fraction of [0.5, 0.4, 0.6, 0.25, 0.75, 0.1, 0.9]) {
    const cut = axis === 0 ? west + (east - west) * fraction : south + (north - south) * fraction;
    const boxes: [number, number, number, number][] = axis === 0
      ? [[west, south, cut, north], [cut, south, east, north]]
      : [[west, south, east, cut], [west, cut, east, north]];
    const pieces = boxes.map((box) => turf.intersect(turf.featureCollection([poly, turf.bboxPolygon(box)])));
    if (pieces.every((piece) => piece && piece.geometry.type === "Polygon" && piece.geometry.coordinates.length === 1 && turf.area(piece) > turf.area(poly) * 0.001)) {
      return pieces as Polygon[];
    }
  }
  return null;
}

/** Use whole mapped blocks first; split only if there are fewer blocks than requested. */
export function splitByBlocks(boundary: LatLng[], roads: { coords: LatLng[] }[], count: number): {
  coords: LatLng[][]; error?: string; cutCount?: number;
} {
  try {
    const vertices = openVertices(boundary);
    if (vertices.length < 3 || count < 1) return { coords: [], error: "Desenhe uma área válida." };
    const ring = vertices.map(([lat, lng]): XY => snap([lng, lat]));
    ring.push(ring[0]);
    const outer = turf.polygon([ring]);
    if (count === 1) return { coords: [vertices] };
    const bounds = turf.bbox(outer);
    const segments: Segment[] = [];
    const addLine = (points: XY[]) => points.slice(1).forEach((b, i) => {
      const a = points[i];
      if (key(a) === key(b) || Math.max(a[0], b[0]) < bounds[0] ||
          Math.min(a[0], b[0]) > bounds[2] || Math.max(a[1], b[1]) < bounds[1] ||
          Math.min(a[1], b[1]) > bounds[3]) return;
      segments.push({ a, b, cuts: [0, 1] });
    });
    addLine(ring);
    roads.forEach((road) => addLine(road.coords.map(([lat, lng]) => snap([lng, lat]))));
    if (segments.length > 3000) return { coords: [], error: "Área muito complexa. Desenhe uma área menor para identificar as quadras." };
    nodeSegments(segments);
    const edges = new Map<string, ReturnType<typeof turf.lineString>>();
    for (const segment of segments) {
      const cuts = [...new Set(segment.cuts)].sort((a, b) => a - b);
      const pointAt = (u: number): XY => snap([
        segment.a[0] + (segment.b[0] - segment.a[0]) * u,
        segment.a[1] + (segment.b[1] - segment.a[1]) * u,
      ]);
      for (let i = 1; i < cuts.length; i++) {
        const a = pointAt(cuts[i - 1]), b = pointAt(cuts[i]);
        if (key(a) === key(b)) continue;
        const mid = turf.point([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
        if (!turf.booleanPointInPolygon(mid, outer)) continue;
        edges.set([key(a), key(b)].sort().join("|"), turf.lineString([a, b]));
      }
    }
    let groups = turf.polygonize(turf.featureCollection([...edges.values()])).features
      .filter((face) => turf.booleanPointInPolygon(turf.pointOnFeature(face), outer)) as Polygon[];
    // The current editor supports a single outer ring: never silently discard holes.
    if (groups.some((face) => face.geometry.coordinates.length !== 1) ||
        Math.abs(groups.reduce((sum, face) => sum + turf.area(face), 0) - turf.area(outer)) > turf.area(outer) * 0.001) {
      return { coords: [], error: "As ruas mapeadas não formam uma divisão completa desta área. Ajuste o contorno ou escolha uma área menor." };
    }
    let cutCount = 0;
    while (groups.length < count) {
      const order = groups.map((poly, index) => ({ index, area: turf.area(poly) }))
        .sort((a, b) => b.area - a.area || a.index - b.index);
      let split = false;
      for (const { index } of order) {
        const pieces = splitClosedArea(groups[index]);
        if (!pieces) continue;
        groups.splice(index, 1, ...pieces);
        cutCount++;
        split = true;
        break;
      }
      if (!split) return { coords: [], error: "Esta geometria não permite atingir a quantidade exata com áreas conectadas. Ajuste o contorno ou reduza a quantidade." };
    }
    // Merge adjacent whole blocks, deterministically preferring the smallest groups.
    while (groups.length > count) {
      const order = groups.map((poly, index) => ({ index, area: turf.area(poly) }))
        .sort((a, b) => a.area - b.area || a.index - b.index);
      let merged = false;
      for (const { index: i } of order) {
        const neighbors = order.filter(({ index: j }) => j !== i && turf.lineOverlap(groups[i], groups[j]).features.length > 0);
        for (const { index: j } of neighbors) {
          const union = turf.union(turf.featureCollection([groups[i], groups[j]]));
          if (!union || union.geometry.type !== "Polygon" || union.geometry.coordinates.length !== 1) continue;
          groups = groups.filter((_, k) => k !== i && k !== j);
          groups.push(union as Polygon);
          merged = true;
          break;
        }
        if (merged) break;
      }
      if (!merged) return { coords: [], error: "Não foi possível agrupar as quadras vizinhas sem cortar a área. Tente outra quantidade." };
    }
    groups.sort((a, b) => {
      const ca = turf.centroid(a).geometry.coordinates, cb = turf.centroid(b).geometry.coordinates;
      return cb[1] - ca[1] || ca[0] - cb[0];
    });
    return { coords: groups.map((poly) => poly.geometry.coordinates[0].map(([lng, lat]): LatLng => [lat, lng])), cutCount };
  } catch {
    return { coords: [], error: "Não foi possível identificar quadras nesta área. Ajuste o contorno e tente novamente." };
  }
}