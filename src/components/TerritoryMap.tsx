import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import * as turf from "@turf/turf";
import { toPng } from "html-to-image";
import jsPDF from "jspdf";
import { Search, Pencil, Sparkles, Download, FileImage, FileText, Trash2, Check, X, MousePointer2, AlertTriangle, Loader2, MapPin, RefreshCw, Route, Undo2 } from "lucide-react";
import { fetchStreetsAndPOIs } from "@/lib/overpass";
import type { OsmData, OsmStreet } from "@/lib/overpass";
import { assignStreetsAndPOIs } from "@/lib/assignToTerritory";
import { insertVertex, openVertices } from "@/lib/blockTerritories";
import { splitIntoSquares } from "@/lib/squareTerritories";
import { undoDrawingPoint } from "@/lib/drawingPoints";
import { removeTerritory } from "@/lib/territoryDeletion";

type LatLng = [number, number];
type Territory = {
  id: number;
  number: number;
  color: string;
  coords: LatLng[]; // [lat, lng]
  streetNames?: string[];
  pois?: { name: string; type: string }[];
};


const PALETTE = [
  "#ef4444", "#f97316", "#f59e0b", "#eab308", "#84cc16", "#22c55e",
  "#10b981", "#14b8a6", "#06b6d4", "#0ea5e9", "#3b82f6", "#6366f1",
  "#8b5cf6", "#a855f7", "#d946ef", "#ec4899", "#f43f5e", "#78716c",
  "#0891b2", "#65a30d", "#ca8a04", "#c2410c", "#be123c", "#9333ea",
  "#0d9488", "#4d7c0f", "#b45309", "#7c2d12", "#831843", "#4c1d95",
];

function colorFor(i: number) {
  return PALETTE[i % PALETTE.length];
}

// Convert leaflet latlng array to turf polygon (lng,lat)
function toTurf(coords: LatLng[]) {
  const ring = coords.map(([lat, lng]) => [lng, lat]);
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) ring.push(first);
  return turf.polygon([ring]);
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;",
    };
    return entities[char] ?? char;
  });
}

function streetLabelPoint(
  line: ReturnType<typeof turf.lineString>,
  boundaryPoly: ReturnType<typeof turf.polygon>,
): LatLng | null {
  const length = turf.length(line);
  if (length <= 0) return null;

  const midpoint = turf.along(line, length / 2).geometry.coordinates;
  if (turf.booleanPointInPolygon(midpoint, boundaryPoly)) {
    return [midpoint[1], midpoint[0]];
  }

  // A street can cross the boundary. In that case, label its longest inside part.
  try {
    const pieces = turf.lineSplit(line, boundaryPoly);
    let best: { point: LatLng; length: number } | null = null;
    for (const piece of pieces.features) {
      const pieceLength = turf.length(piece);
      if (pieceLength <= 0) continue;
      const point = turf.along(piece, pieceLength / 2).geometry.coordinates;
      if (
        turf.booleanPointInPolygon(point, boundaryPoly) &&
        (!best || pieceLength > best.length)
      ) {
        best = { point: [point[1], point[0]], length: pieceLength };
      }
    }
    if (best) return best.point;
  } catch {
    // Fall back to an inside vertex if Turf cannot split this geometry.
  }

  const insideVertex = line.geometry.coordinates.find(([lng, lat]) =>
    turf.booleanPointInPolygon([lng, lat], boundaryPoly),
  );
  return insideVertex ? [insideVertex[1], insideVertex[0]] : null;
}

function buildStreetLabels(streets: OsmStreet[], boundary: LatLng[]) {
  const boundaryPoly = toTurf(boundary);
  const longestByName = new Map<
    string,
    { line: ReturnType<typeof turf.lineString>; length: number }
  >();

  for (const street of streets) {
    if (street.coords.length < 2 || !street.name.trim()) continue;
    try {
      const line = turf.lineString(street.coords.map(([lat, lng]) => [lng, lat]));
      if (!turf.booleanIntersects(line, boundaryPoly)) continue;
      const length = turf.length(line);
      const name = street.name.trim();
      const current = longestByName.get(name);
      if (!current || length > current.length) longestByName.set(name, { line, length });
    } catch {
      // Ignore malformed geometries without blocking the other labels.
    }
  }

  const labels: { name: string; position: LatLng }[] = [];
  for (const [name, { line }] of longestByName) {
    const position = streetLabelPoint(line, boundaryPoly);
    if (position) labels.push({ name, position });
  }
  return labels;
}

