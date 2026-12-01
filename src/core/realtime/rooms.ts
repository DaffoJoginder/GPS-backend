export const ROOM_KINDS = ["org", "site", "vehicle", "route", "user"] as const;
export type RoomKind = (typeof ROOM_KINDS)[number];

export interface Room {
  kind: RoomKind;
  id: string;
}

const ROOM =
  /^(org|site|vehicle|route|user):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

/** `kind:<uuid>`, lower-case; anything else is not a room. */
export function parseRoom(value: unknown): Room | null {
  if (typeof value !== "string") return null;
  const match = ROOM.exec(value);
  return match ? { kind: match[1] as RoomKind, id: match[2] } : null;
}

export const roomName = (room: Room) => `${room.kind}:${room.id}`;
