/** One address match for a site's map pin. */
export interface GeocodeHit {
  address: string;
  latitude: number;
  longitude: number;
}

/**
 * Address search port. The site service only knows this interface;
 * api.router picks the implementation from config (Nominatim, or none),
 * and tests pass a fake. An implementation throws GeocoderUnavailableError
 * when the upstream can't answer.
 */
export interface Geocoder {
  search(query: string): Promise<GeocodeHit[]>;
}

export class GeocoderUnavailableError extends Error {
  constructor(cause?: unknown) {
    super("geocoder unavailable", { cause });
  }
}

/** For GEOCODER_PROVIDER=off: every search is "unavailable". */
export class DisabledGeocoder implements Geocoder {
  async search(): Promise<GeocodeHit[]> {
    throw new GeocoderUnavailableError();
  }
}
