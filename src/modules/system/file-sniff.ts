/** Bytes needed to recognise every accepted type. */
export const SNIFF_BYTES = 12;

/**
 * The type of a file from its first bytes (magic numbers), never from the
 * uploader's Content-Type or file name. Only raster images are accepted:
 * SVG (script), HTML and anything unrecognised are refused.
 */
export function sniffMime(head: Buffer): string | null {
  if (
    head.length >= 8 &&
    head
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return "image/png";
  }
  if (
    head.length >= 3 &&
    head[0] === 0xff &&
    head[1] === 0xd8 &&
    head[2] === 0xff
  ) {
    return "image/jpeg";
  }
  if (
    head.length >= 12 &&
    head.subarray(0, 4).toString("latin1") === "RIFF" &&
    head.subarray(8, 12).toString("latin1") === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

export const FILE_PURPOSES = [
  "ORG_LOGO",
  "PASSENGER_PHOTO",
  "STAFF_PHOTO",
] as const;
export type FilePurpose = (typeof FILE_PURPOSES)[number];

/** Who may upload / read a file of each purpose (tenant permissions; null = any signed-in user of the organisation). */
export const PURPOSE_RULES: Record<
  FilePurpose,
  {
    upload: "org_settings.manage" | "passenger.manage" | "staff.manage";
    read: "passenger.view" | "staff.view" | null;
    mimes: string[];
  }
> = {
  ORG_LOGO: {
    upload: "org_settings.manage",
    read: null,
    mimes: ["image/png", "image/jpeg", "image/webp"],
  },
  PASSENGER_PHOTO: {
    upload: "passenger.manage",
    read: "passenger.view",
    mimes: ["image/png", "image/jpeg", "image/webp"],
  },
  STAFF_PHOTO: {
    upload: "staff.manage",
    read: "staff.view",
    mimes: ["image/png", "image/jpeg", "image/webp"],
  },
};

/** A display name safe for headers and screens: no path, no control or quote characters. */
export function safeFileName(raw: string | undefined): string {
  const base = (raw ?? "").split(/[\\/]/).pop() ?? "";
  const clean = base
    // eslint-disable-next-line no-control-regex -- stripping control characters is the point
    .replace(/[\u0000-\u001f\u007f"<>\\]/g, "")
    .trim()
    .slice(0, 200);
  return clean || "upload";
}
