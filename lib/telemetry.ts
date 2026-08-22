import { prisma } from "@/lib/prisma";
import { Prisma } from "@/lib/generated/prisma/client";
import { encryptSerial } from "@/lib/serial";
import {
  type InstallIdentity,
  isPlainObject,
  parseInstallIdentity,
  timestamp,
} from "@/lib/wire";

/**
 * Trace's install check-in.
 *
 * One call does two jobs: it tells us the install is alive and what version it
 * is on, and its *response* is the licence — whether this Mac may still run,
 * and until when. That pairing is deliberate. A separate licence poll would be
 * a second clock that can disagree with this one about whether an install is
 * live.
 *
 * The command counts are the only optional part of the payload, and they arrive
 * pre-aggregated by the app: a verb, a day, a source, a number. Nothing the
 * user typed is in here, and `CommandUsageDaily` has no column that could hold
 * it if it were.
 */

/**
 * Every slash command Trace will send, under its canonical name.
 *
 * Mirrors `SlashCommandCatalog` in the Trace repo. Users can rename commands,
 * and a renamed spelling is user-authored text — the app maps back to these
 * before counting, so nothing here should ever be a name someone chose.
 *
 * `__unknown` is what an unparseable verb is counted as. The count is useful
 * (people are reaching for verbs that don't exist); the text they typed is not
 * collected.
 *
 * **Anything missing here is silently discarded**, not stored under another
 * name — `parseHeartbeat` drops unrecognised rows so a new command can ship
 * before this deploy knows about it. That is the right trade for a week of
 * skew and the wrong one for a year: `/recall`, `/graph`, `/today`,
 * `/priorities` and the three `github-*` verbs had all shipped in the app and
 * were absent from this set, so every count for them was thrown away on
 * arrival and no amount of later editing brings those days back. Adding a verb
 * to `SlashCommandCatalog` means adding it here in the same change.
 */
export const CANONICAL_VERBS = new Set([
  "add-tag",
  "agent-logs",
  "canvas",
  "capture-screen",
  "claude-key",
  "claude-usage",
  "claude-usage-advanced",
  "cli",
  "config",
  "create-section",
  "delete-project",
  "done",
  "feedback",
  "filter",
  // What `/recall` shipped as. Kept because installs on older builds still
  // count under it, and dropping the spelling would delete their history.
  "find",
  "github-connect",
  "github-disconnect",
  "github-sync",
  "graph",
  "help",
  "hide-tags",
  "inbox",
  "linear-connect",
  "linear-disconnect",
  "linear-sync",
  "log",
  "new",
  "priorities",
  "recall",
  "recap",
  "remove-section",
  "remove-tag",
  "rename-project",
  "show-active",
  "show-all",
  "show-tags",
  "slack-connect",
  "slack-disconnect",
  "slack-sync",
  "task",
  "temp-logs",
  "today",
  "trust",
  "usage",
  "weekly",
  "whatsonmyplate",
  "work",
  "__unknown",
]);

/** Typed by a person, driven by an agent over MCP, or spoken. */
export const SOURCES = new Set(["ui", "agent", "voice"]);

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Bounds a single request. A year of heavy use is a few hundred rows. */
const MAX_COMMAND_ROWS = 2000;

/**
 * Writes are skipped for a check-in that arrives sooner than this after the
 * last one. The real cadence is twelve hours, so this only ever catches a retry
 * storm or someone poking the endpoint.
 *
 * Deliberately **drops the write, not the response**: a rate-limited install
 * still gets its verdict. Withholding that would mean a client hammering us is
 * also a client that can't learn it's been disabled.
 */
const MIN_INTERVAL_SECONDS = 10;

export type CommandRow = {
  day: string;
  verb: string;
  source: string;
  count: number;
};

export type Heartbeat = InstallIdentity & {
  betaExpiresAt: Date | null;
  betaState: string | null;
  /**
   * The code this install unlocked with, as the app remembers it. Null for
   * anyone who unlocked under the old baked-hash gate — those builds never kept
   * the plaintext — and for release builds, which have no gate.
   */
  inviteCode: string | null;
  /**
   * `null` when the user has the toggle off, which is a different fact from an
   * empty array (on, but nothing used today) and is stored as such.
   */
  commands: CommandRow[] | null;
  /** Rows dropped for an unrecognised verb or source — see `parseHeartbeat`. */
  dropped: number;
};

export type Verdict = {
  status: "active" | "disabled";
  message: string | null;
  /** Unix seconds, or null when no refresh has been granted. */
  beta_expires_at: number | null;
  /** Command rows up to and including this day may be deleted by the app. */
  ack_through: string | null;
};

type ParseResult =
  | { ok: true; value: Heartbeat }
  | { ok: false; error: string };

