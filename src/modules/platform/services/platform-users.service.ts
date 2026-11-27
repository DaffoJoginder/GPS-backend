import { Inject, Injectable } from '@nestjs/common';
import { RbacErrorCodes } from '../../../common/constants/error-codes.js';
import { paginate, parseSort } from '../../../common/dto/pagination.dto.js';
import { AppError } from '../../../common/errors/app.error.js';
import { normalizeEmail, randomToken } from '../../../common/utils/crypto.util.js';
import { MessagingService } from '../../auth/services/messaging.service.js';
import { PasswordService } from '../../auth/services/password.service.js';
import type { CreatePlatformUserDto } from '../dto/create-platform-user.dto.js';
import type { ListPlatformUsersDto } from '../dto/list-platform-users.dto.js';
import type { UpdatePlatformUserDto } from '../dto/update-platform-user.dto.js';
import { PLATFORM_STORE, type PlatformStore, type PlatformUser } from '../persistence/platform.store.js';
import { permissionsForPlatformRole } from '../utils/platform-role.util.js';

@Injectable()
export class PlatformUsersService {
  constructor(
    @Inject(PLATFORM_STORE) private readonly store: PlatformStore,
    private readonly passwords: PasswordService,
    private readonly messaging: MessagingService,
  ) {}

  async list(query: ListPlatformUsersDto) {
    const { field, direction } = parseSort(query.sort, ['createdAt', 'name', 'email'], 'createdAt');
    const { rows, total } = await this.store.listPlatformUsers({
      role: query.role,
      status: query.status,
      q: query.q,
      field,
      direction,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });
    return paginate(rows.map((user) => this.toPublic(user)), total, query);
  }

  async create(dto: CreatePlatformUserDto) {
    const email = normalizeEmail(dto.email);
    if (await this.store.platformEmailTaken(email)) {
      throw AppError.conflict(RbacErrorCodes.USER_ALREADY_ACTIVE, 'A platform user with this email already exists');
    }

    const temporaryPassword = `${randomToken(8)}A1`;
    const user = await this.store.createPlatformUser({
      name: dto.name.trim(),
      email,
      passwordHash: await this.passwords.hash(temporaryPassword),
      role: dto.role,
      permissions: permissionsForPlatformRole(dto.role),
    });

    this.messaging.sendTemporaryPassword(email, temporaryPassword);

    return this.toPublic(user);
  }

  async update(id: string, dto: UpdatePlatformUserDto) {
    const user = await this.store.findPlatformUserById(id);
    if (!user) throw AppError.notFound(RbacErrorCodes.USER_NOT_FOUND, 'Platform user not found');

    const patch: {
      name?: string;
      email?: string;
      role?: PlatformUser['role'];
      permissions?: string[];
      status?: PlatformUser['status'];
      tokenVersion?: number;
    } = {};
    let tokenVersion = user.tokenVersion;

    if (dto.name !== undefined) patch.name = dto.name.trim();
    if (dto.email !== undefined) patch.email = normalizeEmail(dto.email);
    if (dto.role !== undefined) {
      patch.role = dto.role;
      patch.permissions = permissionsForPlatformRole(dto.role);
      tokenVersion += 1;
    }
    if (dto.status !== undefined) {
      patch.status = dto.status;
      tokenVersion += 1;
    }
    if (tokenVersion !== user.tokenVersion) patch.tokenVersion = tokenVersion;

    return this.toPublic(await this.store.updatePlatformUser(id, patch));
  }

  private toPublic(user: PlatformUser) {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status,
      permissions: user.permissions,
      createdAt: user.createdAt.toISOString(),
    };
  }
}
