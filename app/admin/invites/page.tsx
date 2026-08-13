import type { Metadata } from "next";
import Link from "next/link";
import { revalidatePath } from "next/cache";
import { isAdmin, signOut } from "@/lib/admin";
import {
  InviteCodeError,
  closeInviteCode,
  createInviteCode,
  installsForCode,
  listInviteCodes,
  reopenInviteCode,
  updateInviteCode,
} from "@/lib/invites";

export const metadata: Metadata = {
  title: "Invite codes",
  robots: { index: false, follow: false },
};

/** Same reasoning as /admin/installs: the auth check can short-circuit before
 *  it touches cookies(), and a prerendered signed-out page would never update. */
export const dynamic = "force-dynamic";

const PATH = "/admin/invites";

function day(date: Date | null): string {
  return date ? date.toISOString().slice(0, 10) : "—";
}

/** An empty form field means "no limit", not zero. */
function optionalInt(value: FormDataEntryValue | null): number | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function optionalDate(value: FormDataEntryValue | null): Date | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  // A date input gives a bare day. Taken as end-of-day UTC so a code dated
  // today is still good today — the other reading silently expires it at
  // midnight this morning, which looks exactly like a broken code.
  const parsed = new Date(`${raw}T23:59:59Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export default async function InvitesPage({
  searchParams,
}: {
  searchParams: Promise<{ open?: string; error?: string }>;
}) {
  if (!(await isAdmin())) {
    return (
      <main className="flex min-h-screen items-center justify-center px-6">
        <Link href="/admin/installs" className="btn">
          Sign in
        </Link>
      </main>
    );
  }

  const { open, error } = await searchParams;
  const codes = await listInviteCodes();
  const expanded = open ? codes.find((c) => c.id === open) : undefined;
  const members = expanded ? await installsForCode(expanded.id) : [];

  const accepting = codes.filter((c) => c.accepting).length;
  const redeemed = codes.reduce((sum, c) => sum + c.redeemed, 0);
  const live = codes.reduce((sum, c) => sum + c.live, 0);

  async function guard() {
    "use server";
    if (!(await isAdmin())) throw new Error("Unauthorized");
  }

  async function create(formData: FormData) {
    "use server";
    await guard();
    try {
      await createInviteCode({
        code: String(formData.get("code") ?? ""),
        label: String(formData.get("label") ?? ""),
        maxRedemptions: optionalInt(formData.get("maxRedemptions")),
        expiresAt: optionalDate(formData.get("expiresAt")),
        trialDays: optionalInt(formData.get("trialDays")),
      });
    } catch (err) {
      // Surfaced through the URL rather than thrown: a rejected code is an
      // ordinary thing to type, and an error page would lose the rest of the
      // form along with it.
      if (err instanceof InviteCodeError) {
        const { redirect } = await import("next/navigation");
        redirect(`${PATH}?error=${encodeURIComponent(err.message)}`);
      }
      throw err;
    }
    revalidatePath(PATH);
  }

  async function edit(formData: FormData) {
    "use server";
    await guard();
    await updateInviteCode(String(formData.get("id")), {
      label: String(formData.get("label") ?? ""),
      maxRedemptions: optionalInt(formData.get("maxRedemptions")),
      expiresAt: optionalDate(formData.get("expiresAt")),
      trialDays: optionalInt(formData.get("trialDays")),
    });
    revalidatePath(PATH);
  }

  async function close(formData: FormData) {
    "use server";
    await guard();
    await closeInviteCode(String(formData.get("id")));
    revalidatePath(PATH);
  }

  async function reopen(formData: FormData) {
    "use server";
    await guard();
    await reopenInviteCode(String(formData.get("id")));
    revalidatePath(PATH);
  }

  async function logout() {
    "use server";
    await signOut();
    revalidatePath(PATH);
  }

  return (
    <main className="mx-auto max-w-[1180px] px-7 py-10">
      {/* ── Masthead ─────────────────────────────────────────────── */}
      <header className="rise mb-9 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="eyebrow mb-1.5">Trace · operations</div>
          <h1 className="mono text-[26px] font-semibold leading-none tracking-tight">
            Invite codes
          </h1>
        </div>
        <div className="flex items-center gap-1">
          <Link href="/admin/installs" className="btn-quiet rounded-md text-[12.5px]">
            Installs
          </Link>
          <form action={logout}>
            <button className="btn-quiet rounded-md text-[12.5px]">Sign out</button>
          </form>
        </div>
      </header>

      {/* ── The three numbers ────────────────────────────────────── */}
      <section
        className="rise mb-8 grid gap-3 sm:grid-cols-3"
        style={{ animationDelay: "40ms" }}
      >
        <Stat label="Codes accepting" value={accepting} />
        <Stat label="Installs attributed" value={redeemed} />
        <Stat label="Still live" value={live} tone={live > 0 ? "live" : undefined} />
      </section>

      {/* ── New code ─────────────────────────────────────────────── */}
      <section className="rise mb-9" style={{ animationDelay: "80ms" }}>
        <div className="eyebrow mb-3 flex items-center gap-2">
          <span>New code</span>
          <span className="rule flex-1" />
        </div>

        <form action={create} className="tile flex flex-wrap items-end gap-3">
          <Labelled label="Code" hint="what they type">
            <input
              name="code"
              required
              placeholder="HNLAUNCH"
              className="field mono w-[180px] uppercase"
              autoComplete="off"
            />
          </Labelled>
          <Labelled label="Channel" hint="what it means to you">
            <input
              name="label"
              placeholder="HN launch"
              className="field w-[190px]"
              autoComplete="off"
            />
          </Labelled>
          <Labelled label="Max uses" hint="blank = unlimited">
            <input
              name="maxRedemptions"
              type="number"
              min={1}
              placeholder="∞"
              className="field mono w-[110px]"
            />
          </Labelled>
          <Labelled label="Stops" hint="blank = never">
            <input name="expiresAt" type="date" className="field mono w-[165px]" />
          </Labelled>
          <Labelled label="Trial days" hint="blank = the build's own">
            <input
              name="trialDays"
              type="number"
              min={1}
              placeholder="30"
              className="field mono w-[110px]"
            />
          </Labelled>
          <button className="btn">Create</button>
        </form>

        {error && (
          <p className="mt-2.5 text-[12.5px]" style={{ color: "var(--sig-off)" }}>
            {error}
          </p>
        )}
      </section>

      {/* ── The codes ────────────────────────────────────────────── */}
      <section className="rise" style={{ animationDelay: "120ms" }}>
        <div className="eyebrow mb-3 flex items-center gap-2">
          <span>Channels</span>
          <span className="rule flex-1" />
        </div>

        {codes.length === 0 ? (
          <p className="py-8 text-[13px] text-ink-faint">
            No codes yet. Until one exists, no beta build can be unlocked at all
            — the app has nothing to check against.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] border-collapse">
              <thead>
                <tr className="text-left">
                  {["Code", "Used", "Terms", "Created", ""].map((h) => (
                    <th key={h} className="eyebrow pb-2.5 font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {codes.map((code) => {
                  const isOpen = expanded?.id === code.id;
                  const reason = code.closedAt
                    ? "closed"
                    : code.lapsed
                      ? "lapsed"
                      : code.full
                        ? "full"
                        : null;

                  return (
                    <tr key={code.id} id={code.code} className="row align-top">
                      {/* Code */}
                      <td className="py-4 pr-5">
                        <div className="flex items-center gap-2">
                          <span
                            className={`dot ${
                              code.accepting
                                ? code.live > 0
                                  ? "live pulse"
                                  : "live"
                                : "off"
                            }`}
                          />
                          <span className="mono text-[14px]">{code.code}</span>
                          {reason && (
                            <span className="pill off">{reason}</span>
                          )}
                        </div>
                        <div className="mt-1 pl-4 text-[12px] text-ink-faint">
                          {code.label ?? "no channel label"}
                        </div>
                      </td>

                      {/* Used — the pair of numbers that says whether a channel
                          actually landed, rather than merely got clicked. */}
                      <td className="py-4 pr-5">
                        <Link
                          href={`/admin/installs?code=${code.code}`}
                          className="mono text-[14px] hover:underline underline-offset-4"
                        >
                          {code.redeemed}
                          <span className="text-ink-faint">
                            {code.maxRedemptions ? ` / ${code.maxRedemptions}` : ""}
                          </span>
                        </Link>
                        <div className="mt-1 text-[11.5px] text-ink-faint">
                          {code.live} live in 48h
                        </div>
                        {code.redeemed > 0 && (
                          <Link
                            href={isOpen ? PATH : `${PATH}?open=${code.id}`}
                            className="mt-1 inline-block text-[11.5px] text-ink-faint hover:text-ink"
                          >
                            {isOpen ? "hide" : "who?"}
                          </Link>
                        )}
                      </td>

                      {/* Terms — editable in place, because a launch code's cap
                          is the thing you change at 1am, not the thing you
                          re-create the code for. */}
                      <td className="py-4 pr-5">
                        <form action={edit} className="flex flex-wrap items-center gap-1.5">
                          <input type="hidden" name="id" value={code.id} />
                          <input
                            name="label"
                            defaultValue={code.label ?? ""}
                            placeholder="channel"
                            className="field w-[130px] !py-1 !text-[12px]"
                            autoComplete="off"
                          />
                          <input
                            name="maxRedemptions"
                            type="number"
                            min={1}
                            defaultValue={code.maxRedemptions ?? ""}
                            placeholder="∞"
                            className="field mono w-[64px] !py-1 !text-[12px]"
                          />
                          <input
                            name="expiresAt"
                            type="date"
                            defaultValue={
                              code.expiresAt
                                ? code.expiresAt.toISOString().slice(0, 10)
                                : ""
                            }
                            className="field mono w-[132px] !py-1 !text-[12px]"
                          />
                          <input
                            name="trialDays"
                            type="number"
                            min={1}
                            defaultValue={code.trialDays ?? ""}
                            placeholder="30d"
                            className="field mono w-[64px] !py-1 !text-[12px]"
                          />
                          <button className="btn !px-2.5 !py-1 !text-[11.5px]">
                            Save
                          </button>
                        </form>
                        <div className="mt-1.5 text-[11px] text-ink-faint">
                          {code.trialDays
                            ? `${code.trialDays}-day window`
                            : "window from the build"}
                          {code.expiresAt ? ` · stops ${day(code.expiresAt)}` : ""}
                        </div>
                      </td>

                      <td className="py-4 pr-5">
                        <div className="mono text-[12.5px]">
                          {day(code.createdAt)}
                        </div>
                        {code.closedAt && (
                          <div className="mono mt-1 text-[11px] text-ink-faint">
                            closed {day(code.closedAt)}
                          </div>
                        )}
                      </td>

                      <td className="py-4">
                        {code.closedAt ? (
                          <form action={reopen}>
                            <input type="hidden" name="id" value={code.id} />
                            <button className="btn !py-1.5 !text-[12px]">
                              Reopen
                            </button>
                          </form>
                        ) : (
                          <form action={close}>
                            <input type="hidden" name="id" value={code.id} />
                            <button className="btn btn-danger !py-1.5 !text-[12px]">
                              Close
                            </button>
                          </form>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* ── Who is on the expanded code ──────────────────────────── */}
        {expanded && (
          <div className="tile mt-5">
            <div className="eyebrow mb-3">
              {expanded.code} · {members.length} install
              {members.length === 1 ? "" : "s"}
            </div>
            <div className="grid gap-x-8 gap-y-2 sm:grid-cols-2">
              {members.map((m) => (
                <Link
                  key={m.install.id}
                  href={`/admin/installs/${m.install.id}`}
                  className="flex items-center gap-2 text-[12.5px] hover:underline underline-offset-4"
                >
                  <span
                    className={`dot ${m.install.status === "disabled" ? "off" : "live"}`}
                  />
                  <span className="mono">{m.install.id.slice(0, 8)}</span>
                  <span className="text-ink-faint">
                    {m.install.note ?? m.install.version}
                  </span>
                  <span className="mono ml-auto text-[11px] text-ink-faint">
                    {day(m.redeemedAt)}
                  </span>
                </Link>
              ))}
            </div>
          </div>
        )}
      </section>

      <p className="mt-10 max-w-[70ch] text-[12px] leading-relaxed text-ink-faint">
        Closing a code stops new redemptions and leaves everyone already on it
        working — to cut a specific Mac off, disable it on Installs. Codes are
        checked by the server at redemption, so a build with no network cannot
        unlock, and a code changed here takes effect on the next person who types
        it.
      </p>
    </main>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone?: "live" | "off";
}) {
  return (
    <div className="tile">
      <div className="eyebrow mb-2 flex items-center gap-1.5">
        {tone && <span className={`dot ${tone}`} />}
        {label}
      </div>
      <div className="mono text-[28px] leading-none">{value}</div>
    </div>
  );
}

function Labelled({
  label,
  hint,
  children,
}: {
  label: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="eyebrow mb-1.5">{label}</div>
      {children}
      <div className="mt-1 text-[10.5px] text-ink-faint">{hint}</div>
    </div>
  );
}
