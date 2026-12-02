import type { Knex } from "knex";
import { FileReferences } from "../../core/storage/index.js";
import {
  HolidaysRepository,
  OrganizationProfileRepository,
  SitesRepository,
} from "./repository/index.js";

/** Every repository the site module uses, bound to one Knex (the app DB or a transaction). */
export interface SiteRepos {
  sites: SitesRepository;
  holidays: HolidaysRepository;
  organization: OrganizationProfileRepository;
  /** Uploaded files the organisation logo may point at. */
  files: FileReferences;
}

export function createSiteRepos(db: Knex): SiteRepos {
  return {
    sites: new SitesRepository(db),
    holidays: new HolidaysRepository(db),
    organization: new OrganizationProfileRepository(db),
    files: new FileReferences(db),
  };
}
