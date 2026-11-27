import type { AlertSeverity, AlertType } from '../../../common/constants/alert.constants.js';

export const ALERTS_STORE = Symbol('ALERTS_STORE');

export type AlertsStatus = 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';

export type AlertsRule = {
  id: string;
  type: AlertType;
  schoolId: string | null;
  thresholdValue: number | null;
  thresholdDurationSeconds: number | null;
  cooldownSeconds: number;
  severity: AlertSeverity;
  recipientRoleIds: string[];
  channels: string[];
  notifyParents: boolean;
  enabled: boolean;
};

export type AlertsRecord = {
  id: string;
  organizationId: string;
  schoolId: string | null;
  vehicleId: string;
  registrationNumber: string | null;
  tripId: string | null;
  type: AlertType;
  severity: AlertSeverity;
  status: AlertsStatus;
  lat: number | null;
  lng: number | null;
  data: Record<string, unknown>;
  createdAt: Date;
  acknowledgedAt: Date | null;
  acknowledgedBy: string | null;
  acknowledgerName: string | null;
  ackNote: string | null;
  resolvedAt: Date | null;
  resolvedBy: string | null;
};

export type AlertsListFilter = {
  orgId: string;
  schoolIds?: string[];
  type?: AlertType;
  severity?: AlertSeverity;
  status?: AlertsStatus;
  vehicleId?: string;
  dateFrom?: Date;
  dateTo?: Date;
  allowedIds?: string[];
  field: string;
  direction: 'ASC' | 'DESC';
  page: number;
  limit: number;
};

export type AlertsCreateInput = {
  organizationId: string;
  schoolId: string | null;
  vehicleId: string;
  tripId: string | null;
  type: AlertType;
  severity: AlertSeverity;
  lat: number | null;
  lng: number | null;
  data: Record<string, unknown>;
};

export type AlertsSeedRuleInput = {
  organizationId: string;
  type: AlertType;
  thresholdValue: number | null;
  thresholdDurationSeconds: number | null;
  cooldownSeconds: number;
  severity: AlertSeverity;
  recipientRoleIds: string[];
  channels: string[];
  notifyParents: boolean;
};

/** Persistence port — TypeORM today, any store later. No query-engine types here. */
export interface AlertsStore {
  listAlerts(filter: AlertsListFilter): Promise<{ rows: AlertsRecord[]; total: number }>;
  findAlertInOrg(id: string, orgId: string): Promise<AlertsRecord | null>;
  findAlertById(id: string): Promise<AlertsRecord | null>;
  acknowledgeAlert(
    id: string,
    input: { acknowledgedAt: Date; acknowledgedBy: string; ackNote: string | null },
  ): Promise<void>;
  resolveAlert(
    id: string,
    input: {
      acknowledgedAt: Date;
      acknowledgedBy: string;
      resolvedAt: Date;
      resolvedBy: string;
    },
  ): Promise<void>;
  findVehicleInOrg(vehicleId: string, orgId: string): Promise<{ id: string; schoolId: string | null } | null>;
  isStaffAssigned(vehicleId: string, userId: string): Promise<boolean>;
  findTripInOrg(
    tripId: string,
    orgId: string,
  ): Promise<{ id: string; driverId: string | null; attendantId: string | null } | null>;
  findTripById(tripId: string): Promise<{ id: string; routeId: string } | null>;
  findLiveLocation(vehicleId: string): Promise<{ lat: number | null; lng: number | null } | null>;
  findEnabledRules(organizationId: string, type: AlertType): Promise<AlertsRule[]>;
  findLatestAlertByVehicleType(vehicleId: string, type: AlertType): Promise<AlertsRecord | null>;
  bumpAlertCount(id: string, data: Record<string, unknown>): Promise<AlertsRecord | null>;
  createAlert(input: AlertsCreateInput): Promise<AlertsRecord>;
  findUserIdsWithRolesInOrg(roleIds: string[], organizationId: string): Promise<string[]>;
  findActiveUserIdsInOrg(organizationId: string): Promise<string[]>;
  findGuardianUserIdsOnRoute(routeId: string): Promise<string[]>;
  findParentVisibleAlertIds(userId: string): Promise<string[]>;
  listRulesForOrg(organizationId: string): Promise<AlertsRule[]>;
  findSystemRoleIdsByNames(names: string[]): Promise<string[]>;
  findAllOrganizationIds(): Promise<string[]>;
  findOrgWideRule(organizationId: string, type: AlertType): Promise<{ id: string; channels: string[] } | null>;
  updateRuleChannels(id: string, channels: string[]): Promise<void>;
  insertOrgWideRule(input: AlertsSeedRuleInput): Promise<void>;
}
