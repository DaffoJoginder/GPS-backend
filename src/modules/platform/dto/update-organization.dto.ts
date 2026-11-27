import { PartialType, PickType } from '@nestjs/mapped-types';
import { CreateOrganizationDto } from './create-organization.dto.js';

/** Slug is immutable after creation — it is baked into DNS and existing bookmarks. */
export class UpdateOrganizationDto extends PartialType(
  PickType(CreateOrganizationDto, ['name', 'contactEmail', 'contactPhone'] as const),
) {}
