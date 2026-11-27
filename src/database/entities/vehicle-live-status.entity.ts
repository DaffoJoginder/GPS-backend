import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import { SchemaMap } from '../../common/constants/schema-map.js';
import type { MovementState } from '../../workers/telemetry/pipeline/movement-state.util.js';
import { OrganizationEntity } from './organization.entity.js';
import { VehicleEntity } from './vehicle.entity.js';

@Entity({ name: 'vehicle_live_status' })
export class VehicleLiveStatusEntity {
  @PrimaryColumn({ name: 'vehicle_id', type: 'uuid' })
  vehicleId: string;

  @ManyToOne(() => VehicleEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'vehicle_id' })
  vehicle: VehicleEntity;

  @Column({ name: 'organization_id', type: 'uuid' })
  organizationId: string;

  @ManyToOne(() => OrganizationEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organization_id' })
  organization: OrganizationEntity;

  @Column({ name: SchemaMap.columns.siteId, type: 'uuid', nullable: true })
  schoolId: string | null;

  @Column({ name: 'device_id', type: 'uuid', nullable: true })
  deviceId: string | null;

  @Column({ type: 'text', nullable: true })
  imei: string | null;

  @Column({ type: 'double precision', nullable: true })
  lat: number | null;

  @Column({ type: 'double precision', nullable: true })
  lng: number | null;

  @Column({ name: 'speed_kmph', type: 'double precision', nullable: true })
  speedKmph: number | null;

  @Column({ type: 'int', nullable: true })
  heading: number | null;

  @Column({ type: 'boolean', nullable: true })
  ignition: boolean | null;

  @Column({ name: 'battery_voltage', type: 'double precision', nullable: true })
  batteryVoltage: number | null;

  @Column({ name: 'gsm_signal', type: 'int', nullable: true })
  gsmSignal: number | null;

  @Column({ type: 'int', nullable: true })
  satellites: number | null;

  @Column({ name: 'gps_valid', type: 'boolean', nullable: true })
  gpsValid: boolean | null;

  @Column({ name: 'movement_state', type: 'text', default: 'OFFLINE' })
  movementState: MovementState;

  @Column({ name: 'recorded_at', type: 'timestamptz', nullable: true })
  recordedAt: Date | null;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @Column({ name: 'trip_id', type: 'uuid', nullable: true })
  tripId: string | null;

  @Column({ name: 'route_id', type: 'uuid', nullable: true })
  routeId: string | null;

  /** Where the live position came from: 'GPS' or 'LBS' (cell towers / Wi-Fi). Null on rows written before this column existed. */
  @Column({ name: 'location_source', type: 'text', nullable: true })
  locationSource: 'GPS' | 'LBS' | null;

  /** Radius in metres when the live position is an LBS estimate. */
  @Column({ name: 'accuracy_m', type: 'double precision', nullable: true })
  accuracyM: number | null;
}
