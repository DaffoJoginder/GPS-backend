import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';

/** Tenant-side view of devices allocated to this org, with online status (FLT-03). */
export class ListTenantDevicesDto extends PaginationQueryDto {}
