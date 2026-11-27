import { haversineDistanceMeters } from './geo.util.js';

const VEHICLE_SPEED_KMH = 25;

export function estimateRouteMetrics(points: { latitude: number; longitude: number }[]) {
  let meters = 0;
  for (let i = 1; i < points.length; i += 1) {
    meters += haversineDistanceMeters(
      points[i - 1].latitude,
      points[i - 1].longitude,
      points[i].latitude,
      points[i].longitude,
    );
  }
  const distanceKm = Math.round((meters / 1000) * 100) / 100;
  const durationMinutes = Math.max(1, Math.round((distanceKm / VEHICLE_SPEED_KMH) * 60));
  const polyline = JSON.stringify(points.map((p) => [p.latitude, p.longitude]));
  return { distanceKm, durationMinutes, polyline };
}
