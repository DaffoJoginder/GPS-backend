import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity({ name: 'permissions' })
export class PermissionEntity {
  @PrimaryColumn({ type: 'text' })
  code: string;

  @Column({ type: 'text' })
  module: string;

  @Column({ type: 'text' })
  label: string;

  @Column({ name: 'feature_key', type: 'text', nullable: true })
  featureKey: string | null;
}
