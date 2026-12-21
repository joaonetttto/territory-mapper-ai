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
    const query = new URLSearchParams(fetchMock.mock.calls[0][1].body).get("data")!;
    expect(query).toContain('[timeout:25]');
    expect(query).toContain('service|pedestrian');
    expect(query).toContain('out body geom;');
    expect(query).not.toContain('$"]["name"]');
    expect(result.roads).toHaveLength(1);
    expect(result.streets.map((street) => street.name)).toEqual(["Ponte"]);
    expect(result.pois.map((poi) => poi.name)).toEqual(["Escola"]);
  });
  it("reads direct way geometry without a recursive node response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ elements: [
      { type: "way", tags: { highway: "residential", name: "Rua Central" }, geometry: [{ lat: -15, lon: -47 }, { lat: -15.01, lon: -47.01 }] },
      { type: "way", tags: { name: "Escola", amenity: "school" }, bounds: { minlat: -15.02, maxlat: -15, minlon: -47.02, maxlon: -47 } },
    ] }))));
    const result = await fetchStreetsAndPOIs([[-15, -47], [-15.02, -47], [-15, -47.02]]);
    expect(result.error).toBeUndefined();
    expect(result.roads).toHaveLength(1);
    expect(result.streets[0].coords).toEqual([[-15, -47], [-15.01, -47.01]]);
    expect(result.pois[0].coords[0]).toBeCloseTo(-15.01, 8);
    expect(result.pois[0].coords[1]).toBeCloseTo(-47.01, 8);
  });
  it("does not treat incomplete Overpass replies as a successful empty cache", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => new Response(JSON.stringify({ remark: "runtime error: timeout", elements: [] }))));
    const result = await fetchStreetsAndPOIs([[-15, -47], [-15.02, -47], [-15, -47.02]]);
    expect(result.error).toBe(true);
    expect(result.errorMessage).toContain("não concluiu");
  });
  it("uses the authorized alternative only after the primary fails", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("unavailable", { status: 502 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ elements: [
        { type: "way", tags: { highway: "residential", name: "Rua Alternativa" }, geometry: [{ lat: -15, lon: -47 }, { lat: -15.01, lon: -47.01 }] },
      ] })));
    vi.stubGlobal("fetch", fetchMock);
    const result = await fetchStreetsAndPOIs([[-15, -47], [-15.02, -47], [-15, -47.02]]);
    expect(result.error).toBeUndefined();
    expect(result.streets[0].name).toBe("Rua Alternativa");
    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
      "https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter",
    ]);
    expect(fetchMock.mock.calls[0][1].body).toBe(fetchMock.mock.calls[1][1].body);
  });
  it("returns an actionable error when both servers fail", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("unavailable", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await fetchStreetsAndPOIs([[-15, -47], [-15.02, -47], [-15, -47.02]]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.error).toBe(true);
    expect(result.errorMessage).toContain("Seu desenho foi mantido");
  });
});