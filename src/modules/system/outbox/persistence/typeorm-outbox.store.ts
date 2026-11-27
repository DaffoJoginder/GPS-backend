import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, LessThan, Repository } from 'typeorm';
import { OutboxEventEntity } from '../../../../database/entities/outbox-event.entity.js';
import type { OutboxEventRecord, OutboxStore } from './outbox.store.js';

@Injectable()
export class TypeOrmOutboxStore implements OutboxStore {
  constructor(@InjectRepository(OutboxEventEntity) private readonly events: Repository<OutboxEventEntity>) {}

  async insertEvent(input: {
    organizationId: string | null;
    name: string;
    payload: Record<string, unknown>;
  }): Promise<OutboxEventRecord> {
    const row = await this.events.save(
      this.events.create({
        organizationId: input.organizationId,
        name: input.name,
        payload: input.payload,
        status: 'PENDING',
      }),
    );
    return this.toRecord(row);
  }

  async reclaimStale(cutoff: Date): Promise<void> {
    await this.events.update(
      { status: In(['PUBLISHING']), lockedAt: LessThan(cutoff) },
      { status: 'PENDING', lockedAt: null },
    );
  }

  async findPending(limit: number): Promise<OutboxEventRecord[]> {
    const rows = await this.events.find({
      where: { status: 'PENDING' },
      order: { createdAt: 'ASC' },
      take: limit,
    });
    return rows.map((row) => this.toRecord(row));
  }

  async claimEvent(id: string, attempts: number): Promise<boolean> {
    const claimed = await this.events.update(
      { id, status: 'PENDING' },
      { status: 'PUBLISHING', lockedAt: new Date(), attempts },
    );
    return Boolean(claimed.affected);
  }

  async markPublished(id: string, input: { publishedAt: Date; streamId?: string }): Promise<void> {
    await this.events.update(
      { id },
      {
        status: 'PUBLISHED',
        publishedAt: input.publishedAt,
        lockedAt: null,
        ...(input.streamId !== undefined ? { streamId: input.streamId } : {}),
      },
    );
  }

  async markPending(id: string): Promise<void> {
    await this.events.update({ id }, { status: 'PENDING', lockedAt: null });
  }

  async countByStatus(): Promise<{ pending: number; publishing: number; published: number }> {
    const [pending, publishing, published] = await Promise.all([
      this.events.count({ where: { status: 'PENDING' } }),
      this.events.count({ where: { status: 'PUBLISHING' } }),
      this.events.count({ where: { status: 'PUBLISHED' } }),
    ]);
    return { pending, publishing, published };
  }

  private toRecord(row: OutboxEventEntity): OutboxEventRecord {
    return {
      id: row.id,
      organizationId: row.organizationId,
      name: row.name,
      payload: row.payload,
      status: row.status,
      streamId: row.streamId,
      attempts: row.attempts,
      lockedAt: row.lockedAt,
      publishedAt: row.publishedAt,
      createdAt: row.createdAt,
    };
  }
}
