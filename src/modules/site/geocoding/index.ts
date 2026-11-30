import type { GeocoderConfig } from "../../../config.js";
import { DisabledGeocoder, type Geocoder } from "./geocoder.js";
import { NominatimGeocoder } from "./nominatim-geocoder.js";

export { DisabledGeocoder, GeocoderUnavailableError } from "./geocoder.js";
export type { Geocoder, GeocodeHit } from "./geocoder.js";
export { NominatimGeocoder } from "./nominatim-geocoder.js";

export function createGeocoder(config: GeocoderConfig): Geocoder {
  return config.provider === "nominatim"
    ? new NominatimGeocoder({ url: config.url, userAgent: config.userAgent })
    : new DisabledGeocoder();
}
