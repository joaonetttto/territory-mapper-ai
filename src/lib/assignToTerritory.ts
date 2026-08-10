import * as turf from "@turf/turf";
import type { LatLng, OsmData } from "./overpass";

export type TerritoryLike = {
  coords: LatLng[];
  streetNames?: string[];
  pois?: { name: string; type: string }[];
};

function toTurfPolygon(coords: LatLng[]) {
  const ring = coords.map(([lat, lng]) => [lng, lat]);
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) ring.push(first);
  return turf.polygon([ring]);
}

export function assignStreetsAndPOIs<T extends TerritoryLike>(territories: T[], osm: OsmData): T[] {
  const polys = territories.map((t) => {
    try {
      return toTurfPolygon(t.coords);
    } catch {
      return null;
    }
  });

  const streetSets = territories.map(() => new Set<string>());
  const poiLists: { name: string; type: string }[][] = territories.map(() => []);

  for (const street of osm.streets) {
    if (street.coords.length < 2) continue;
    let line;
    try {
      line = turf.lineString(street.coords.map(([lat, lng]) => [lng, lat]));
    } catch {
      continue;
    }
    polys.forEach((poly, i) => {
      if (!poly) return;
      try {
        if (turf.booleanIntersects(line, poly)) streetSets[i].add(street.name);
      } catch {
        /* ignore */
      }
    });
  }

  for (const poi of osm.pois) {
    const pt = turf.point([poi.coords[1], poi.coords[0]]);
    for (let i = 0; i < polys.length; i++) {
      const poly = polys[i];
      if (!poly) continue;
      try {
        if (turf.booleanPointInPolygon(pt, poly)) {
          poiLists[i].push({ name: poi.name, type: poi.type });
          break;
        }
      } catch {
        /* ignore */
      }
    }
  }

  return territories.map((t, i) => ({
    ...t,
    streetNames: Array.from(streetSets[i]).sort((a, b) => a.localeCompare(b)),
    pois: poiLists[i],
  }));
}
