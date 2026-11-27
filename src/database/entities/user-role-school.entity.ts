import { Entity, JoinColumn, ManyToOne, PrimaryColumn, type Relation } from 'typeorm';
import { SchemaMap } from '../../common/constants/schema-map.js';
import { SchoolEntity } from './school.entity.js';
import { UserRoleEntity } from './user-role.entity.js';

@Entity({ name: SchemaMap.tables.userRoleSites })
export class UserRoleSchoolEntity {
  @PrimaryColumn({ name: 'user_role_id', type: 'uuid' })
  userRoleId: string;

  @PrimaryColumn({ name: SchemaMap.columns.siteId, type: 'uuid' })
  schoolId: string;

  @ManyToOne(() => UserRoleEntity, (row) => row.schools, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_role_id' })
  userRole: Relation<UserRoleEntity>;

  @ManyToOne(() => SchoolEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: SchemaMap.columns.siteId })
  school: SchoolEntity;
}
