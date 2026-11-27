import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import type { MovementState } from '../../workers/telemetry/pipeline/movement-state.util.js';
import { DeviceEntity } from './device.entity.js';
import { OrganizationEntity } from './organization.entity.js';
import { VehicleEntity } from './vehicle.entity.js';

@Entity({ name: 'positions' })
export class PositionEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ name: 'organization_id', type: 'uuid' })
  organizationId: string;

  @ManyToOne(() => OrganizationEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organization_id' })
  organization: OrganizationEntity;

  @Column({ name: 'vehicle_id', type: 'uuid' })
  vehicleId: string;

  @ManyToOne(() => VehicleEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'vehicle_id' })
  vehicle: VehicleEntity;

  @Column({ name: 'device_id', type: 'uuid' })
  deviceId: string;

  @ManyToOne(() => DeviceEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'device_id' })
  device: DeviceEntity;

  @PrimaryColumn({ name: 'recorded_at', type: 'timestamptz' })
  recordedAt: Date;

  @Column({ name: 'received_at', type: 'timestamptz' })
  receivedAt: Date;

  @Column({ type: 'double precision' })
  lat: number;

  @Column({ type: 'double precision' })
  lng: number;

  @Column({ name: 'speed_kmph', type: 'double precision', nullable: true })
  speedKmph: number | null;

  @Column({ type: 'int', nullable: true })
  heading: number | null;

  @Column({ type: 'int', nullable: true })
  satellites: number | null;

  @Column({ name: 'gps_valid', type: 'boolean', default: true })
  gpsValid: boolean;

  @Column({ type: 'boolean', nullable: true })
  ignition: boolean | null;

  @Column({ name: 'battery_voltage', type: 'double precision', nullable: true })
  batteryVoltage: number | null;

  @Column({ name: 'gsm_signal', type: 'int', nullable: true })
  gsmSignal: number | null;

  @Column({ name: 'is_historical', type: 'boolean', default: false })
  isHistorical: boolean;

  @Column({ name: 'movement_state', type: 'text', nullable: true })
  movementState: MovementState | null;

  /** 'GPS', or 'LBS' for a position located from cell towers / Wi-Fi. */
  @Column({ type: 'text', default: 'GPS' })
  source: 'GPS' | 'LBS';

  /** Radius in metres for LBS positions; null for GPS. */
  @Column({ name: 'accuracy_m', type: 'double precision', nullable: true })
  accuracyM: number | null;
}
