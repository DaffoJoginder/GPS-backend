import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { SchemaMap } from '../../common/constants/schema-map.js';
import { StudentEntity } from './student.entity.js';
import { UserEntity } from './user.entity.js';

@Entity({ name: SchemaMap.tables.passengerGuardians })
export class StudentGuardianEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: SchemaMap.columns.passengerId, type: 'uuid' })
  studentId: string;

  @ManyToOne(() => StudentEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: SchemaMap.columns.passengerId })
  student: StudentEntity;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Column({ type: 'text' })
  relation: 'FATHER' | 'MOTHER' | 'GUARDIAN' | 'OTHER';

  @Column({ name: 'is_primary', type: 'boolean', default: false })
  isPrimary: boolean;

  @Column({ name: 'receives_alerts', type: 'boolean', default: true })
  receivesAlerts: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
