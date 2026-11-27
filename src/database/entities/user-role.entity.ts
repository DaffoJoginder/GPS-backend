import { Column, Entity, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import type { RoleScope } from '../../common/constants/rbac.constants.js';
import { RoleEntity } from './role.entity.js';
import { UserEntity } from './user.entity.js';
import { UserRoleSchoolEntity } from './user-role-school.entity.js';

@Entity({ name: 'user_roles' })
export class UserRoleEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Column({ name: 'role_id', type: 'uuid' })
  roleId: string;

  @ManyToOne(() => RoleEntity, { eager: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'role_id' })
  role: RoleEntity;

  @Column({ type: 'text' })
  scope: RoleScope;

  @Column({ name: 'valid_from', type: 'timestamptz', nullable: true })
  validFrom: Date | null;

  @Column({ name: 'valid_until', type: 'timestamptz', nullable: true })
  validUntil: Date | null;

  @OneToMany(() => UserRoleSchoolEntity, (row) => row.userRole, { cascade: true, eager: true })
  schools: Relation<UserRoleSchoolEntity[]>;
}
