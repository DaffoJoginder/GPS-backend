import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { isDemoSeedEnabled } from '../../../common/utils/demo-seed.util.js';
import { logSeed } from '../../../common/utils/dev-log.util.js';
import { RedisService } from '../../../common/redis/redis.service.js';
import { PasswordService } from '../../auth/services/password.service.js';
import { AbilityService } from '../../access/services/ability.service.js';
import { FLEET_STORE, type FleetDevice, type FleetStore } from '../persistence/fleet.store.js';

const SCHOOL_A_ID = '7f3d2a1b-9c8e-4d6f-b012-345678901234';
const DEMO_PASSWORD = 'Sch00lBus!';

const DEMO_DEVICES = [
  { imei: '356938035643809', simNumber: '8991000012345678901', model: 'GT06N' },
  { imei: '490154203237518', simNumber: '8991000012345678902', model: 'GT06N' },
] as const;

const DEMO_VEHICLES = [
  { registrationNumber: 'DL1PC1234', type: 'BUS', seatingCapacity: 40, status: 'ACTIVE' as const, fuel: 'DIESEL', overspeedLimitKmh: 60 },
  { registrationNumber: 'DL1PC5678', type: 'BUS', seatingCapacity: 32, status: 'ACTIVE' as const, fuel: 'DIESEL', overspeedLimitKmh: 50 },
  { registrationNumber: 'DL1PC9012', type: 'BUS', seatingCapacity: 40, status: 'MAINTENANCE' as const, fuel: 'CNG', overspeedLimitKmh: 50 },
];

@Injectable()
export class FleetBootstrapService implements OnModuleInit {
  private readonly logger = new Logger(FleetBootstrapService.name);

  constructor(
    @Inject(FLEET_STORE) private readonly store: FleetStore,
    private readonly passwords: PasswordService,
    private readonly abilities: AbilityService,
    private readonly redis: RedisService,
  ) {}

  async onModuleInit() {
    if (!isDemoSeedEnabled()) return;
    const org = await this.store.findOrganizationBySlug('dps');
    if (!org) return;

    const allocated = [];
    for (const demo of DEMO_DEVICES) {
      allocated.push(await this.ensureAllocatedDevice(org.id, demo));
    }

    const vehicles = [];
    for (const demo of DEMO_VEHICLES) {
      vehicles.push(await this.ensureVehicle(org.id, demo));
    }

    const installedOn = vehicles[1];
    const installedDevice = allocated[0];
    if (installedOn && installedDevice) {
      await this.ensureInstall(installedOn.id, installedDevice);
    }

    const passwordHash = await this.passwords.hash(DEMO_PASSWORD);
    const driver = await this.ensureStaff(org.id, {
      name: 'Aman Singh',
      email: 'aman@dps.edu',
      phone: '+919811112222',
      persona: 'DR',
      role: 'DRIVER',
      licenceNumber: 'DL-0420110012345',
      licenceExpiry: '2028-04-01',
      joiningDate: '2026-01-15',
      emergencyContactName: 'Sunita Singh',
      emergencyContactPhone: '+919811110000',
      passwordHash,
    });
    const attendant = await this.ensureStaff(org.id, {
      name: 'Nisha Verma',
      email: 'nisha@dps.edu',
      phone: '+919811113333',
      persona: 'AT',
      role: 'ATTENDANT',
      joiningDate: '2026-02-01',
      passwordHash,
    });

    if (installedOn && driver) {
      if (!(await this.store.hasVehicleStaffLink(installedOn.id, driver.id))) {
        await this.store.insertVehicleStaffLink({
          vehicleId: installedOn.id,
          userId: driver.id,
          assignmentRole: 'PRIMARY',
          validFrom: '2026-09-01',
          validTo: null,
        });
      }
    }
    if (installedOn && attendant) {
      if (!(await this.store.hasVehicleStaffLink(installedOn.id, attendant.id))) {
        await this.store.insertVehicleStaffLink({
          vehicleId: installedOn.id,
          userId: attendant.id,
          assignmentRole: 'BACKUP',
          validFrom: '2026-09-01',
          validTo: null,
        });
      }
    }

    await this.store.syncSchoolVehicleCount(SCHOOL_A_ID);

    logSeed(this.logger, 'Seeded demo vehicles, allocated devices, and staff');
    logSeed(this.logger, '  Driver     aman@dps.edu / Sch00lBus!');
    logSeed(this.logger, '  Attendant  nisha@dps.edu / Sch00lBus!');
  }

