export type LatLng = [number, number];

export type OsmStreet = { name: string; coords: LatLng[] };
export type OsmPoi = { name: string; type: string; coords: LatLng };
export type OsmData = { streets: OsmStreet[]; pois: OsmPoi[]; roads?: { coords: LatLng[] }[]; error?: boolean; errorMessage?: string };

const HIGHWAYS =
  "motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street";

function toPolyString(boundary: LatLng[]): string {
  return boundary.map(([lat, lng]) => `${lat.toFixed(6)} ${lng.toFixed(6)}`).join(" ");
}

async function fetchFromEndpoint(boundaryCoords: LatLng[], endpoint: string): Promise<OsmData> {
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
out body geom;
`;

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const controller = new AbortController();
    timer = setTimeout(() => controller.abort(), 30000);
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ data: query }).toString(),
      signal: controller.signal,
    });
    if (!res.ok) return { streets: [], pois: [], error: true, errorMessage: res.status === 429
      ? "O serviço de ruas está recebendo muitas consultas. Aguarde um pouco e tente novamente."
      : "O serviço de ruas está temporariamente indisponível. Seu desenho foi mantido; tente novamente." };
    const json = await res.json();
    if (json?.remark || !Array.isArray(json?.elements)) return { streets: [], pois: [], error: true, errorMessage: "O serviço não concluiu a consulta de ruas. Tente novamente ou desenhe uma área menor." };
    const elements: any[] = json.elements;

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
        const coords: LatLng[] = Array.isArray(el.geometry)
          ? el.geometry.filter((point: any) => Number.isFinite(point?.lat) && Number.isFinite(point?.lon))
            .map((point: any): LatLng => [point.lat, point.lon])
          : (el.nodes ?? [])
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
        else if (el.bounds) coords = [(el.bounds.minlat + el.bounds.maxlat) / 2, (el.bounds.minlon + el.bounds.maxlon) / 2];
        if (coords) pois.push({ name: tags.name, type: String(poiType), coords });
      }
    }

    return { streets, pois, roads };
  } catch {
    return { streets: [], pois: [], error: true, errorMessage: "Não foi possível concluir a busca de ruas. Verifique sua conexão e tente novamente; seu desenho foi mantido." };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function fetchStreetsAndPOIs(boundaryCoords: LatLng[]): Promise<OsmData> {
  if (!boundaryCoords || boundaryCoords.length < 3) return { streets: [], pois: [], error: true };
  const primary = await fetchFromEndpoint(boundaryCoords, "https://overpass-api.de/api/interpreter");
  if (!primary.error) return primary;
  // The owner authorized this destination for the drawn boundary only.
  return fetchFromEndpoint(boundaryCoords, "https://overpass.private.coffee/api/interpreter");
}
