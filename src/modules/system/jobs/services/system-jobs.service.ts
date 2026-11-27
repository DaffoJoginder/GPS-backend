import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { JobLockService } from '../../../../common/jobs/job-lock.service.js';
import { BillingService } from '../../../billing/services/billing.service.js';
import { OrganizationsService } from '../../../platform/services/organizations.service.js';
import { OutboxService } from '../../outbox/services/outbox.service.js';
import { retentionPartitionName, upcomingPartitionWindows } from '../utils/positions-partition.util.js';
import { JOBS_STORE, type JobsStore } from '../persistence/jobs.store.js';

@Injectable()
export class SystemJobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SystemJobsService.name);
  private timers: NodeJS.Timeout[] = [];

  constructor(
    private readonly locks: JobLockService,
    private readonly outbox: OutboxService,
    private readonly billing: BillingService,
    private readonly organizations: OrganizationsService,
    @Inject(JOBS_STORE) private readonly store: JobsStore,
  ) {}

  onModuleInit() {
    this.timers.push(setInterval(() => void this.tickOutbox().catch((error) => this.logger.warn(error.message)), 2_000));
    this.timers.push(setInterval(() => void this.tickDaily().catch((error) => this.logger.warn(error.message)), 60_000));
  }

  onModuleDestroy() {
    for (const timer of this.timers) clearInterval(timer);
  }

  async tickOutbox() {
    if (!(await this.locks.acquire('outbox-publisher', 'tick', 5))) return;
    await this.outbox.publishBatch();
  }

  async tickDaily(now = new Date()) {
    const day = now.toISOString().slice(0, 10);
    if (await this.locks.acquire('positions-partition', `${day}`, 86_400)) {
      await this.ensureUpcomingPartitions(now);
    }
    if (await this.locks.acquire('retention-cleanup', `${day}`, 86_400)) {
      await this.dropOldPartitions(now);
    }
    if (await this.locks.acquire('billing-dunning', `${day}`, 86_400)) {
      const result = await this.billing.runLifecycleSweep();
      this.logger.log(`billing dunning processed ${result.processed} org(s)`);
    }
    if (await this.locks.acquire('org-cancellation-purge', `${day}`, 86_400)) {
      const result = await this.organizations.purgeExpired(now);
      this.logger.log(`cancelled org purge removed ${result.purged} org(s)`);
    }
  }

  private async ensureUpcomingPartitions(now: Date) {
    for (const window of upcomingPartitionWindows(now)) {
      try {
        await this.store.createPositionsPartition(window.name, window.from, window.to);
      } catch (error) {
        this.logger.warn(`partition ${window.name}: ${(error as Error).message}`);
      }
    }
  }

  private async dropOldPartitions(now: Date) {
    const name = retentionPartitionName(now);
    if (name.includes('default')) return;
    try {
      await this.store.dropPositionsPartition(name);
    } catch (error) {
      this.logger.warn(`drop ${name}: ${(error as Error).message}`);
    }
  }
}
