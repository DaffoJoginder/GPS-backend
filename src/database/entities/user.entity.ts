import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { SchemaMap } from '../../common/constants/schema-map.js';
import type { TenantPersona, UserStatus } from '../../common/constants/user.constants.js';
import type { UserScope } from '../../common/types/authenticated-user.js';
import { OrganizationEntity } from './organization.entity.js';

@Entity({ name: 'users' })
export class UserEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'organization_id', type: 'uuid' })
  organizationId: string;

  @ManyToOne(() => OrganizationEntity, { eager: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organization_id' })
  organization: OrganizationEntity;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text', nullable: true })
  email: string | null;

  @Column({ type: 'text', nullable: true })
  phone: string | null;

  @Column({ name: 'password_hash', type: 'text', nullable: true })
  passwordHash: string | null;

  @Column({ type: 'text' })
  status: UserStatus;

  @Column({ type: 'text' })
  persona: TenantPersona;

  @Column({ type: 'text', default: 'ORG' })
  scope: UserScope;

  @Column({ name: SchemaMap.columns.siteIds, type: 'uuid', array: true, default: '{}' })
  schoolIds: string[];

  @Column({ type: 'text', array: true, default: '{}' })
  permissions: string[];

  @Column({ name: 'token_version', type: 'int', default: 0 })
  tokenVersion: number;

  @Column({ name: 'preferred_language', type: 'text', default: 'en' })
  preferredLanguage: string;

  @Column({ name: 'invite_token_hash', type: 'text', nullable: true })
  inviteTokenHash: string | null;

  @Column({ name: 'invite_expires_at', type: 'timestamptz', nullable: true })
  inviteExpiresAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
