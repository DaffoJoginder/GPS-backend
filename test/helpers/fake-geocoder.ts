import {
  GeocoderUnavailableError,
  type GeocodeHit,
  type Geocoder,
} from "../../src/modules/site/index.js";

/** Geocoder for route tests: answers from a fixed table, or "unavailable" when told to. */
export class FakeGeocoder implements Geocoder {
  queries: string[] = [];
  unavailable = false;

  constructor(private readonly hits: GeocodeHit[] = []) {}

  async search(query: string): Promise<GeocodeHit[]> {
    this.queries.push(query);
    if (this.unavailable) throw new GeocoderUnavailableError();
    return this.hits.filter((hit) =>
      hit.address.toLowerCase().includes(query.toLowerCase()),
    );
  }
}
