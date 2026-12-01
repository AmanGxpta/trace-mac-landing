import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import Reveal from "../components/Reveal";
import AutoDownload from "../components/AutoDownload";
import {
  BETA_DMG_FILENAME,
  BETA_DMG_PATH,
  BETA_DMG_ROUTE,
  site,
} from "@/lib/site";
import { humanBytes, installerBytes } from "@/lib/installer";

/**
 * What a beta tester lands on after clicking the download link.
 *
 * This path used to hand back the disk image and nothing else: the browser
 * showed a download and the page they were on never changed, so the moment
 * someone actually accepted an invite passed with nothing said to them. Now it
 * is a page that says thank you and starts the download itself — the file is
 * one level down at `/download-beta-access/dmg`, and `AutoDownload` fetches it
 * into a hidden iframe so the page stays put while it runs.
 *
 * Deliberately out of `sitemap.ts`, like `/welcome` and `/full-access-request`:
 * nobody searches for it, and the link is handed out rather than found. It is
 * also `noindex` on top of that, which the others don't need — this one names
 * a build we only mean particular people to be running.
 */
export const metadata: Metadata = {
  title: "Thanks — your download is starting",
  description: `Your ${site.name} beta download is on its way, plus what to do with it once it lands.`,
  alternates: { canonical: "/download-beta-access" },
  robots: { index: false, follow: false },
  openGraph: {
    title: `Thanks — your ${site.name} beta download is starting`,
    description: `Your ${site.name} beta download is on its way, plus what to do with it once it lands.`,
    url: "/download-beta-access",
  },
};

/**
 * Statted per request rather than at build. The size is cosmetic, but a page
 * that quietly promises "20.1 MB" from whenever it was last built is worse
 * than one that shows no size at all.
 */
export const dynamic = "force-dynamic";

/** What happens after the file lands, in the order it happens. */
const steps = [
  {
    title: "Open the .dmg and drag Trace to Applications",
    body: "The disk image is signed and notarised, so macOS opens it without an argument. Eject it afterwards — the copy in Applications is the one that updates itself.",
  },
  {
    title: "Enter your invite code on first launch",
    body: "The download is open; the app isn't. Trace asks for the code once, ties it to this Mac, and never asks again. If yours is refused, reply to the mail it came in and we'll issue another.",
  },
  {
    title: "Press ⌘⇧L",
    body: "Trace lives in the menu bar and opens on that shortcut from anywhere. Everything else is a slash command — type / in the bar and it lists them.",
  },
];

