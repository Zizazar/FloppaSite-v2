import { CONFIG } from "@/lib/config";
import { distanceKm, type Point } from "./distance";
import cities from "./cities.json";

export type Location = Point & { id: string } & (
  | { provider: "google"; panoId: string; heading?: number }
  | { provider: "mapillary"; imageId: string }
);

export interface ViewerProps<P extends Location["provider"]> {
  location: Extract<Location, { provider: P }>;
  resetKey: number;
  onError: () => void;
}

const { provider, key } = CONFIG.geoCaptcha;

function validPoint({ lat, lng }: Point) {
  return Number.isFinite(lat) && Math.abs(lat) <= 90 &&
    Number.isFinite(lng) && Math.abs(lng) <= 180;
}

interface ImageData {
  id: string;
  is_pano: boolean;
  camera_type: string;
  sequence: string;
  merge_cc: number;
  captured_at: number;
  width: number;
  quality_score: number | null;
  computed_geometry: { coordinates: number[] };
}

function coordinates(image: ImageData) {
  const [lng, lat] = image.computed_geometry.coordinates;
  return { lat, lng };
}

async function mapillary({ lat, lng }: Point, exclude: string, signal: AbortSignal): Promise<Location | null> {
  const params = new URLSearchParams({
    bbox: [lng - 0.01, lat - 0.01, lng + 0.01, lat + 0.01].join(","),
    fields: "id,is_pano,camera_type,sequence,merge_cc,captured_at,width,quality_score,computed_geometry",
    is_pano: "true",
    limit: "80",
  });
  const response = await fetch(`https://graph.mapillary.com/images?${params}`, {
    headers: { Authorization: `OAuth ${key}` },
    signal,
  });
  const { data, error } = await response.json();
  // Слишком плотный участок может превысить лимит поиска Graph API.
  if (error?.message?.includes("smaller bbox")) return null;
  if (!response.ok || !Array.isArray(data)) throw new Error("Mapillary недоступен");

  const images = (data as ImageData[]).filter(image =>
    image.is_pano && ["spherical", "equirectangular"].includes(image.camera_type) &&
    image.sequence && image.id && image.merge_cc && image.computed_geometry?.coordinates &&
    validPoint(coordinates(image))
  ).sort((a, b) => a.sequence.localeCompare(b.sequence) || a.captured_at - b.captured_at);
  // По два перехода в каждую сторону. Пространственные стрелки MapillaryJS
  // строятся для связанных сферических кадров на расстоянии от 0,1 до 20 м.
  const candidates = images.filter((image, index) => {
    if (index < 2 || index + 2 >= images.length || image.id === exclude) return false;
    if (!image.width || image.width < 4096 || (image.quality_score != null && image.quality_score < 0.6)) return false;
    for (let i = index - 2; i < index + 2; i++) {
      const a = images[i], b = images[i + 1];
      if (a.sequence !== b.sequence) return false;
      const meters = distanceKm(coordinates(a), coordinates(b)) * 1000;
      if (meters < 0.1 || meters > 20) return false;
    }
    return true;
  });
  if (!candidates.length) return null;
  const image = candidates[Math.floor(Math.random() * candidates.length)];
  return { provider: "mapillary", id: image.id, imageId: image.id, ...coordinates(image) };
}

async function google({ lat, lng }: Point, exclude: string, signal: AbortSignal): Promise<Location | null> {
  // Embed не сообщает координаты найденного кадра. Сначала получаем точный pano_id.
  const params = new URLSearchParams({ location: `${lat},${lng}`, radius: "2000", source: "outdoor", key });
  const response = await fetch(`https://maps.googleapis.com/maps/api/streetview/metadata?${params}`, { signal });
  const { status, location, pano_id: id } = await response.json();
  if (status === "ZERO_RESULTS" || status === "NOT_FOUND") return null;
  if (!response.ok || status !== "OK") throw new Error("Street View недоступен");
  if (!id || id === exclude || !location || !validPoint(location)) return null;
  return { provider: "google", id, panoId: id, lat: location.lat, lng: location.lng };
}

export async function findLocation(exclude: string, signal: AbortSignal): Promise<Location> {
  if (provider === "off" || !key) throw new Error("Геокапча отключена");
  const search = provider === "mapillary" ? mapillary : google;
  // Natural Earth Populated Places: только центры областей поиска, без ID панорам.
  const remaining = [...cities];
  for (let attempt = 0; attempt < 8 && remaining.length; attempt++) {
    signal.throwIfAborted();
    const [[lng, lat]] = remaining.splice(Math.floor(Math.random() * remaining.length), 1);
    const offset = () => (Math.random() - 0.5) * 0.04;
    const result = await search({ lat: lat + offset(), lng: lng + offset() }, exclude, signal);
    if (result) return result;
  }
  throw new Error("Нет подходящей панорамы");
}
