import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { OrganizationEntity } from './organization.entity.js';
import { SubscriptionEntity } from './subscription.entity.js';

@Entity({ name: 'invoices' })
export class InvoiceEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'organization_id', type: 'uuid' })
  organizationId: string;

  @ManyToOne(() => OrganizationEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organization_id' })
  organization: OrganizationEntity;

  @Column({ name: 'subscription_id', type: 'uuid', nullable: true })
  subscriptionId: string | null;

  @ManyToOne(() => SubscriptionEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'subscription_id' })
  subscription: SubscriptionEntity | null;

  @Column({ type: 'text' })
  number: string;

  @Column({ type: 'text', default: 'ISSUED' })
  status: 'DRAFT' | 'ISSUED' | 'PAID' | 'VOID';

  @Column({ type: 'text', default: 'MANUAL' })
  kind: 'MANUAL' | 'PAYMENT';

  @Column({ name: 'amount_paise', type: 'int', default: 0 })
  amountPaise: number;

  @Column({ type: 'text', default: 'INR' })
  currency: string;

  @Column({ type: 'text', nullable: true })
  gstin: string | null;

  @Column({ type: 'text', nullable: true })
  hsn: string | null;

  @Column({ name: 'cgst_paise', type: 'int', default: 0 })
  cgstPaise: number;

  @Column({ name: 'sgst_paise', type: 'int', default: 0 })
  sgstPaise: number;

  @Column({ name: 'igst_paise', type: 'int', default: 0 })
  igstPaise: number;

  @Column({ name: 'pdf_url', type: 'text', nullable: true })
  pdfUrl: string | null;

  @Column({ type: 'text', nullable: true })
  provider: string | null;

  @Column({ name: 'provider_event_id', type: 'text', nullable: true })
  providerEventId: string | null;

  @Column({ name: 'period_start', type: 'date', nullable: true })
  periodStart: string | null;

  @Column({ name: 'period_end', type: 'date', nullable: true })
  periodEnd: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