// MARK: - Validation

/**
 * Validates the wire shape.
 *
 * Unknown *verbs and sources are dropped, not rejected* — the request still
 * lands with the rows we understood. Rejecting outright would mean that the day
 * Trace ships a new slash command, every updated install loses all of its
 * telemetry until the server catches up, which inverts the deployment order:
 * the client would only be safe to release *after* the server knew about it.
 * Dropping keeps the two independently deployable, and `dropped` makes the
 * disagreement visible rather than silent.
 *
 * Malformed *envelopes* are still rejected, because those are junk rather than
 * a version skew.
 */
export function parseHeartbeat(raw: unknown): ParseResult {
  if (!isPlainObject(raw)) return { ok: false, error: "Invalid request body" };

  const identity = parseInstallIdentity(raw);
  if (!identity.ok) return identity;

  let betaExpiresAt: Date | null = null;
  let betaState: string | null = null;
  let inviteCode: string | null = null;
  if (isPlainObject(raw["beta"])) {
    const beta = raw["beta"];
    betaExpiresAt = timestamp(beta["expires_at"]);
    betaState = typeof beta["state"] === "string" ? beta["state"].slice(0, 32) : null;
    inviteCode =
      typeof beta["invite_code"] === "string"
        ? beta["invite_code"].trim().toUpperCase().slice(0, 32) || null
        : null;
  }

  // Absent means the user turned command sharing off. An empty array means it
  // is on and nothing was used — a different fact, kept distinct.
  let commands: CommandRow[] | null = null;
  let dropped = 0;

  if (raw["commands"] !== undefined) {
    if (!Array.isArray(raw["commands"])) {
      return { ok: false, error: "commands must be an array" };
    }
    if (raw["commands"].length > MAX_COMMAND_ROWS) {
      return { ok: false, error: "Too many command rows" };
    }

    commands = [];
    for (const entry of raw["commands"]) {
      if (!isPlainObject(entry)) {
        dropped++;
        continue;
      }
      const day = typeof entry["day"] === "string" ? entry["day"] : "";
      const verb = typeof entry["verb"] === "string" ? entry["verb"] : "";
      const source = typeof entry["source"] === "string" ? entry["source"] : "";
      const count = entry["count"];

      const valid =
        DAY_RE.test(day) &&
        !Number.isNaN(Date.parse(`${day}T00:00:00Z`)) &&
        CANONICAL_VERBS.has(verb) &&
        SOURCES.has(source) &&
        typeof count === "number" &&
        Number.isInteger(count) &&
        count > 0 &&
        count <= 1_000_000;

      if (!valid) {
        dropped++;
        continue;
      }
      commands.push({ day, verb, source, count });
    }
  }

  return {
    ok: true,
    value: {
      ...identity.value,
      betaExpiresAt,
      betaState,
      inviteCode,
      commands,
      dropped,
    },
  };
}

// MARK: - Recording

/**
 * The newest day the app may delete locally.
 *
 * **Everything strictly below the newest day in the payload**, which is a
 * deliberately conservative rule and the one place this design could go quietly
 * wrong.
 *
 * Counts merge with `GREATEST`, not `+=`, so that a resent day can't double
 * itself. That is only correct while a day's local counter rises monotonically
 * — and it stops rising monotonically the moment the app deletes a day that is
 * still being written to. Acking the current day would have the app drop a row
 * at 12, count 3 more, resend 3, and `GREATEST(12, 3)` would keep 12 while the
 * truth was 15.
 *
 * So the newest day in any payload is never acked: it may well be today. The
 * cost is that one already-complete day gets resent once more after an offline
 * stretch, which is idempotent and a few bytes.
 */
function ackThrough(commands: CommandRow[]): string | null {
  if (commands.length === 0) return null;
  const days = [...new Set(commands.map((c) => c.day))].sort();
  return days.length < 2 ? null : days[days.length - 2];
}

/**
 * The columns any request from an install refreshes, whatever brought it here.
 *
 * Shared with `/api/invite/redeem`, which is usually the *first* thing an
 * install ever sends — a minute before its first heartbeat. Both write these
 * same columns so a redemption creates a row indistinguishable from one a
 * heartbeat would have created, and the panel shows a new tester the moment
 * they unlock rather than a minute later.
 *
 * Re-encrypted on every call rather than written once: a fresh IV each time
 * costs nothing, and it means a serial that was missing (pre-1.15 build) or
 * stored under a rotated key repairs itself on the next request instead of
 * needing a backfill.
 */
