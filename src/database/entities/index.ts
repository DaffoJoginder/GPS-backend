import { DeviceEntity } from './device.entity.js';
import { OrganizationEntity } from './organization.entity.js';
import { OtpCodeEntity } from './otp-code.entity.js';
import { PasswordResetEntity } from './password-reset.entity.js';
import { PermissionEntity } from './permission.entity.js';
import { PlanEntity } from './plan.entity.js';
import { PlatformUserEntity } from './platform-user.entity.js';
import { RoleEntity } from './role.entity.js';
import { SchoolEntity } from './school.entity.js';
import { StaffProfileEntity } from './staff-profile.entity.js';
import { SubscriptionEntity } from './subscription.entity.js';
import { UserRoleEntity } from './user-role.entity.js';
import { UserRoleSchoolEntity } from './user-role-school.entity.js';
import { UserSessionEntity } from './user-session.entity.js';
import { UserEntity } from './user.entity.js';
import { VehicleDeviceEntity } from './vehicle-device.entity.js';
import { VehicleEntity } from './vehicle.entity.js';
import { VehicleStaffEntity } from './vehicle-staff.entity.js';
import { RouteStopEntity } from './route-stop.entity.js';
import { RouteEntity } from './route.entity.js';
import { StopEntity } from './stop.entity.js';
import { TripStopEventEntity } from './trip-stop-event.entity.js';
import { TripEntity } from './trip.entity.js';
import { ImportJobEntity } from './import-job.entity.js';
import { StudentGuardianEntity } from './student-guardian.entity.js';
import { StudentTransportEntity } from './student-transport.entity.js';
import { SchoolStudentProfileEntity } from './school-student-profile.entity.js';
import { StudentEntity } from './student.entity.js';
import { TripAttendanceEntity } from './trip-attendance.entity.js';
import { PositionEntity } from './position.entity.js';
import { VehicleDailyDistanceEntity } from './vehicle-daily-distance.entity.js';
import { VehicleLiveStatusEntity } from './vehicle-live-status.entity.js';
import { AlertEntity } from './alert.entity.js';
import { AlertRuleEntity } from './alert-rule.entity.js';
import { NotificationEntity } from './notification.entity.js';
import { NotificationTemplateEntity } from './notification-template.entity.js';
import { UserPushTokenEntity } from './user-push-token.entity.js';
import { ReportExportJobEntity } from './report-export-job.entity.js';
import { InvoiceEntity } from './invoice.entity.js';
import { FileEntity } from './file.entity.js';
import { AuditLogEntity } from './audit-log.entity.js';
import { OutboxEventEntity } from './outbox-event.entity.js';

export const AUTH_ENTITIES = [
  OrganizationEntity,
  UserEntity,
  PlatformUserEntity,
  UserSessionEntity,
  OtpCodeEntity,
  PasswordResetEntity,
];

export const PLATFORM_ENTITIES = [PlanEntity, SubscriptionEntity, DeviceEntity];

export const ACCESS_ENTITIES = [
  PermissionEntity,
  RoleEntity,
  UserRoleEntity,
  UserRoleSchoolEntity,
  SchoolEntity,
];

export const FLEET_ENTITIES = [VehicleEntity, VehicleDeviceEntity, StaffProfileEntity, VehicleStaffEntity];

export const TRANSPORT_ENTITIES = [StopEntity, RouteEntity, RouteStopEntity, TripEntity, TripStopEventEntity];

export const STUDENT_ENTITIES = [
  StudentEntity,
  SchoolStudentProfileEntity,
  StudentGuardianEntity,
  StudentTransportEntity,
  ImportJobEntity,
  TripAttendanceEntity,
];

export const TRACKING_ENTITIES = [PositionEntity, VehicleLiveStatusEntity, VehicleDailyDistanceEntity];

export const ALERT_ENTITIES = [AlertRuleEntity, AlertEntity, NotificationEntity];

export const NOTIFICATION_ENTITIES = [NotificationEntity, NotificationTemplateEntity, UserPushTokenEntity];

export const REPORT_ENTITIES = [ReportExportJobEntity];

export const BILLING_ENTITIES = [InvoiceEntity];

export const SYSTEM_ENTITIES = [FileEntity, AuditLogEntity, OutboxEventEntity];

export {
  DeviceEntity,
  OrganizationEntity,
  OtpCodeEntity,
  PasswordResetEntity,
  PermissionEntity,
  PlanEntity,
  PlatformUserEntity,
  RoleEntity,
  SchoolEntity,
  SchoolEntity as SiteEntity,
  StaffProfileEntity,
  SubscriptionEntity,
  UserRoleEntity,
  UserRoleSchoolEntity,
  UserSessionEntity,
  UserEntity,
  VehicleDeviceEntity,
  VehicleEntity,
  VehicleStaffEntity,
  StopEntity,
  RouteEntity,
  RouteStopEntity,
  TripEntity,
  TripStopEventEntity,
  StudentEntity,
  StudentEntity as PassengerEntity,
  SchoolStudentProfileEntity,
  StudentGuardianEntity,
  StudentTransportEntity,
  ImportJobEntity,
  TripAttendanceEntity,
  PositionEntity,
  VehicleLiveStatusEntity,
  VehicleDailyDistanceEntity,
  AlertRuleEntity,
  AlertEntity,
  NotificationEntity,
  NotificationTemplateEntity,
  UserPushTokenEntity,
  ReportExportJobEntity,
  InvoiceEntity,
  FileEntity,
  AuditLogEntity,
  OutboxEventEntity,
};
