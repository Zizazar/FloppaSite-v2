export interface Point {
  lat: number;
  lng: number;
}

export function normalizeLongitude(lng: number) {
  return lng >= -180 && lng < 180 ? lng : ((lng + 180) % 360 + 360) % 360 - 180;
}

const rad = Math.PI / 180;

export function distanceKm(a: Point, b: Point) {
  const dLat = (b.lat - a.lat) * rad;
  const dLng = normalizeLongitude(b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}