export function identityFields(identity: InstallIdentity, now: Date) {
  const serialCipher = identity.serial ? encryptSerial(identity.serial) : null;
  return {
    idSource: identity.idSource,
    lastSeenAt: now,
    ...(serialCipher ? { serialCipher } : {}),
    version: identity.version,
    build: identity.build,
    channel: identity.channel,
    osVersion: identity.osVersion,
    arch: identity.arch,
  };
}

/** What the app is told, given the install's row. */
function verdictFor(install: {
  status: string;
  statusMessage: string | null;
  betaExpiresAtOverride: Date | null;
}): Omit<Verdict, "ack_through"> {
  return {
    status: install.status === "disabled" ? "disabled" : "active",
    message: install.statusMessage,
    beta_expires_at: install.betaExpiresAtOverride
      ? Math.floor(install.betaExpiresAtOverride.getTime() / 1000)
      : null,
  };
}

/**
 * Upserts the install, merges any command counts, and returns the verdict.
 */
export async function recordHeartbeat(hb: Heartbeat): Promise<Verdict> {
  const now = new Date();

  const existing = await prisma.install.findUnique({
    where: { id: hb.installId },
    select: {
      status: true,
      statusMessage: true,
      betaExpiresAtOverride: true,
      lastSeenAt: true,
    },
  });

  // Too soon since the last one: keep the row as it stands, but still answer.
  //
  // The `>= 0` is load-bearing. A stored timestamp in the *future* — clock
  // skew on a device, a bad backfill, a timezone mistake writing local
  // wall-clock into a timezone-less column — makes this difference negative,
  // and a negative number is also "less than ten seconds". Without the floor
  // such a row is rate-limited on every check-in forever: it never updates, so
  // it never corrects itself, and the install silently stops reporting while
  // still appearing to check in fine.
  const sinceLast = existing
    ? now.getTime() - existing.lastSeenAt.getTime()
    : Infinity;

  if (existing && sinceLast >= 0 && sinceLast < MIN_INTERVAL_SECONDS * 1000) {
    return { ...verdictFor(existing), ack_through: null };
  }

  const fields = {
    ...identityFields(hb, now),
    betaExpiresAt: hb.betaExpiresAt,
    betaState: hb.betaState,
  };

  const install = await prisma.install.upsert({
    where: { id: hb.installId },
    // `firstSeenAt` is set once, on create, and never updated. It is the app's
    // own reckoning of when this install began, and the answer to "how long has
    // this person actually had Trace" — which is exactly the question a beta
    // refresh would otherwise erase.
    create: { id: hb.installId, firstSeenAt: hb.firstSeenAt, ...fields },
    update: fields,
    select: {
      status: true,
      statusMessage: true,
      betaExpiresAtOverride: true,
    },
  });

  if (hb.inviteCode) {
    await attachRedemptionIfMissing(hb.installId, hb.inviteCode);
  }

  if (hb.commands && hb.commands.length > 0) {
    await mergeCommandCounts(hb.installId, hb.commands);
  }

  return {
    ...verdictFor(install),
    ack_through: hb.commands ? ackThrough(hb.commands) : null,
  };
}

/**
 * Re-attaches an install to the code it says it holds, when nothing here says
 * otherwise.
 *
 * Repair only, and deliberately weak: it creates a missing row and never
 * touches an existing one, and it does not check the cap. The seat was granted
 * at redemption — refusing to re-record it because the code has since filled up
 * would lose an attribution we already made, which is the opposite of the job.
 * Moving an install between channels stays the redeem endpoint's business,
 * where the caps and the closed check live.
 *
 * A code the app names but this table has never heard of is ignored. That is
 * either a database restored from before the code was created, or a client
 * sending something invented; neither is worth minting a code row for.
 */
async function attachRedemptionIfMissing(installId: string, code: string) {
  const invite = await prisma.inviteCode.findUnique({
    where: { code },
    select: { id: true, trialDays: true },
  });
  if (!invite) return;

  await prisma.inviteRedemption.upsert({
    where: { installId },
    create: { codeId: invite.id, installId, trialDays: invite.trialDays },
    update: {},
  });
}

/**
 * One statement for the whole batch, merging with `GREATEST` so a resent day
 * settles at the true count instead of accumulating one copy per delivery.
 */
async function mergeCommandCounts(installId: string, rows: CommandRow[]) {
  const values = Prisma.join(
    rows.map(
      (r) =>
        Prisma.sql`(${installId}, ${r.day}::date, ${r.verb}, ${r.source}, ${r.count})`,
    ),
  );

  await prisma.$executeRaw`
    INSERT INTO "command_usage_daily" ("installId", "day", "verb", "source", "count")
    VALUES ${values}
    ON CONFLICT ("installId", "day", "verb", "source")
    DO UPDATE SET "count" = GREATEST("command_usage_daily"."count", EXCLUDED."count")
  `;
}
