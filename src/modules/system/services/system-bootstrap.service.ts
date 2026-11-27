import { Injectable } from '@nestjs/common';

/** Schema is applied by numbered TypeORM migrations. Kept so SystemModule can seed later. */
@Injectable()
export class SystemBootstrapService {
  async applySchema() {}
}
