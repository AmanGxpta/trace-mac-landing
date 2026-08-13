/**
 * What an install says about itself, and the primitives for reading it.
 *
 * Two endpoints now take this same block — `/api/telemetry/heartbeat` twice a
 * day, and `/api/invite/redeem` once in an install's life — and they have to
 * agree on it completely: the redeem call is what *creates* the install row that
 * every later heartbeat updates, so a field parsed differently in the two places
 * would show up as an install that changes its own identity on its second
 * request. One definition, imported by both.
 */

export const ID_SOURCES = new Set(["serial", "uuid", "random"]);
export const CHANNELS = new Set(["beta", "public"]);

/** `install_id` is 128 bits of hex we generated — anything else is junk. */
export const INSTALL_ID_RE = /^[0-9a-f]{32}$/;

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function str(
  body: Record<string, unknown>,
  key: string,
  maxLength: number,
): string | null {
  const value = body[key];
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength) return null;
  return trimmed;
}

/** Unix seconds to a Date, rejecting anything outside a sane window. */
export function timestamp(value: unknown): Date | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  // 2020-01-01 .. 2100-01-01. A clock this far out is a broken device, and its
  // dates would sort ahead of every real row forever.
  if (value < 1577836800 || value > 4102444800) return null;
  return new Date(value * 1000);
}

export type InstallIdentity = {
  installId: string;
  idSource: string;
  /** The hardware serial, plain on the wire and encrypted before it is stored. */
  serial: string | null;
  version: string;
  build: string;
  channel: string;
  osVersion: string;
  arch: string;
  firstSeenAt: Date;
};

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

export function parseInstallIdentity(
  raw: Record<string, unknown>,
): Parsed<InstallIdentity> {
  const installId = str(raw, "install_id", 32);
  if (!installId || !INSTALL_ID_RE.test(installId)) {
    return { ok: false, error: "install_id must be 32 lowercase hex characters" };
  }

  const idSource = str(raw, "id_source", 16);
  if (!idSource || !ID_SOURCES.has(idSource)) {
    return { ok: false, error: "id_source must be serial, uuid, or random" };
  }

  // Optional: builds before 1.15 don't send it, and a heartbeat is never
  // refused for missing it — the licence check matters more than the label.
  const serial = str(raw, "serial", 64);

  const channel = str(raw, "channel", 16);
  if (!channel || !CHANNELS.has(channel)) {
    return { ok: false, error: "channel must be beta or public" };
  }

  const version = str(raw, "version", 32);
  const build = str(raw, "build", 32);
  const osVersion = str(raw, "os_version", 32);
  const arch = str(raw, "arch", 16);
  if (!version || !build || !osVersion || !arch) {
    return { ok: false, error: "Missing version, build, os_version, or arch" };
  }

  const firstSeenAt = timestamp(raw["first_seen_at"]);
  if (!firstSeenAt) {
    return { ok: false, error: "first_seen_at must be a unix timestamp" };
  }

  return {
    ok: true,
    value: {
      installId,
      idSource,
      serial,
      version,
      build,
      channel,
      osVersion,
      arch,
      firstSeenAt,
    },
  };
}