  private async ensureAllocatedDevice(
    organizationId: string,
    demo: { imei: string; simNumber: string; model: string },
  ) {
    let device = await this.store.findDeviceByImei(demo.imei);
    if (!device) {
      return this.store.insertDevice({
        imei: demo.imei,
        simNumber: demo.simNumber,
        protocol: 'GT06N',
        model: demo.model,
        status: 'ALLOCATED',
        organizationId,
      });
    }
    if (!device.organizationId) {
      const status = device.status === 'IN_STOCK' ? 'ALLOCATED' : device.status;
      await this.store.allocateDeviceToOrg(device.id, organizationId, status);
      device = { ...device, organizationId, status };
    }
    return device;
  }

  private async ensureVehicle(
    organizationId: string,
    demo: (typeof DEMO_VEHICLES)[number],
  ) {
    const existing = await this.store.findVehicleByRegistration(organizationId, demo.registrationNumber);
    if (existing) return existing;
    return this.store.insertVehicle({
      organizationId,
      schoolId: SCHOOL_A_ID,
      registrationNumber: demo.registrationNumber,
      type: demo.type,
      make: 'Tata',
      model: 'Starbus',
      year: 2024,
      seatingCapacity: demo.seatingCapacity,
      colour: 'Yellow',
      fuel: demo.fuel,
      overspeedLimitKmh: demo.overspeedLimitKmh,
      status: demo.status,
    });
  }

  private async ensureInstall(vehicleId: string, device: FleetDevice) {
    const openOnVehicle = await this.store.findOpenInstallOnVehicle(vehicleId);
    if (openOnVehicle) {
      await this.writeImeiCache(openOnVehicle.imei ?? device.imei, vehicleId);
      return;
    }
    const openOnDevice = await this.store.findOpenInstallOnDevice(device.id);
    if (openOnDevice) {
      await this.writeImeiCache(device.imei, openOnDevice.vehicleId);
      return;
    }

    if (device.status === 'ALLOCATED') {
      await this.store.markDeviceInstalled(device.id);
    }
    await this.store.insertVehicleInstall(vehicleId, device.id);
    await this.writeImeiCache(device.imei, vehicleId);
  }

  private async writeImeiCache(imei: string, vehicleId: string) {
    try {
      await this.redis.client.set(`imei:vehicle:${imei}`, vehicleId);
      await this.redis.client.set(`known:imei:${imei}`, '1');
    } catch {
      /* cache is best-effort */
    }
  }

  private async ensureStaff(
    organizationId: string,
    input: {
      name: string;
      email: string;
      phone: string;
      persona: 'DR' | 'AT';
      role: 'DRIVER' | 'ATTENDANT';
      licenceNumber?: string;
      licenceExpiry?: string;
      joiningDate: string;
      emergencyContactName?: string;
      emergencyContactPhone?: string;
      passwordHash: string;
    },
  ) {
    let user = await this.store.findUserByEmail(organizationId, input.email);
    if (!user) {
      user = await this.store.insertStaffUser({
        organizationId,
        name: input.name,
        email: input.email,
        phone: input.phone,
        passwordHash: input.passwordHash,
        status: 'ACTIVE',
        persona: input.persona,
        scope: 'SCHOOL',
        schoolIds: [SCHOOL_A_ID],
      });
    }

    if (!(await this.store.hasStaffProfile(user.id))) {
      await this.store.insertStaffProfile({
        userId: user.id,
        role: input.role,
        licenceNumber: input.licenceNumber ?? null,
        licenceExpiry: input.licenceExpiry ?? null,
        joiningDate: input.joiningDate,
        emergencyContactName: input.emergencyContactName ?? null,
        emergencyContactPhone: input.emergencyContactPhone ?? null,
      });
    }

    const roleName = input.role === 'DRIVER' ? 'Driver' : 'Attendant';
    const assigned = await this.store.assignSystemStaffRoleIfMissing(
      user.id,
      roleName,
      'SCHOOL',
      [SCHOOL_A_ID],
    );
    if (assigned) await this.abilities.syncDenormalized(user.id);

    return user;
  }
}