export default async function DownloadBetaAccessPage() {
  const bytes = await installerBytes(BETA_DMG_PATH);

  return (
    <>
      <div className="glow" />

      <main className="min-h-dvh max-w-[1140px] mx-auto px-7 pt-[92px] pb-[110px]">
        <Reveal className="max-w-[62ch]">
          <span className="font-mono text-[12.5px] tracking-[.16em] uppercase text-ink-faint inline-flex items-center gap-[9px] whitespace-nowrap before:content-[''] before:w-[6px] before:h-[6px] before:rounded-full before:bg-accent before:shadow-[0_0_10px_var(--accent)]">
            Beta access
          </span>

          <h1 className="font-sans font-bold text-[clamp(34px,5.4vw,56px)] tracking-[-0.025em] leading-[1.05] mt-[18px] [text-wrap:balance]">
            Thank you — you&rsquo;re in.
          </h1>

          <p className="text-ink-dim text-[17px] leading-[1.65] mt-6 [text-wrap:pretty]">
            Your download will begin in a moment. There aren&rsquo;t many people
            on this build, so if something is broken or slow or annoying, we
            will hear about it from you before anyone else — please tell us.
          </p>

          {/* The download's own line: what is coming, how big, and the way to
              ask for it again. Mono and boxed so it reads as machinery rather
              than as more prose. */}
          <div className="mt-8 rounded-[13px] border border-line bg-panel/60 p-[22px] flex flex-col gap-[13px]">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="font-mono text-[13.5px] text-ink">
                {BETA_DMG_FILENAME}
              </span>
              {/* Its own element so the visual baseline can mask the one
                  number on this page that moves with every build. */}
              {bytes ? (
                <span className="font-mono text-[12.5px] text-ink-faint">
                  {humanBytes(bytes)}
                </span>
              ) : null}
              <span className="font-mono text-[12.5px] text-ink-faint">
                macOS 14 Sonoma or later · Apple Silicon &amp; Intel
              </span>
            </div>
            <p className="text-ink-dim text-[14.5px] leading-[1.6] [text-wrap:pretty]">
              Nothing in your downloads after a few seconds? Your browser may
              have held it back.
            </p>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <AutoDownload
                href={BETA_DMG_ROUTE}
                fileName={BETA_DMG_FILENAME}
                className="font-mono text-[13.5px] font-semibold inline-flex items-center gap-[9px] px-4 py-[9px] rounded-[9px] cursor-pointer border border-transparent transition-all duration-200 bg-accent text-[#06140b] shadow-[0_0_0_1px_color-mix(in_oklab,var(--accent)_60%,transparent),0_8px_30px_-10px_color-mix(in_oklab,var(--accent)_60%,transparent)] hover:-translate-y-px whitespace-nowrap"
              />
              <Link
                href="/support"
                className="font-mono text-[13.5px] text-ink-dim hover:text-ink transition-colors"
              >
                Still nothing? Get in touch
              </Link>
            </div>
          </div>
        </Reveal>

        {/* The first-run tour, recorded: what Trace does when it opens for the
            first time and how to start using it. Self-hosted and muted-free —
            it has no audio track, so controls are the whole interface. Not
            autoplaying: unlike the home page's loop, this is something to
            watch through, four minutes of it, at the viewer's own pace. */}
        <Reveal className="mt-[54px]">
          <h2 className="font-sans font-semibold text-[19px] tracking-[-0.015em]">
            Watch this first
          </h2>
          <p className="text-ink-dim text-[15px] leading-[1.65] mt-2 max-w-[62ch] [text-wrap:pretty]">
            Four minutes on getting started: what Trace does the first time it
            opens, and how to make it useful from the first day.
          </p>
          <div className="mt-[18px] max-w-[900px] rounded-[16px] border border-line2 overflow-hidden bg-[#0b0d10] shadow-[0_40px_90px_-30px_rgba(0,0,0,.85)]">
            <video
              className="w-full aspect-[3024/1964] block"
              controls
              playsInline
              preload="metadata"
              poster="/videos/getting-started-poster.jpg"
              aria-label="Getting started with Trace"
            >
              <source src="/videos/getting-started.mp4" type="video/mp4" />
            </video>
          </div>
        </Reveal>

        <Reveal className="mt-[54px]">
          <h2 className="font-sans font-semibold text-[19px] tracking-[-0.015em]">
            While that lands
          </h2>

          <div className="grid gap-4 mt-[18px] md:grid-cols-3">
            {steps.map((step, i) => (
              <div
                key={step.title}
                className="rounded-[13px] border border-line bg-panel/60 p-[22px] flex flex-col gap-[9px]"
              >
                <span className="font-mono text-[12.5px] text-ink-faint tabular-nums">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <h3 className="font-sans font-semibold text-[15.5px] tracking-[-0.01em]">
                  {step.title}
                </h3>
                <p className="text-ink-dim text-[14.5px] leading-[1.62] [text-wrap:pretty]">
                  {step.body}
                </p>
              </div>
            ))}
          </div>
        </Reveal>

        <Reveal className="mt-[54px] max-w-[62ch]">
          <div className="border-t border-line pt-[26px] flex flex-col gap-[13px] text-ink-dim text-[15px] leading-[1.68]">
            <p>
              Beta builds update themselves — once this one is installed you
              won&rsquo;t be sent another link. Nothing you do in Trace leaves
              your Mac: it keeps everything in one local SQLite file, with no
              account to make and nothing to sync.
            </p>
            <p className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1">
              <Link
                href="/changelog"
                className="font-mono text-[13.5px] text-ink underline decoration-line2 underline-offset-[3px] hover:decoration-accent transition-colors"
              >
                What&rsquo;s in this build
              </Link>
              <Link
                href="/support"
                className="font-mono text-[13.5px] text-ink underline decoration-line2 underline-offset-[3px] hover:decoration-accent transition-colors"
              >
                Something not behaving?
              </Link>
              <Link
                href="/"
                className="font-mono text-[13.5px] text-ink-dim hover:text-ink transition-colors inline-flex items-center gap-[9px]"
              >
                <Image
                  src="/trace-icon.png"
                  alt=""
                  width={18}
                  height={18}
                  className="rounded-[5px]"
                />
                trace
              </Link>
            </p>
          </div>
        </Reveal>
      </main>
    </>
  );
}
