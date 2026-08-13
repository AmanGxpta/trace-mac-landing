import { prisma } from "@/lib/prisma";
import { identityFields } from "@/lib/telemetry";
import {
  type InstallIdentity,
  type Parsed,
  isPlainObject,
  parseInstallIdentity,
  str,
} from "@/lib/wire";

/**
 * Invite codes, and the one endpoint that can honour them.
 *
 * ## Why the server decides
 *
 * Until now the code was a property of the build: a single SHA-256 in the app's
 * Info.plist, checked entirely on the device. That made three things impossible
 * at once — a second channel without a second DMG, withdrawing a code that had
 * leaked, and knowing which code anyone had typed. Validation lives here now, so
 * a code is a row that can be created at 2am and closed at 3.
 *
 * The cost is real and was accepted deliberately: **there is no offline
 * redemption.** A first launch with no network cannot unlock, and the app says
 * so in those words rather than claiming the code is wrong. The alternative —
 * keeping the baked hash as a fallback — is a code that can never be withdrawn,
 * which is the thing this whole change exists to fix.
 *
 * ## Closing, not deleting
 *
 * Nothing here removes a code. `closeInviteCode` stops new redemptions and
 * leaves every install that already unlocked exactly as it was; cutting a
 * specific person off is still a per-install disable on /admin/installs. A hard
 * delete would cascade the redemptions away with it, so the day a channel ended
 * would also be the day it stopped having been a channel.
 */

/** Codes are compared uppercase, matching what the app sends. */
export function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase();
}

/** Letters and digits only, so a code survives being read aloud or re-typed. */
const CODE_RE = /^[A-Z0-9][A-Z0-9-]{2,31}$/;

export type RedeemRequest = {
  identity: InstallIdentity;
  code: string;
};

export function parseRedeemRequest(raw: unknown): Parsed<RedeemRequest> {
  if (!isPlainObject(raw)) return { ok: false, error: "Invalid request body" };

  const identity = parseInstallIdentity(raw);
  if (!identity.ok) return identity;

  const code = str(raw, "code", 32);
  if (!code) return { ok: false, error: "code is required" };

  return { ok: true, value: { identity: identity.value, code: normalizeCode(code) } };
}

/**
 * Why a code was refused.
 *
 * Separated rather than collapsed into one "invalid", because the app says
 * something different for each and the difference is the whole support
 * conversation: `unknown` is a typo, `exhausted` is a code that worked for
 * somebody else first, and `closed` is one that has been withdrawn.
 */
export type RedeemRefusal = "unknown" | "closed" | "expired" | "exhausted";

export type RedeemResult =
  | {
      ok: true;
      code: string;
      label: string | null;
      /** Null when the code doesn't override the build's own window. */
      trialDays: number | null;
      expiresAt: Date | null;
    }
  | { ok: false; reason: RedeemRefusal };

/**
 * Checks a code, records who used it, and grants the window.
 *
 * Everything happens in one transaction behind an advisory lock taken on the
 * code itself. Without the lock, two Macs redeeming the last seat of a capped
 * code within the same instant both count the redemptions before either inserts,
 * and both get in — the count-then-insert is only atomic if something serialises
 * the pair. The lock is held for the length of one insert, and it is per code,
 * so redemptions of *different* codes never wait on each other.
 *
 * Re-redeeming is not an error. An install that already holds this code is
 * refreshed in place and never counted twice, so a support conversation that
 * ends in "type it again" cannot burn a second seat of a 1-of-1 code.
 */
export async function redeemInvite(req: RedeemRequest): Promise<RedeemResult> {
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    // Serialises redemptions of this code against each other for the rest of
    // the transaction. `hashtext` is stable within a database, which is all
    // that is asked of it — collisions between two different codes would cost
    // one of them a moment's wait and nothing else.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${req.code}))`;

    const invite = await tx.inviteCode.findUnique({
      where: { code: req.code },
      select: {
        id: true,
        code: true,
        label: true,
        maxRedemptions: true,
        expiresAt: true,
        trialDays: true,
        closedAt: true,
      },
    });

    if (!invite) return { ok: false, reason: "unknown" } as const;
    if (invite.closedAt) return { ok: false, reason: "closed" } as const;
    if (invite.expiresAt && invite.expiresAt <= now) {
      return { ok: false, reason: "expired" } as const;
    }

    // The install row is written *before* the cap is checked and before the
    // redemption lands, because the redemption has a foreign key to it and this
    // call is usually the first thing an install ever sends — its first
    // heartbeat is still a minute away. A refused code therefore still leaves a
    // row behind, which is the honest record: that Mac did run Trace, it just
    // isn't unlocked. It shows in the panel as an install with no channel.
    await tx.install.upsert({
      where: { id: req.identity.installId },
      create: {
        id: req.identity.installId,
        firstSeenAt: req.identity.firstSeenAt,
        ...identityFields(req.identity, now),
      },
      update: identityFields(req.identity, now),
    });

    if (invite.maxRedemptions !== null) {
      // Excludes this install, so re-entering a code you already hold is never
      // what pushes its own code over the cap.
      const held = await tx.inviteRedemption.count({
        where: { codeId: invite.id, installId: { not: req.identity.installId } },
      });
      if (held >= invite.maxRedemptions) {
        return { ok: false, reason: "exhausted" } as const;
      }
    }

    const expiresAt = invite.trialDays
      ? new Date(now.getTime() + invite.trialDays * 86400 * 1000)
      : null;

    await tx.inviteRedemption.upsert({
      where: { installId: req.identity.installId },
      create: {
        codeId: invite.id,
        installId: req.identity.installId,
        redeemedAt: now,
        trialDays: invite.trialDays,
        expiresAt,
      },
      // Typing a different code moves the install to that channel rather than
      // adding a second one — see the model comment on InviteRedemption.
      update: {
        codeId: invite.id,
        redeemedAt: now,
        trialDays: invite.trialDays,
        expiresAt,
      },
    });

    // A code with its own window drives the licence through the same column a
    // manual "Refresh 30 days" writes, so there is one answer to "when does
    // this Mac stop working" rather than two that can disagree. Left alone when
    // the code has no window of its own: the server does not know what the
    // build's default is, and writing a guess here would quietly reset every
    // uncustomised channel to whatever number this file happened to contain.
    if (expiresAt) {
      const current = await tx.install.findUnique({
        where: { id: req.identity.installId },
        select: { betaExpiresAtOverride: true },
      });
      // Never moves a granted expiry earlier. Redeeming a 7-day code on a Mac
      // that was already given 30 days must not take 23 of them back.
      if (!current?.betaExpiresAtOverride || current.betaExpiresAtOverride < expiresAt) {
        await tx.install.update({
          where: { id: req.identity.installId },
          data: { betaExpiresAtOverride: expiresAt },
        });
      }
    }

    return {
      ok: true,
      code: invite.code,
      label: invite.label,
      trialDays: invite.trialDays,
      expiresAt,
    } as const;
  });
}

