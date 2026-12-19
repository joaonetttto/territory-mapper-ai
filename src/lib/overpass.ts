export type LatLng = [number, number];

export type OsmStreet = { name: string; coords: LatLng[] };
export type OsmPoi = { name: string; type: string; coords: LatLng };
export type OsmData = { streets: OsmStreet[]; pois: OsmPoi[]; roads?: { coords: LatLng[] }[]; error?: boolean };

const HIGHWAYS =
  "motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street";

function toPolyString(boundary: LatLng[]): string {
  return boundary.map(([lat, lng]) => `${lat.toFixed(6)} ${lng.toFixed(6)}`).join(" ");
}

export async function fetchStreetsAndPOIs(boundaryCoords: LatLng[]): Promise<OsmData> {
  if (!boundaryCoords || boundaryCoords.length < 3) return { streets: [], pois: [], error: true };
  const poly = toPolyString(boundaryCoords);
  const query = `
[out:json][timeout:25];
(
  way["highway"~"^(${HIGHWAYS}|service|pedestrian)$"](poly:"${poly}");
  node["amenity"]["name"](poly:"${poly}");
  node["shop"]["name"](poly:"${poly}");
  node["tourism"]["name"](poly:"${poly}");
  node["leisure"]["name"](poly:"${poly}");
  way["amenity"]["name"](poly:"${poly}");
  way["shop"]["name"](poly:"${poly}");
  way["tourism"]["name"](poly:"${poly}");
  way["leisure"]["name"](poly:"${poly}");
);
out tags center;
>;
out skel qt;
`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    const res = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      body: query,
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return { streets: [], pois: [], error: true };
    const json = await res.json();
    const elements: any[] = json?.elements ?? [];

    const nodes = new Map<number, LatLng>();
    for (const el of elements) {
      if (el.type === "node" && typeof el.lat === "number") {
        nodes.set(el.id, [el.lat, el.lon]);
      }
    }

    const streets: OsmStreet[] = [];
    const roads: { coords: LatLng[] }[] = [];
    const pois: OsmPoi[] = [];

    for (const el of elements) {
      const tags = el.tags;
      if (!tags) continue;
      const poiType = tags.amenity || tags.shop || tags.tourism || tags.leisure;

      if (el.type === "way" && tags.highway) {
        const coords = (el.nodes ?? [])
          .map((id: number) => nodes.get(id))
          .filter(Boolean) as LatLng[];
        if (coords.length >= 2) {
          if (tags.name) streets.push({ name: tags.name, coords });
          if ((!tags.layer || tags.layer === "0") && (!tags.bridge || tags.bridge === "no") && (!tags.tunnel || tags.tunnel === "no")) roads.push({ coords });
        }
        continue;
      }

      if (poiType && tags.name) {
        let coords: LatLng | undefined;
        if (el.type === "node" && typeof el.lat === "number") coords = [el.lat, el.lon];
        else if (el.center) coords = [el.center.lat, el.center.lon];
        if (coords) pois.push({ name: tags.name, type: String(poiType), coords });
      }
    }

    return { streets, pois, roads };
  } catch {
    return { streets: [], pois: [], error: true };
  }
}
