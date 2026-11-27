import { SetMetadata } from '@nestjs/common';
import type { IndustryModule } from '../constants/industry.constants.js';

export const REQUIRE_MODULES_KEY = 'require_modules';

/** Hide the handler when the tenant's enabled_modules list does not include every code. */
export const RequireModules = (...modules: IndustryModule[]) =>
  SetMetadata(REQUIRE_MODULES_KEY, modules);
