import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { SchemaMap } from '../../common/constants/schema-map.js';
import { SchoolEntity } from './school.entity.js';

@Entity({ name: SchemaMap.tables.siteHolidays })
export class SchoolHolidayEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: SchemaMap.columns.siteId, type: 'uuid' })
  schoolId: string;

  @ManyToOne(() => SchoolEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: SchemaMap.columns.siteId })
  school: SchoolEntity;

  @Column({ type: 'date' })
  date: string;

  @Column({ type: 'text', default: '' })
  name: string;

  @Column({ name: 'suspends_transport', type: 'boolean', default: true })
  suspendsTransport: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
