// Every Valkey key and channel name the backend uses, in one place. The
// gateway (GPS-ProtocolServer) reads the first two with the same prefix.
export function redisKeys(prefix: string) {
  return {
    /** Gateway allow-list: present while the device belongs to an organisation. */
    knownImei: (imei: string) => `${prefix}known:imei:${imei}`,
    /** Installed tracker → vehicle id. */
    imeiVehicle: (imei: string) => `${prefix}imei:vehicle:${imei}`,
    knownImeiPattern: `${prefix}known:imei:*`,
    imeiVehiclePattern: `${prefix}imei:vehicle:*`,
    /** Pub/sub: an IMEI whose device/vehicle mapping changed (worker caches). */
    directoryChannel: `${prefix}directory`,
    /** Pub/sub: live events for one organisation, fanned out to sockets. */
    liveChannel: (orgId: string) => `${prefix}live:${orgId}`,
    livePattern: `${prefix}live:*`,
    /** SET NX PX marker that throttles realtime position pushes per vehicle. */
    publishThrottle: (vehicleId: string) =>
      `${prefix}live:throttle:${vehicleId}`,
  };
}

export type RedisKeys = ReturnType<typeof redisKeys>;
