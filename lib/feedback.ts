import { prisma } from "@/lib/prisma";
import { identityFields } from "@/lib/telemetry";
import {
  type InstallIdentity,
  isPlainObject,
  parseInstallIdentity,
  str,
  timestamp,
} from "@/lib/wire";

/**
 * What someone wrote in Trace's `/feedback` pane.
 *
 * This is the only endpoint that accepts prose from an install, and the only
 * table that stores it. Everything else the app sends is a verb, a number or a
 * date, shaped so that nothing typed can end up in it — see the comment on
 * `CommandUsageDaily`. Keeping the two apart is what lets both claims stay
 * true at once: the counts really are anonymous, and this really is a message
 * someone chose to send us with their machine attached.
 *
 * It carries the same identity block a heartbeat does, so a message lands on
 * the right row in /admin/installs rather than in an anonymous pile — the join
 * to how long they have had Trace and what they actually use is most of what
 * makes feedback readable.
 */

/** The kinds the app ships today. See `FeedbackKind` in the Trace repo. */
export const FEEDBACK_KINDS = new Set([
  "broken",
  "missing",
  "friction",
  "praise",
]);

/** The areas the app's picker offers. See `FeedbackArea` in the Trace repo. */
export const FEEDBACK_AREAS = new Set([
  "board",
  "journal",
  "agent",
  "capture",
  "recall",
  "usage",
  "connectors",
  "voice",
  "elsewhere",
]);

/** Long enough for a considered bug report, short enough to bound the row. */
const MAX_MESSAGE = 4000;
const MAX_CONTACT = 160;

/**
 * A value the app sent that this deploy doesn't recognise.
 *
 * Kept rather than refused, for the reason `parseHeartbeat` drops unknown verbs
 * instead of rejecting the request: an app update that adds a kind must not be
 * unable to send feedback until the server catches up, because the version
 * people most want to complain about is the one that just landed. The charset
 * is what makes keeping it safe — a slug can carry a new enum case and cannot
 * carry a sentence, so no prose reaches these columns by the back door.
 */
const SLUG_RE = /^[a-z][a-z0-9-]{0,31}$/;

/** How the pane was reached. See `FeedbackSource` in the Trace repo. */
export const FEEDBACK_SOURCES = new Set(["command", "prompt"]);

export type FeedbackSubmission = InstallIdentity & {
  clientId: string;
  kind: string;
  area: string | null;
  message: string;
  contact: string | null;
  source: string;
  writtenAt: Date;
};

type ParseResult =
  | { ok: true; value: FeedbackSubmission }
  | { ok: false; error: string };

const CLIENT_ID_RE = /^[0-9a-f-]{8,64}$/i;

export function parseFeedback(raw: unknown): ParseResult {
  if (!isPlainObject(raw)) return { ok: false, error: "Invalid request body" };

  const identity = parseInstallIdentity(raw);
  if (!identity.ok) return identity;

  const clientId = str(raw, "client_id", 64);
  if (!clientId || !CLIENT_ID_RE.test(clientId)) {
    return { ok: false, error: "client_id must be a device-minted id" };
  }

  const kindRaw = str(raw, "kind", 32);
  if (!kindRaw) return { ok: false, error: "kind is required" };
  const kind = FEEDBACK_KINDS.has(kindRaw)
    ? kindRaw
    : SLUG_RE.test(kindRaw)
      ? kindRaw
      : "other";

  const areaRaw = str(raw, "area", 32);
  const area = !areaRaw
    ? null
    : FEEDBACK_AREAS.has(areaRaw) || SLUG_RE.test(areaRaw)
      ? areaRaw
      : null;

  // The one field with no fallback. An empty message is not feedback, and
  // storing it would put a row in the console that costs a read and says
  // nothing.
  const message = str(raw, "message", MAX_MESSAGE);
  if (!message) {
    return { ok: false, error: "message is required" };
  }

  const contact = str(raw, "contact", MAX_CONTACT);

  // Absent means an older build that predates the prompt, and every message
  // from one of those was typed — so the default is the true answer for them
  // rather than a placeholder. A value we don't recognise follows the same
  // slug rule as `kind`, for the same deployment-order reason.
  const sourceRaw = str(raw, "source", 32);
  const source = !sourceRaw
    ? "command"
    : FEEDBACK_SOURCES.has(sourceRaw) || SLUG_RE.test(sourceRaw)
      ? sourceRaw
      : "command";

  // Falls back to now rather than refusing: a device with a broken clock still
  // has something to say, and `createdAt` records our own reckoning anyway.
  const writtenAt = timestamp(raw["written_at"]) ?? new Date();

  return {
    ok: true,
    value: {
      ...identity.value,
      clientId,
      kind,
      area,
      message,
      contact,
      source,
      writtenAt,
    },
  };
}

