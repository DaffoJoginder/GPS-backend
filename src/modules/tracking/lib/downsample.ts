export interface TrackPoint {
  lat: number;
  lng: number;
  recordedAt: Date;
}

/**
 * Douglas-Peucker simplification (as the old code), treating lat/lng as a
 * plane — fine at city scale. Iterative, so a week of points can't overflow
 * the stack.
 */
export function douglasPeucker<T extends TrackPoint>(
  points: T[],
  tolerance: number,
): T[] {
  if (points.length <= 2) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    let maxDist = 0;
    let maxIdx = -1;
    for (let i = start + 1; i < end; i += 1) {
      const dist = perpendicular(points[i], points[start], points[end]);
      if (dist > maxDist) {
        maxDist = dist;
        maxIdx = i;
      }
    }
    if (maxIdx !== -1 && maxDist > tolerance) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }
  return points.filter((_, i) => keep[i] === 1);
}

function perpendicular(p: TrackPoint, a: TrackPoint, b: TrackPoint): number {
  const dx = b.lat - a.lat;
  const dy = b.lng - a.lng;
  if (dx === 0 && dy === 0) return Math.hypot(p.lat - a.lat, p.lng - a.lng);
  const t = Math.max(
    0,
    Math.min(
      1,
      ((p.lat - a.lat) * dx + (p.lng - a.lng) * dy) / (dx * dx + dy * dy),
    ),
  );
  return Math.hypot(p.lat - (a.lat + t * dx), p.lng - (a.lng + t * dy));
}

/** At most one point per `seconds` (first and last always kept). */
export function byInterval<T extends TrackPoint>(
  points: T[],
  seconds: number,
): T[] {
  if (points.length <= 2) return points;
  const out: T[] = [points[0]];
  let last = points[0].recordedAt.getTime();
  for (let i = 1; i < points.length - 1; i += 1) {
    const t = points[i].recordedAt.getTime();
    if (t - last >= seconds * 1000) {
      out.push(points[i]);
      last = t;
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

/** The playback track: one point per 5 s, then Douglas-Peucker at ~25 m. */
export function simplifyTrack<T extends TrackPoint>(points: T[]): T[] {
  return douglasPeucker(byInterval(points, 5), 0.00025);
}
