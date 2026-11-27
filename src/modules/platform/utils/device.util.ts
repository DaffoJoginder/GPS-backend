import {
  DEVICE_IMEI_PATTERN,
  DEVICE_STATUS_TRANSITIONS,
  type DeviceStatus,
} from '../../../common/constants/platform.constants.js';
import { PlatformErrorCodes } from '../../../common/constants/error-codes.js';
import { AppError } from '../../../common/errors/app.error.js';

export function isValidImeiFormat(imei: string): boolean {
  return DEVICE_IMEI_PATTERN.test(imei);
}

/** Standard Luhn checksum — optional per the business rules, offered as a stricter check. */
export function passesLuhnCheck(imei: string): boolean {
  let sum = 0;
  let alternate = false;

  for (let i = imei.length - 1; i >= 0; i -= 1) {
    let digit = Number(imei[i]);
    if (alternate) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    alternate = !alternate;
  }

  return sum % 10 === 0;
}

export function assertValidImei(imei: string, opts: { requireLuhn?: boolean } = {}): void {
  if (!isValidImeiFormat(imei)) {
    throw AppError.badRequest(PlatformErrorCodes.DEVICE_IMEI_INVALID, 'IMEI must be exactly 15 digits');
  }
  if (opts.requireLuhn && !passesLuhnCheck(imei)) {
    throw AppError.badRequest(PlatformErrorCodes.DEVICE_IMEI_INVALID, 'IMEI fails the Luhn checksum');
  }
}

/** IN_STOCK → ALLOCATED → INSTALLED → FAULTY/RETIRED (PLT-06). */
export function assertDeviceTransition(from: DeviceStatus, to: DeviceStatus): void {
  if (!DEVICE_STATUS_TRANSITIONS[from].includes(to)) {
    throw AppError.conflict(
      PlatformErrorCodes.DEVICE_STATUS_INVALID_TRANSITION,
      `Device cannot move from ${from} to ${to}`,
      { from, to },
    );
  }
}

/** De-allocation is only allowed when the device is not installed on a vehicle (PLT-07). */
export function assertNotInstalled(status: DeviceStatus): void {
  if (status === 'INSTALLED') {
    throw AppError.conflict(
      PlatformErrorCodes.DEVICE_INSTALLED,
      'Uninstall the device from its vehicle before de-allocating it',
    );
  }
}
