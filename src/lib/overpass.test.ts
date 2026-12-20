import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchStreetsAndPOIs } from "./overpass";

afterEach(() => vi.unstubAllGlobals());

describe("road network for block generation", () => {
  it("fetches unnamed streets in the same request, without treating bridges as block boundaries", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ elements: [
      { type: "node", id: 1, lat: -15, lon: -47 },
      { type: "node", id: 2, lat: -15.01, lon: -47.01 },
      { type: "way", tags: { highway: "residential" }, nodes: [1, 2] },
      { type: "way", tags: { highway: "primary", name: "Ponte", bridge: "yes" }, nodes: [1, 2] },
      { type: "node", tags: { name: "Escola", amenity: "school" }, lat: -15, lon: -47 },
    ] })));
    vi.stubGlobal("fetch", fetchMock);
    const result = await fetchStreetsAndPOIs([[-15, -47], [-15.02, -47], [-15, -47.02]]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const query = fetchMock.mock.calls[0][1].body as string;
    expect(query).toContain('[timeout:25]');
    expect(query).toContain('service|pedestrian');
    expect(query).not.toContain('$"]["name"]');
    expect(result.roads).toHaveLength(1);
    expect(result.streets.map((street) => street.name)).toEqual(["Ponte"]);
    expect(result.pois.map((poi) => poi.name)).toEqual(["Escola"]);
  });
});