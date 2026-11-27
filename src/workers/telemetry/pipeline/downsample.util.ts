export interface TrackPoint {
  lat: number;
  lng: number;
  recordedAt: Date;
}

/**
 * TEL-11 — Douglas-Peucker simplification so playback of a full day (~8,000
 * points) stays smooth. Treats lat/lng as a flat plane, which is accurate
 * enough at city scale (the distances involved are a few km at most).
 */
export function downsampleDouglasPeucker(points: TrackPoint[], toleranceDegrees: number): TrackPoint[] {
  if (points.length <= 2) return points;

  const keep = new Array(points.length).fill(false);
  keep[0] = true;
  keep[points.length - 1] = true;
  simplifySegment(points, 0, points.length - 1, toleranceDegrees, keep);

  return points.filter((_, i) => keep[i]);
}

function simplifySegment(
  points: TrackPoint[],
  startIdx: number,
  endIdx: number,
  tolerance: number,
  keep: boolean[],
): void {
  if (endIdx <= startIdx + 1) return;

  let maxDist = 0;
  let maxIdx = -1;
  const start = points[startIdx];
  const end = points[endIdx];

  for (let i = startIdx + 1; i < endIdx; i += 1) {
    const dist = perpendicularDistance(points[i], start, end);
    if (dist > maxDist) {
      maxDist = dist;
      maxIdx = i;
    }
  }

  if (maxDist > tolerance && maxIdx !== -1) {
    keep[maxIdx] = true;
    simplifySegment(points, startIdx, maxIdx, tolerance, keep);
    simplifySegment(points, maxIdx, endIdx, tolerance, keep);
  }
}

function perpendicularDistance(point: TrackPoint, lineStart: TrackPoint, lineEnd: TrackPoint): number {
  const dx = lineEnd.lat - lineStart.lat;
  const dy = lineEnd.lng - lineStart.lng;

  if (dx === 0 && dy === 0) {
    return Math.hypot(point.lat - lineStart.lat, point.lng - lineStart.lng);
  }

  const t = ((point.lat - lineStart.lat) * dx + (point.lng - lineStart.lng) * dy) / (dx * dx + dy * dy);
  const clampedT = Math.max(0, Math.min(1, t));
  const projLat = lineStart.lat + clampedT * dx;
  const projLng = lineStart.lng + clampedT * dy;

  return Math.hypot(point.lat - projLat, point.lng - projLng);
}

/** Alternative: keep at most one point per N seconds — simpler, used when a time budget matters more than shape fidelity. */
export function downsampleByInterval(points: TrackPoint[], minIntervalSeconds: number): TrackPoint[] {
  if (points.length === 0) return [];

  const out: TrackPoint[] = [points[0]];
  let lastKept = points[0].recordedAt.getTime();

  for (let i = 1; i < points.length; i += 1) {
    const t = points[i].recordedAt.getTime();
    if ((t - lastKept) / 1000 >= minIntervalSeconds) {
      out.push(points[i]);
      lastKept = t;
    }
  }

  if (out[out.length - 1] !== points[points.length - 1]) out.push(points[points.length - 1]);
  return out;
}
