export const EVENT_BUS = Symbol('EVENT_BUS');

export interface DomainEvent {
  id: string;
  name: string;
  organizationId?: string | null;
  payload: Record<string, unknown>;
}

/** Valkey Streams today; NATS / Kafka adapters later. */
export interface EventBus {
  /** First claim wins. False means this event was already published. */
  tryClaim(eventId: string): Promise<boolean>;
  publish(event: DomainEvent): Promise<string>;
}
