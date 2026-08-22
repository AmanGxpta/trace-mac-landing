/**
 * Shared readings for feedback, so the fleet page and the machine page label
 * the same message the same way.
 *
 * A module rather than a component because the two pages want different
 * chrome around it — the fleet list has to say which machine, the machine page
 * obviously doesn't — and the part actually worth sharing is the wording.
 */

/**
 * The kinds the app sends, in words.
 *
 * A lookup with a fallback rather than a union type: the app can ship a new
 * kind before this deploy knows about it (see `lib/feedback.ts`), and the
 * console showing the raw slug for a week is the correct failure — it is
 * readable, and it says plainly that something new arrived.
 */
export const KIND_LABELS: Record<string, string> = {
  broken: "broken",
  missing: "missing",
  friction: "friction",
  praise: "praise",
  other: "other",
};

const DAY_MS = 86_400_000;

function day(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * When it was written, and how long it took to arrive if that wasn't the same
 * day.
 *
 * The gap is not trivia. The app keeps feedback on disk until the server takes
 * it, so a message can be written on a train and land three days later — and
 * reading "3 days ago" off `createdAt` while replying to something that says
 * "this just happened" is how you answer the wrong question.
 */
export function when(writtenAt: Date, createdAt: Date): string {
  const lag = Math.floor((createdAt.getTime() - writtenAt.getTime()) / DAY_MS);
  if (lag < 1) return day(writtenAt);
  return `${day(writtenAt)} · arrived ${lag}d later`;
}
