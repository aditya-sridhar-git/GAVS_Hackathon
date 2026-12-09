import { haversineKm } from "./cluster";
import type { Shop } from "./types";
import { round } from "./util";

// Directions between two shops for the neighbour market. The route comes from
// the public OSRM router over OpenStreetMap data (no API key). If it's down we
// fall back to a straight line, and Google Maps always gives turn-by-turn.

export interface Point {
  lat: number;
  lng: number;
}

export interface DirectionsShop {
  id: string;
  name: string;
  address: string;
  point: Point | null;
}

export interface Directions {
  from: DirectionsShop;
  to: DirectionsShop;
  /** [lat, lng] pairs along the road, or just the two ends when not routed. */
  path: [number, number][];
  distance_km: number | null;
  duration_min: number | null;
  /** True when `path` follows roads; false when it's a straight line. */
  routed: boolean;
  google_url: string;
}

/**
 * Road routing server. Off unless OSRM_URL is set: routing sends shop and porter coordinates to
 * that server, so it must be one you run or have a data agreement with (not the public demo).
 * Without it, directions fall back to a straight line plus the Google Maps link.
 */
const osrm = () => process.env.OSRM_URL?.trim() || null;
const cache = new Map<string, { path: [number, number][]; distance_km: number; duration_min: number }>();

export function shopPoint(s: Shop): Point | null {
  return typeof s.lat === "number" && typeof s.lng === "number" ? { lat: s.lat, lng: s.lng } : null;
}

export function shopAddress(s: Shop): string {
  return [s.name, s.locality, s.pincode].filter(Boolean).join(", ");
}

/** Google Maps directions (two-wheeler, as most kirana owners ride). Opens the app on phones. */
export function googleMapsUrl(from: DirectionsShop, to: DirectionsShop): string {
  const at = (s: DirectionsShop) => (s.point ? `${s.point.lat},${s.point.lng}` : s.address);
  const q = new URLSearchParams({ api: "1", origin: at(from), destination: at(to), travelmode: "two-wheeler" });
  return `https://www.google.com/maps/dir/?${q}`;
}

/** Road route via OSRM, cached per pair of points. Null if the router can't be reached. */
export async function roadRoute(a: Point, b: Point, fetchImpl: typeof fetch = fetch): Promise<{ path: [number, number][]; distance_km: number; duration_min: number } | null> {
  const key = [a.lat, a.lng, b.lat, b.lng].map((n) => n.toFixed(5)).join(",");
  const hit = cache.get(key);
  if (hit) return hit;
  const base = osrm();
  if (!base) return null;
  try {
    const url = `${base}/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson`;
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(6000), headers: { "User-Agent": "dukaan-saathi" } });
    if (!res.ok) return null;
    const data = (await res.json()) as { code?: string; routes?: { distance: number; duration: number; geometry: { coordinates: [number, number][] } }[] };
    const r = data.code === "Ok" ? data.routes?.[0] : undefined;
    if (!r) return null;
    const out = {
      path: r.geometry.coordinates.map(([lng, lat]) => [lat, lng] as [number, number]),
      distance_km: round(r.distance / 1000, 1),
      duration_min: Math.max(1, Math.round(r.duration / 60)),
    };
    if (cache.size > 500) cache.clear();
    cache.set(key, out);
    return out;
  } catch {
    return null;
  }
}

export async function directionsBetween(me: Shop, other: Shop, fetchImpl: typeof fetch = fetch): Promise<Directions> {
  const from: DirectionsShop = { id: me.id, name: me.name, address: shopAddress(me), point: shopPoint(me) };
  const to: DirectionsShop = { id: other.id, name: other.name, address: shopAddress(other), point: shopPoint(other) };
  const base = { from, to, google_url: googleMapsUrl(from, to) };
  if (!from.point || !to.point) return { ...base, path: [], distance_km: null, duration_min: null, routed: false };
  const road = await roadRoute(from.point, to.point, fetchImpl);
  if (road) return { ...base, ...road, routed: true };
  return {
    ...base,
    path: [
      [from.point.lat, from.point.lng],
      [to.point.lat, to.point.lng],
    ],
    distance_km: round(haversineKm(from.point, to.point), 1),
    duration_min: null,
    routed: false,
  };
}
