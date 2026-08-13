import { parseRedeemRequest, redeemInvite } from "@/lib/invites";
import { NextResponse } from "next/server";

/**
 * Trace's invite redemption. See `lib/invites.ts` for the rules; this file is
 * transport only.
 *
 * ## Status codes carry the meaning
 *
 * A refusal is an HTTP status the app can act on without parsing prose:
 *
 * * **404** — no such code. A typo, almost always.
 * * **410** — the code existed and is gone for this person: withdrawn, past its
 *   date, or all its seats taken. The body's `reason` says which.
 * * **400** — the request itself is malformed, which means a client bug.
 *
 * The distinction that matters is between *any* of those and no answer at all.
 * A refusal is a decision — the app tells the person their code isn't valid. A
 * timeout, a 500 or a dead network is not, and the app must say it couldn't
 * reach Trace instead of blaming a code that may be perfectly good.
 *
 * ## The token
 *
 * Same rule as the heartbeat: `TELEMETRY_TOKEN` gates this when it is set and
 * is ignored when it is not, so the route can deploy before the client that
 * calls it. It is obfuscation, not security — it ships inside a downloadable
 * app. What actually protects a code is that it is a row here, with a cap and a
 * close button.
 */
export async function POST(request: Request) {
  const expected = process.env.TELEMETRY_TOKEN;
  if (expected && request.headers.get("x-trace-token") !== expected) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = parseRedeemRequest(body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  try {
    const result = await redeemInvite(parsed.value);

    if (!result.ok) {
      return NextResponse.json(
        { ok: false, reason: result.reason },
        { status: result.reason === "unknown" ? 404 : 410 },
      );
    }

    return NextResponse.json({
      ok: true,
      code: result.code,
      label: result.label,
      trial_days: result.trialDays,
      expires_at: result.expiresAt
        ? Math.floor(result.expiresAt.getTime() / 1000)
        : null,
    });
  } catch (error) {
    console.error("[invite] redeem failed", error);
    // Deliberately a 500 and not a refusal. The app retries a 500 and tells the
    // person the server is unreachable; telling them their code is invalid
    // because our database was down is the one outcome worth avoiding here.
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
