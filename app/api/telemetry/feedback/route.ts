import { parseFeedback, recordFeedback } from "@/lib/feedback";
import { NextResponse } from "next/server";

/**
 * Where `/feedback` in the Mac app posts. See `lib/feedback.ts` for the shape
 * and the storage rules; this file is transport only.
 *
 * ## Why it isn't part of the heartbeat
 *
 * The heartbeat's reply is the licence, and a combined payload fails as a unit.
 * A message this route refused — too long, malformed, whatever we get wrong
 * later — would take that install's licence answer down with it. Its own route,
 * sharing only the host and the token.
 *
 * ## What "no" means to the client
 *
 * The app keeps every message on disk until this endpoint takes it, and it
 * treats 4xx and 5xx differently: a 4xx is us being wrong in a way retrying
 * cannot fix, so it drops the row, and a 5xx is kept and resent. That makes the
 * status code load-bearing in an unusual way — answering 400 to something we
 * could have stored destroys someone's message, and answering 500 to something
 * we will never accept blocks the queue behind it. When in doubt, 500.
 *
 * A repeat of a `client_id` we already hold answers 200. The delivery landed
 * and only the response was lost; telling the app "no" would leave it retrying
 * a message we already have forever.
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

  const parsed = parseFeedback(body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  try {
    const { duplicate } = await recordFeedback(parsed.value);
    return NextResponse.json({ ok: true, duplicate });
  } catch (error) {
    console.error("[feedback] store failed", error);
    // 500, so the app keeps the message and sends it again. This is the branch
    // where a wrong status code loses something that cannot be recovered.
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
