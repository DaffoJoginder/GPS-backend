import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { SchemaMap } from '../../common/constants/schema-map.js';
import { SchoolEntity } from './school.entity.js';
import { StudentEntity } from './student.entity.js';

@Entity({ name: SchemaMap.tables.schoolStudentProfiles })
export class SchoolStudentProfileEntity {
  @PrimaryColumn({ name: SchemaMap.columns.passengerId, type: 'uuid' })
  passengerId: string;

  @ManyToOne(() => StudentEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: SchemaMap.columns.passengerId })
  passenger: StudentEntity;

  @Column({ name: SchemaMap.columns.siteId, type: 'uuid' })
  siteId: string;

  @ManyToOne(() => SchoolEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: SchemaMap.columns.siteId })
  site: SchoolEntity;

  @Column({ name: 'admission_no', type: 'text' })
  admissionNo: string;

  @Column({ name: 'class', type: 'text', nullable: true })
  className: string | null;

  @Column({ type: 'text', nullable: true })
  section: string | null;

  @Column({ type: 'text', nullable: true })
  board: string | null;
}