function poiEmoji(type: string) {
  const icons: Record<string, string> = {
    school: "🏫",
    kindergarten: "🏫",
    college: "🎓",
    university: "🎓",
    hospital: "🏥",
    clinic: "🏥",
    doctors: "🏥",
    pharmacy: "💊",
    restaurant: "🍽️",
    fast_food: "🍔",
    cafe: "☕",
    bakery: "🥖",
    supermarket: "🛒",
    convenience: "🏪",
    marketplace: "🛒",
    bank: "🏦",
    atm: "🏦",
    fuel: "⛽",
    parking: "🅿️",
    place_of_worship: "⛪",
    church: "⛪",
    mosque: "🕌",
    synagogue: "🕍",
    temple: "🛕",
    police: "🚓",
    fire_station: "🚒",
    post_office: "📮",
    library: "📚",
    park: "🌳",
    playground: "🛝",
    sports_centre: "⚽",
    pitch: "⚽",
    stadium: "🏟️",
    hotel: "🏨",
    museum: "🖼️",
    theatre: "🎭",
    cinema: "🎬",
    bus_station: "🚌",
    bus_stop: "🚌",
  };
  return icons[type] ?? "📍";
}

type Mode = "idle" | "drawing";

export default function TerritoryMap() {
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const drawLayerRef = useRef<L.LayerGroup | null>(null);
  const territoriesLayerRef = useRef<L.LayerGroup | null>(null);
  const boundaryLayerRef = useRef<L.LayerGroup | null>(null);
  const editHandlesRef = useRef<L.LayerGroup | null>(null);
  const osmLabelsLayerRef = useRef<L.LayerGroup | null>(null);
  const osmCacheRef = useRef<{ boundary: LatLng[] | null; data: OsmData | null }>({ boundary: null, data: null });

  const [mode, setMode] = useState<Mode>("idle");
  const [drawPoints, setDrawPoints] = useState<LatLng[]>([]);
  const [boundary, setBoundary] = useState<LatLng[] | null>(null);
  const [territories, setTerritories] = useState<Territory[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [showGenDialog, setShowGenDialog] = useState(false);
  const [genCount, setGenCount] = useState(15);
  const [search, setSearch] = useState("");
  const [searching, setSearching] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [osmLoading, setOsmLoading] = useState(false);
  const [osmError, setOsmError] = useState(false);
  const [osmErrorMessage, setOsmErrorMessage] = useState("");
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [generationNotice, setGenerationNotice] = useState<string | null>(null);
  const requestIdRef = useRef(0);
  const [osmData, setOsmData] = useState<OsmData | null>(null);
  const [showStreetLabels, setShowStreetLabels] = useState(true);
  const [showPoiLabels, setShowPoiLabels] = useState(true);
  const [mapZoom, setMapZoom] = useState(13);

  const selectTerritory = (territory: Territory) => {
    setSelectedId(territory.id);
    mapRef.current?.fitBounds(L.latLngBounds(territory.coords), {
      animate: false,
      paddingTopLeft: [40, 110],
      paddingBottomRight: [330, 140],
      maxZoom: 18,
    });
  };

  // Init map
  useEffect(() => {
    if (!mapEl.current || mapRef.current) return;
    const map = L.map(mapEl.current, {
      center: [-15.7942, -47.8822],
      zoom: 13,
      zoomControl: false,
    });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap",
      maxZoom: 19,
    }).addTo(map);
    L.control.zoom({ position: "bottomright" }).addTo(map);
    mapRef.current = map;
    drawLayerRef.current = L.layerGroup().addTo(map);
    boundaryLayerRef.current = L.layerGroup().addTo(map);
    territoriesLayerRef.current = L.layerGroup().addTo(map);
    editHandlesRef.current = L.layerGroup().addTo(map);
    osmLabelsLayerRef.current = L.layerGroup().addTo(map);
    const onZoomEnd = () => setMapZoom(map.getZoom());
    map.on("zoomend", onZoomEnd);
    setMapZoom(map.getZoom());
    return () => {
      map.off("zoomend", onZoomEnd);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Click handler for drawing
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const onClick = (e: L.LeafletMouseEvent) => {
      if (mode !== "drawing") return;
      setDrawPoints((pts) => [...pts, [e.latlng.lat, e.latlng.lng]]);
    };
    map.on("click", onClick);
    return () => { map.off("click", onClick); };
  }, [mode]);

  // Render draw-in-progress
  useEffect(() => {
    const layer = drawLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    if (drawPoints.length === 0) return;
    drawPoints.forEach((p, i) => {
      L.circleMarker(p, {
        radius: 5, color: "#0ea5e9", weight: 2, fillColor: "#fff", fillOpacity: 1,
      }).addTo(layer);
      if (i === 0 && drawPoints.length >= 3) {
        L.circleMarker(p, {
          radius: 9, color: "#0ea5e9", weight: 2, fillColor: "#0ea5e9", fillOpacity: 0.3,
        }).addTo(layer);
      }
    });
    if (drawPoints.length >= 2) {
      L.polyline(drawPoints, { color: "#0ea5e9", weight: 2, dashArray: "6 4" }).addTo(layer);
    }
    if (drawPoints.length >= 3) {
      L.polygon(drawPoints, { color: "#0ea5e9", weight: 2, fillColor: "#0ea5e9", fillOpacity: 0.1 }).addTo(layer);
    }
  }, [drawPoints]);

  // Render boundary
  useEffect(() => {
    const layer = boundaryLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    if (!boundary) return;
    L.polygon(boundary, {
      color: "#0f172a", weight: 2.5, fillOpacity: territories.length ? 0 : 0.05, fillColor: "#0f172a",
    }).addTo(layer);
  }, [boundary, territories.length]);

  // Render territories
  useEffect(() => {
    const layer = territoriesLayerRef.current;
    const map = mapRef.current;
    if (!layer || !map) return;
    layer.clearLayers();
    territories.forEach((t) => {
      const isSelected = t.id === selectedId;
      const sparse = t.streetNames != null && t.streetNames.length === 0;
      const poly = L.polygon(t.coords, {
        color: isSelected ? "#0f172a" : t.color,
        weight: isSelected ? 3 : 1.5,
        dashArray: sparse ? "6 5" : undefined,
        fillColor: t.color,
        fillOpacity: isSelected ? 0.55 : 0.4,
      }).addTo(layer);

      poly.on("click", (e) => {
        L.DomEvent.stopPropagation(e);
        if (!isSelected) selectTerritory(t);
      });
      const c = turf.centroid(toTurf(t.coords)).geometry.coordinates;
      const icon = L.divIcon({
        className: "territory-label",
        html: `<div class="tlabel">${t.number}</div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });
      const numberMarker = L.marker([c[1], c[0]], { icon, title: `Editar território ${t.number}` })
        .addTo(layer)
        .on("click", () => { if (!isSelected) selectTerritory(t); });
      numberMarker.getElement()?.setAttribute("aria-label", `Editar território ${t.number}`);
    });
  }, [territories, selectedId]);

  // Render street names and POIs directly on the map.
  useEffect(() => {
    const layer = osmLabelsLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    if (!boundary || !osmData) return;

    if (showStreetLabels && mapZoom >= 15) {
      const labels = buildStreetLabels(osmData.streets, boundary);
      labels.forEach(({ name, position }) => {
        const icon = L.divIcon({
          className: "street-label-icon",
          html: `<span class="street-name-label">${escapeHtml(name)}</span>`,
          iconSize: [0, 0],
          iconAnchor: [0, 0],
        });
        L.marker(position, { icon, interactive: false, keyboard: false }).addTo(layer);
      });
    }

    if (showPoiLabels && mapZoom >= 16) {
      const boundaryPoly = toTurf(boundary);
      osmData.pois.forEach((poi) => {
        if (!poi.name.trim()) return;
        const point = turf.point([poi.coords[1], poi.coords[0]]);
        if (!turf.booleanPointInPolygon(point, boundaryPoly)) return;
        const name = escapeHtml(poi.name);
        const icon = L.divIcon({
          className: "poi-label-icon",
          html: `<div class="poi-map-label"><span class="poi-map-icon">${poiEmoji(poi.type)}</span><span class="poi-map-name">${name}</span></div>`,
          iconSize: [0, 0],
          iconAnchor: [0, 0],
        });
        L.marker(poi.coords, { icon, interactive: false, keyboard: false }).addTo(layer);
      });
    }
  }, [boundary, osmData, showStreetLabels, showPoiLabels, mapZoom]);

  // Edit handles for selected territory
  useEffect(() => {
    const layer = editHandlesRef.current;
    const map = mapRef.current;
    if (!layer || !map) return;
    layer.clearLayers();
    if (selectedId == null) return;
    const t = territories.find((x) => x.id === selectedId);
    if (!t) return;
    const vertices = openVertices(t.coords);
    let editedCoords = vertices.map((coord): LatLng => [...coord]);
    const preview = L.polygon(editedCoords, {
      color: "#0f172a", weight: 3, fillOpacity: 0, interactive: false,
    }).addTo(layer);
    vertices.forEach((pt, idx) => {
      const marker = L.marker(pt, {
        draggable: true,
        title: `Ponto ${idx + 1} do território ${t.number}`,
        icon: L.divIcon({
          className: "vertex-handle",
          html: `<div class="vh"></div>`,
          iconSize: [14, 14],
          iconAnchor: [7, 7],
        }),
      }).addTo(layer);
      marker.getElement()?.setAttribute("aria-label", `Ponto ${idx + 1} do território ${t.number}`);
      marker.on("drag", (e: L.LeafletEvent) => {
        const ll = (e.target as L.Marker).getLatLng();
        editedCoords = editedCoords.map((coord, i) => i === idx ? [ll.lat, ll.lng] : coord);
        preview.setLatLngs(editedCoords);
      });
      marker.on("dragend", () => {
        setTerritories((prev) => {
          const updated = prev.map((x) => x.id === t.id ? { ...x, coords: editedCoords } : x);
          return osmData ? assignStreetsAndPOIs(updated, osmData) : updated;
        });
      });
    });
    vertices.forEach((pt, edge) => {
      const next = vertices[(edge + 1) % vertices.length];
      const title = `Adicionar ponto após o ponto ${edge + 1} do território ${t.number}`;
      const marker = L.marker([(pt[0] + next[0]) / 2, (pt[1] + next[1]) / 2], {
        title,
        icon: L.divIcon({ className: "vertex-handle", html: '<div class="vh vh-add">+</div>', iconSize: [18, 18], iconAnchor: [9, 9] }),
      }).addTo(layer);
      marker.getElement()?.setAttribute("aria-label", title);
      marker.on("click", (event) => {
        L.DomEvent.stopPropagation(event);
        setTerritories((prev) => prev.map((territory) => territory.id === t.id
          ? { ...territory, coords: insertVertex(territory.coords, edge) } : territory));
      });
    });
  }, [selectedId, territories, osmData]);

  const startDraw = () => {
    requestIdRef.current++;
    setOsmLoading(false);
    setGenerationError(null);
    setGenerationNotice(null);
    setMode("drawing");
    setDrawPoints([]);
    setBoundary(null);
    setTerritories([]);
    setSelectedId(null);
    setOsmData(null);
    setOsmError(false);
  };

  const finishDraw = () => {
    if (drawPoints.length < 3) return;
    setBoundary(drawPoints);
    setDrawPoints([]);
    setMode("idle");
    const map = mapRef.current;
    if (map) map.fitBounds(L.latLngBounds(drawPoints), { padding: [40, 40] });
  };

  const cancelDraw = () => {
    setMode("idle");
    setDrawPoints([]);
  };

  const clearAll = () => {
    requestIdRef.current++;
    setGenerationError(null);
    setGenerationNotice(null);
    setBoundary(null);
    setTerritories([]);
    setDrawPoints([]);
    setSelectedId(null);
    setMode("idle");
    setOsmData(null);
    setOsmError(false);
    setOsmLoading(false);
  };

  const generate = () => {
    if (!boundary) return;
    requestIdRef.current++;
    setOsmLoading(false);
    setGenerationError(null);
    setOsmError(false);
    const cached = osmCacheRef.current;
    const data = cached.data && JSON.stringify(boundary) === JSON.stringify(cached.boundary)
      ? cached.data : null;
    setOsmData(data);
    const result = splitIntoSquares(boundary, genCount);
    if (result.error) {
      setGenerationError(result.error);
      return;
    }
    const generated = result.coords.map((coords, i): Territory => ({
      id: i + 1, number: i + 1, color: colorFor(i), coords,
    }));
    setTerritories(data ? assignStreetsAndPOIs(generated, data) : generated);
    setGenerationNotice(`${genCount} territórios gerados com divisões mais quadradas, recortadas pelo contorno. Os limites não seguem as ruas; ajuste os pontos se desejar.`);
    setSelectedId(null);
    setShowGenDialog(false);
  };

  const retryFetchOSM = async () => {
    if (!boundary || osmLoading) return;
    const requestId = ++requestIdRef.current;
    setOsmLoading(true);
    setOsmError(false);
    const data = await fetchStreetsAndPOIs(boundary);
    if (requestId !== requestIdRef.current) return;
    setOsmLoading(false);
    if (data.error) {
      setOsmError(true);
      setOsmErrorMessage(data.errorMessage ?? "Não foi possível buscar dados do OpenStreetMap. Tente novamente.");
      return;
    }
    osmCacheRef.current = { boundary, data };
    setOsmData(data);
    setTerritories((prev) => assignStreetsAndPOIs(prev, data));
  };

  const doSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!search.trim()) return;
    setSearching(true);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(search)}`,
      );
      const data = await res.json();
      if (data && data[0] && mapRef.current) {
        const { lat, lon, boundingbox } = data[0];
        if (boundingbox) {
          const [s, n, w, e] = boundingbox.map(parseFloat);
          mapRef.current.fitBounds([[s, w], [n, e]]);
        } else {
          mapRef.current.setView([parseFloat(lat), parseFloat(lon)], 14);
        }
      }
    } finally {
      setSearching(false);
    }
  };

  const captureMap = async () => {
    const el = mapEl.current!;
    await document.fonts.ready;
    await new Promise((r) => setTimeout(r, 500));
    // Leaflet divIcons are regular map DOM nodes, so html-to-image includes them.
    return await toPng(el, {
      cacheBust: true,
      pixelRatio: 2,
      backgroundColor: "#ffffff",
      filter: (node) => {
        // skip leaflet controls to keep export clean
        if (node instanceof HTMLElement && node.classList?.contains("leaflet-control-container")) return false;
        return true;
      },
    });
  };

  const triggerDownload = (dataUrl: string, filename: string) => {
    const link = document.createElement("a");
    link.download = filename;
    link.href = dataUrl;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const exportPNG = async () => {
    setExportOpen(false);
    try {
      const dataUrl = await captureMap();
      triggerDownload(dataUrl, "territorios.png");
    } catch (err) {
      console.error("PNG export failed", err);
      alert("Não foi possível exportar o PNG. Tente novamente.");
    }
  };

  const exportPDF = async () => {
    setExportOpen(false);
    try {
      const dataUrl = await captureMap();
      const img = new Image();
      img.src = dataUrl;
      await new Promise((r) => { img.onload = r; });
      const w = img.width, h = img.height;
      const pdf = new jsPDF({ orientation: w > h ? "l" : "p", unit: "px", format: [w, h] });
      pdf.addImage(dataUrl, "PNG", 0, 0, w, h);
      pdf.save("territorios.pdf");
    } catch (err) {
      console.error("PDF export failed", err);
      alert("Não foi possível exportar o PDF. Tente novamente.");
    }
  };

  const selected = territories.find((t) => t.id === selectedId);

  const deleteSelectedTerritory = () => {
    if (!selected || !window.confirm(`Excluir o território ${selected.number}? Os outros territórios serão mantidos.`)) return;
    setTerritories((current) => removeTerritory(current, selected.id));
    setSelectedId(null);
    setGenerationNotice(null);
  };

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-background">
      <div ref={mapEl} className="absolute inset-0 z-0" />
      {generationNotice && <div role="status" className="absolute left-4 top-24 z-[500] max-w-xs rounded-xl bg-white/95 p-3 text-xs text-slate-700 shadow-lg backdrop-blur-sm">{generationNotice}</div>}

      {/* Top bar */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-[500] flex items-start justify-between gap-3 p-4">
        <div className="pointer-events-auto flex items-center gap-3">
          <div className="flex items-center gap-2 rounded-2xl bg-white/95 px-3 py-2 shadow-lg backdrop-blur">
            <div className="grid h-8 w-8 place-items-center rounded-lg bg-slate-900 text-white">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="pr-1">
              <div className="text-sm font-semibold leading-none text-slate-900">Territory AI</div>
              <div className="text-[10px] leading-tight text-slate-500">Divisão inteligente de territórios</div>
            </div>
          </div>
          <form onSubmit={doSearch} className="flex items-center gap-2 rounded-2xl bg-white/95 px-3 py-2 shadow-lg backdrop-blur">
            <Search className="h-4 w-4 text-slate-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar cidade ou endereço…"
              className="w-72 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
            {searching && <div className="h-3 w-3 animate-spin rounded-full border-2 border-slate-300 border-t-slate-700" />}
          </form>
        </div>

      </div>

      {/* Export button bottom-left */}
      {territories.length > 0 && (
        <div className="pointer-events-auto absolute bottom-6 left-4 z-[500]">
          <div className="relative">
            {exportOpen && (
              <div className="absolute bottom-full left-0 mb-2 w-44 overflow-hidden rounded-xl bg-white shadow-xl">
                <button onClick={exportPNG} className="flex w-full items-center gap-2 px-4 py-2.5 text-sm text-slate-800 hover:bg-slate-50">
                  <FileImage className="h-4 w-4" /> PNG
                </button>
                <button onClick={exportPDF} className="flex w-full items-center gap-2 px-4 py-2.5 text-sm text-slate-800 hover:bg-slate-50">
                  <FileText className="h-4 w-4" /> PDF
                </button>
              </div>
            )}
            <button
              onClick={() => setExportOpen((v) => !v)}
              className="flex items-center gap-2 rounded-2xl bg-white/95 px-4 py-2.5 text-sm font-medium text-slate-900 shadow-lg backdrop-blur hover:bg-white"
            >
              <Download className="h-4 w-4" /> Exportar
            </button>
          </div>
        </div>
      )}

      {/* Bottom center action bar */}
      <div className="pointer-events-none absolute inset-x-0 bottom-6 z-[500] flex justify-center">
        <div className="pointer-events-auto flex items-center gap-2 rounded-2xl bg-white/95 px-2 py-2 shadow-xl backdrop-blur">
          {mode === "drawing" ? (
            <>
              <div className="px-3 py-1.5 text-xs font-medium text-slate-600">
                {drawPoints.length < 3
                  ? `Clique para adicionar pontos (${drawPoints.length}/3 mín.)`
                  : `${drawPoints.length} pontos — clique em Concluir`}
              </div>
              <button
                onClick={() => setDrawPoints(undoDrawingPoint)}
                disabled={drawPoints.length === 0}
                aria-label="Desfazer último ponto"
                title="Desfazer último ponto"
                className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Undo2 className="h-4 w-4" /> Voltar
              </button>
              <button
                onClick={finishDraw}
                disabled={drawPoints.length < 3}
                className="flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
              >
                <Check className="h-4 w-4" /> Concluir
              </button>
              <button onClick={cancelDraw} className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm text-slate-600 hover:bg-slate-100">
                <X className="h-4 w-4" /> Cancelar
              </button>
            </>
          ) : boundary && territories.length === 0 ? (
            <>
              <button
                onClick={() => setShowGenDialog(true)}
                className="flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800"
              >
                <Sparkles className="h-4 w-4" /> Gerar Territórios
              </button>
              <button onClick={startDraw} className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm text-slate-700 hover:bg-slate-100">
                <Pencil className="h-4 w-4" /> Redesenhar
              </button>
              <button onClick={clearAll} className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm text-slate-500 hover:bg-slate-100">
                <Trash2 className="h-4 w-4" />
              </button>
            </>
          ) : territories.length > 0 ? (
            <>
              <div className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600">
                {osmLoading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Buscando ruas e pontos de referência…
                  </>
                ) : osmError ? (
                  <>
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
                    <span>{osmErrorMessage}</span>
                    <button
                      onClick={retryFetchOSM}
                      className="ml-1 flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <RefreshCw className="h-3 w-3" /> Tentar novamente
                    </button>
                  </>
                ) : selected ? (
                  `Editando território ${selected.number} — arraste os pontos`
                ) : (
                  `${territories.length} territórios — clique para editar`
                )}
              </div>

              {!osmData && !osmLoading && !osmError && (
                <button onClick={retryFetchOSM} className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100">
                  <Route className="h-3.5 w-3.5" /> Buscar ruas e referências
                </button>
              )}
              {osmData && (osmData.streets.length > 0 || osmData.pois.length > 0) && (
                <div className="flex items-center gap-1 border-l border-slate-200 pl-1">
                  <button
                    onClick={() => setShowStreetLabels((visible) => !visible)}
                    aria-pressed={showStreetLabels}
                    title="Mostrar ou ocultar nomes das ruas"
                    className={`flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium ${
                      showStreetLabels
                        ? "bg-slate-200 text-slate-900"
                        : "text-slate-400 hover:bg-slate-100"
                    }`}
                  >
                    <Route className="h-3.5 w-3.5" /> Ruas
                  </button>
                  <button
                    onClick={() => setShowPoiLabels((visible) => !visible)}
                    aria-pressed={showPoiLabels}
                    title="Mostrar ou ocultar pontos de referência"
                    className={`flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium ${
                      showPoiLabels
                        ? "bg-slate-200 text-slate-900"
                        : "text-slate-400 hover:bg-slate-100"
                    }`}
                  >
                    <MapPin className="h-3.5 w-3.5" /> Pontos de referência
                  </button>
                </div>
              )}

              <button
                onClick={() => setShowGenDialog(true)}
                className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm text-slate-700 hover:bg-slate-100"
              >
                <Sparkles className="h-4 w-4" /> Regenerar
              </button>
              {selected && (
                <button onClick={() => setSelectedId(null)} className="flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-sm text-white hover:bg-slate-800">
                  <Check className="h-4 w-4" /> Concluir edição
                </button>
              )}
              <button onClick={clearAll} className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm text-slate-500 hover:bg-slate-100">
                <Trash2 className="h-4 w-4" /> Limpar
              </button>
            </>
          ) : (
            <>
              <button
                onClick={startDraw}
                className="flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800"
              >
                <Pencil className="h-4 w-4" /> Desenhar Território
              </button>
              <div className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-slate-500">
                <MousePointer2 className="h-3.5 w-3.5" /> Arraste o mapa e use o zoom livremente
              </div>
            </>
          )}
        </div>
      </div>

      {/* Territory list */}
      {territories.length > 0 && (
        <div className="pointer-events-auto absolute right-4 top-24 z-[500] flex max-h-[70vh] w-72 flex-col overflow-hidden rounded-2xl bg-white/95 shadow-xl backdrop-blur">
          <div className="border-b border-slate-100 px-4 py-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Territórios</div>
            <div className="text-lg font-semibold text-slate-900">{territories.length}</div>
          </div>
          <div className="flex-1 overflow-y-auto p-2">
            {territories.map((t) => {
              const isSel = t.id === selectedId;
              const sparse = t.streetNames != null && t.streetNames.length === 0;
              return (
                <div key={t.id}>
                  <button
                    onClick={() => selectTerritory(t)}
                    aria-pressed={isSel}
                    className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-slate-100 ${
                      isSel ? "bg-slate-100 font-medium" : ""
                    }`}
                  >
                    <span className="h-4 w-4 shrink-0 rounded" style={{ background: t.color }} />
                    <span className="flex-1 text-slate-800">Território {t.number}</span>
                    {sparse && <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500" />}
                    {!sparse && t.streetNames && (
                      <span className="text-[10px] text-slate-400">{t.streetNames.length} ruas</span>
                    )}
                  </button>

                  {isSel && (
                    <div className="mb-2 mt-1 rounded-lg bg-slate-50 px-3 py-2">
                      <button
                        onClick={deleteSelectedTerritory}
                        aria-label={`Excluir território ${t.number}`}
                        className="mb-3 flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-destructive hover:bg-destructive/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Excluir território {t.number}
                      </button>
                      <div className="mb-2 flex items-start gap-1.5 text-xs text-slate-700">
                        <Pencil className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>Clique nos sinais + entre os pontos para adicionar um ponto e arraste-o para desenhar melhor o limite. As alterações são aplicadas ao soltar cada ponto.</span>
                      </div>
                      {sparse && (
                        <div className="mb-2 flex items-start gap-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-[11px] leading-snug text-amber-700">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>Poucas ruas nomeadas nesta área — dados do OpenStreetMap limitados aqui.</span>
                        </div>
                      )}
                      {t.streetNames && t.streetNames.length > 0 && (
                        <>
                          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Ruas</div>
                          <ul className="max-h-40 overflow-y-auto pr-1">
                            {t.streetNames.map((s) => (
                              <li key={s} className="truncate py-0.5 text-xs text-slate-700" title={s}>
                                {s}
                              </li>
                            ))}
                          </ul>
                        </>
                      )}
                      {t.pois && t.pois.length > 0 && (
                        <>
                          <div className="mb-1 mt-2 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                            Pontos de referência
                          </div>
                          <ul className="max-h-40 overflow-y-auto pr-1">
                            {t.pois.map((p, i) => (
                              <li key={`${p.name}-${i}`} className="flex items-center gap-1.5 py-0.5 text-xs text-slate-700">
                                <MapPin className="h-3 w-3 shrink-0 text-slate-400" />
                                <span className="truncate" title={`${p.name} (${p.type})`}>
                                  {p.name}
                                </span>
                                <span className="ml-auto shrink-0 rounded bg-slate-200 px-1 text-[9px] text-slate-600">{p.type}</span>
                              </li>
                            ))}
                          </ul>
                        </>
                      )}
                      {!t.streetNames && !osmLoading && (
                        <div className="text-[11px] text-slate-500">Sem dados de ruas carregados.</div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}


      {/* Generate dialog */}
      {showGenDialog && (
        <div className="fixed inset-0 z-[1000] grid place-items-center bg-slate-900/40 backdrop-blur-sm">
          <div className="w-[380px] rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mb-1 text-lg font-semibold text-slate-900">Gerar Territórios</div>
            <div className="mb-5 text-sm text-slate-500">Gera a quantidade escolhida com divisões mais quadradas, sem depender da busca de ruas. As bordas acompanham o contorno desenhado e podem ser irregulares.</div>
            <input
              type="number"
              aria-label="Quantidade de territórios"
              min={1}
              max={200}
              value={genCount}
              onChange={(e) => setGenCount(Math.max(1, Math.min(200, parseInt(e.target.value) || 1)))}
              className="w-full rounded-xl border border-slate-200 px-4 py-3 text-lg font-medium text-slate-900 focus:border-slate-900 focus:outline-none"
            />
            <div className="mt-3 flex flex-wrap gap-1.5">
              {[10, 15, 20, 25, 30, 40].map((n) => (
                <button
                  key={n}
                  onClick={() => setGenCount(n)}
                  className={`rounded-lg px-3 py-1 text-xs ${genCount === n ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}
                >
                  {n}
                </button>
              ))}
            </div>
            {generationError && <p role="alert" className="mt-4 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">{generationError}</p>}
            <div className="mt-6 flex justify-end gap-2">
              <button onClick={() => { requestIdRef.current++; setOsmLoading(false); setShowGenDialog(false); }} className="rounded-xl px-4 py-2 text-sm text-slate-600 hover:bg-slate-100">
                Cancelar
              </button>
              <button onClick={generate} className="flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50">
                <Sparkles className="h-4 w-4" /> Gerar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
