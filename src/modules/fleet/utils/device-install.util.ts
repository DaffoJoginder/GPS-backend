import { FleetErrorCodes } from '../../../common/constants/error-codes.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { DeviceStatus } from '../../../common/constants/platform.constants.js';

/**
 * FLT-04. A device can only be installed once it is ALLOCATED to this org
 * (module 02's state machine owns IN_STOCK→ALLOCATED→INSTALLED); installing one
 * already on another vehicle is rejected with a clear message (acceptance criteria).
 */
export function assertDeviceInstallable(deviceStatus: DeviceStatus): void {
  if (deviceStatus === 'INSTALLED') {
    throw AppError.conflict(
      FleetErrorCodes.DEVICE_ALREADY_INSTALLED,
      'This device is already installed on another vehicle',
    );
  }
  if (deviceStatus !== 'ALLOCATED') {
    throw AppError.conflict(
      FleetErrorCodes.DEVICE_NOT_ALLOCATED_TO_ORG,
      'This device is not allocated to your organization',
    );
  }
}

/** FLT-04 — removing a device that isn't actually installed on this vehicle. */
export function assertDeviceInstalledOnVehicle(installedVehicleId: string | null, vehicleId: string): void {
  if (installedVehicleId !== vehicleId) {
    throw AppError.conflict(
      FleetErrorCodes.DEVICE_NOT_INSTALLED_ON_VEHICLE,
      'This device is not installed on this vehicle',
    );
  }
}