/**
 * Stores one message, creating or refreshing the install row it belongs to.
 *
 * The upsert is not defensive padding. This endpoint carries a full identity
 * block precisely so it can stand alone: feedback has a foreign key to
 * `installs`, and a plain insert would fail for a Mac whose first heartbeat
 * hasn't landed yet — which is the first hour of every install, and the hour
 * with the most to say about onboarding.
 *
 * Returns `duplicate: true` when this exact `clientId` was already stored,
 * which is a success as far as the app is concerned: it means an earlier
 * delivery landed and only the response was lost, and the row it should now
 * drop is the one it is retrying.
 */
export async function recordFeedback(
  submission: FeedbackSubmission,
): Promise<{ duplicate: boolean }> {
  const now = new Date();

  const fields = identityFields(submission, now);
  await prisma.install.upsert({
    where: { id: submission.installId },
    create: {
      id: submission.installId,
      firstSeenAt: submission.firstSeenAt,
      ...fields,
    },
    // Deliberately does NOT touch `lastSeenAt`'s meaning as a heartbeat: this
    // *is* the install being alive, and a message is a stronger signal of that
    // than a timer firing.
    update: fields,
  });

  const existing = await prisma.feedback.findUnique({
    where: { clientId: submission.clientId },
    select: { id: true },
  });
  if (existing) return { duplicate: true };

  await prisma.feedback.create({
    data: {
      clientId: submission.clientId,
      installId: submission.installId,
      kind: submission.kind,
      area: submission.area,
      message: submission.message,
      contact: submission.contact,
      source: submission.source,
      // The build it was written on, not the one the install is on now — see
      // the model comment.
      version: submission.version,
      build: submission.build,
      channel: submission.channel,
      writtenAt: submission.writtenAt,
    },
  });

  return { duplicate: false };
}

// MARK: - Reading, for the console

const FEEDBACK_COLUMNS = {
  id: true,
  installId: true,
  kind: true,
  area: true,
  message: true,
  contact: true,
  source: true,
  version: true,
  build: true,
  channel: true,
  writtenAt: true,
  createdAt: true,
  resolvedAt: true,
} as const;

export type FeedbackRow = Awaited<ReturnType<typeof recentFeedback>>[number];

/**
 * The fleet's messages, newest first, with enough of the machine attached to
 * read them without a second query.
 *
 * Unresolved first, then by arrival. Sorting purely by date would bury the one
 * thing this list is for — what is still owed an answer — under a week of
 * things already dealt with.
 */
export async function recentFeedback(limit = 12) {
  const rows = await prisma.feedback.findMany({
    orderBy: [{ resolvedAt: { sort: "asc", nulls: "first" } }, { createdAt: "desc" }],
    take: limit,
    select: {
      ...FEEDBACK_COLUMNS,
      install: { select: { note: true, serialCipher: true } },
    },
  });
  return rows;
}

/** Everything one install has said, newest first. */
export async function feedbackForInstall(installId: string) {
  return prisma.feedback.findMany({
    where: { installId },
    orderBy: { createdAt: "desc" },
    select: FEEDBACK_COLUMNS,
  });
}

/** The number above the table: how much is still owed a reply. */
export async function unresolvedFeedbackCount(): Promise<number> {
  return prisma.feedback.count({ where: { resolvedAt: null } });
}

/**
 * How many messages each of these installs has, and how many are open.
 *
 * Batched by id rather than counted per row, because the fleet table renders
 * every install at once and a count inside that loop is one query per machine.
 */
export async function feedbackCountsByInstall(installIds: string[]) {
  if (installIds.length === 0) return new Map<string, { total: number; open: number }>();

  const rows = await prisma.feedback.groupBy({
    by: ["installId", "resolvedAt"],
    where: { installId: { in: installIds } },
    _count: { _all: true },
  });

  const counts = new Map<string, { total: number; open: number }>();
  for (const row of rows) {
    const entry = counts.get(row.installId) ?? { total: 0, open: 0 };
    entry.total += row._count._all;
    if (row.resolvedAt === null) entry.open += row._count._all;
    counts.set(row.installId, entry);
  }
  return counts;
}

/**
 * How many messages were typed versus prompted — the number that says whether
 * the offer is worth what it costs.
 *
 * Counted over everything rather than a recent window, on purpose: the prompt
 * fires at most once per person in their life, so a 30-day slice would measure
 * how many people happened to cross the threshold this month rather than what
 * asking actually produced.
 */
export async function feedbackSourceSplit() {
  const rows = await prisma.feedback.groupBy({
    by: ["source"],
    _count: { _all: true },
  });
  const counts = { command: 0, prompt: 0, total: 0 };
  for (const row of rows) {
    if (row.source === "prompt") counts.prompt += row._count._all;
    else counts.command += row._count._all;
    counts.total += row._count._all;
  }
  return counts;
}

/** Marks one message dealt with, or puts it back. */
export async function setFeedbackResolved(id: string, resolved: boolean) {
  await prisma.feedback.update({
    where: { id },
    data: { resolvedAt: resolved ? new Date() : null },
  });
}
