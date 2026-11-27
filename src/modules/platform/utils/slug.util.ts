import { PlatformErrorCodes } from '../../../common/constants/error-codes.js';
import { ORG_SLUG_PATTERN, RESERVED_ORG_SLUGS } from '../../../common/constants/platform.constants.js';
import { AppError } from '../../../common/errors/app.error.js';

/**
 * Format + reserved-word check (PLT-01). Uniqueness against `organizations.slug`
 * is a DB concern and is enforced where the row is inserted.
 */
export function assertValidSlugFormat(slug: string): void {
  if (!ORG_SLUG_PATTERN.test(slug)) {
    throw AppError.badRequest(
      PlatformErrorCodes.ORG_SLUG_INVALID,
      'Slug must be 3-30 lowercase letters, digits or hyphens',
    );
  }

  if (RESERVED_ORG_SLUGS.has(slug)) {
    throw AppError.badRequest(PlatformErrorCodes.ORG_SLUG_RESERVED, 'This slug is reserved');
  }
}