// MARK: - The console

export type InviteCodeRow = Awaited<ReturnType<typeof listInviteCodes>>[number];

/**
 * Every code with how far through it is.
 *
 * `redeemed` counts installs, and `live` counts the ones heard from in the last
 * 48 hours — the pair is the only thing that separates a channel that landed
 * from one that got downloaded and abandoned, which is the question a list of
 * codes is being read to answer.
 */
export async function listInviteCodes() {
  const quietBefore = new Date(Date.now() - 48 * 3600 * 1000);

  const [codes, counts, live] = await Promise.all([
    prisma.inviteCode.findMany({ orderBy: [{ closedAt: "asc" }, { createdAt: "desc" }] }),
    prisma.inviteRedemption.groupBy({ by: ["codeId"], _count: { _all: true } }),
    prisma.inviteRedemption.groupBy({
      by: ["codeId"],
      _count: { _all: true },
      where: { install: { lastSeenAt: { gte: quietBefore } } },
    }),
  ]);

  const redeemedBy = new Map(counts.map((c) => [c.codeId, c._count._all]));
  const liveBy = new Map(live.map((c) => [c.codeId, c._count._all]));

  const now = new Date();
  return codes.map((code) => {
    const redeemed = redeemedBy.get(code.id) ?? 0;
    const lapsed = !!code.expiresAt && code.expiresAt <= now;
    const full = code.maxRedemptions !== null && redeemed >= code.maxRedemptions;
    return {
      ...code,
      redeemed,
      live: liveBy.get(code.id) ?? 0,
      lapsed,
      full,
      /** What the next person to type it would get. */
      accepting: !code.closedAt && !lapsed && !full,
    };
  });
}

/** The installs on one code, for the panel's expandable row. */
export async function installsForCode(codeId: string) {
  return prisma.inviteRedemption.findMany({
    where: { codeId },
    orderBy: { redeemedAt: "desc" },
    select: {
      redeemedAt: true,
      install: {
        select: {
          id: true,
          note: true,
          version: true,
          status: true,
          lastSeenAt: true,
        },
      },
    },
  });
}

export type NewInviteCode = {
  code: string;
  label?: string;
  maxRedemptions?: number | null;
  expiresAt?: Date | null;
  trialDays?: number | null;
  note?: string;
};

/** Refused rather than silently mangled — a code is typed by a human later. */
export class InviteCodeError extends Error {}

export async function createInviteCode(input: NewInviteCode) {
  const code = normalizeCode(input.code);
  if (!CODE_RE.test(code)) {
    throw new InviteCodeError(
      "A code is 3–32 characters, letters, digits and dashes.",
    );
  }

  const clash = await prisma.inviteCode.findUnique({ where: { code } });
  if (clash) {
    // Reusing a closed code would silently attach a new channel's redemptions
    // to the old one's, which is worse than making someone pick another word.
    throw new InviteCodeError(`${code} already exists.`);
  }

  return prisma.inviteCode.create({
    data: {
      code,
      label: input.label?.trim() || null,
      maxRedemptions: input.maxRedemptions ?? null,
      expiresAt: input.expiresAt ?? null,
      trialDays: input.trialDays ?? null,
      note: input.note?.trim() || null,
    },
  });
}

/**
 * Stops new redemptions. Everyone already on the code keeps their window — see
 * the file comment.
 */
export async function closeInviteCode(id: string) {
  await prisma.inviteCode.update({
    where: { id },
    data: { closedAt: new Date() },
  });
}

export async function reopenInviteCode(id: string) {
  await prisma.inviteCode.update({ where: { id }, data: { closedAt: null } });
}

/**
 * Edits the terms.
 *
 * Only ever changes what the *next* person to type it gets: installs already on
 * the code hold the `trialDays` and `expiresAt` they were granted, copied onto
 * their redemption row at the time. Lowering a cap below what has already gone
 * out is allowed and simply means the code stops accepting.
 */
export async function updateInviteCode(
  id: string,
  input: Omit<NewInviteCode, "code">,
) {
  await prisma.inviteCode.update({
    where: { id },
    data: {
      label: input.label?.trim() || null,
      maxRedemptions: input.maxRedemptions ?? null,
      expiresAt: input.expiresAt ?? null,
      trialDays: input.trialDays ?? null,
      note: input.note?.trim() || null,
    },
  });
}
