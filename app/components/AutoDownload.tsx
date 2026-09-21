"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { sendGAEvent } from "@next/third-parties/google";

/**
 * Starts the download from the thank-you page, and gives it a button in case
 * it doesn't.
 *
 * The iframe is rendered with its `src` already set rather than being pointed
 * at the file from an effect. That is the whole trick: the download is started
 * by the markup, so it needs no JavaScript to have run — no hydration, no
 * `useEffect`, nothing for a slow bundle or a blocked script to swallow. React
 * reuses the same element when it hydrates, so the file is fetched once. The GA
 * event is the part that needs JS, which is the right way round: losing an
 * analytics event is cheaper than losing the download.
 *
 * An iframe rather than assigning `window.location`. Both work while the file
 * is there, and they differ only when it isn't: the route answers a missing
 * installer with JSON, and a location assignment would replace the thank-you
 * page with `{"error":…}`. In the iframe that answer lands out of sight and the
 * page — including the button and the support link — is still on screen to read.
 *
 * The manual button is always visible rather than appearing after a timeout.
 * An automatic download is the one thing on this page that can fail silently:
 * an extension blocks it, the tab was restored in the background, Safari asks
 * a question nobody answered. A permanent "start it again" costs one line and
 * means none of those end in an email.
 */
export default function AutoDownload({
  href,
  fileName,
  className,
}: {
  href: string;
  fileName: string;
  className?: string;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [restarted, setRestarted] = useState(false);
  const restartLabel = useRef<ReturnType<typeof setTimeout> | null>(null);

  const report = useCallback(
    (trigger: "auto" | "manual") => {
      sendGAEvent("event", "beta_download_start", {
        trigger,
        file_name: fileName,
        file_extension: "dmg",
        link_url: href,
      });
    },
    [href, fileName],
  );

  // Records the download the markup already started. Deliberately not guarded
  // against React's development double-invoke: this sends an event, it does not
  // fetch the file, and a duplicated dev-only event costs nothing.
  useEffect(() => report("auto"), [report]);

  useEffect(
    () => () => {
      if (restartLabel.current) clearTimeout(restartLabel.current);
    },
    [],
  );

  return (
    <>
      <button
        type="button"
        onClick={() => {
          report("manual");
          // A fresh query each time, so a second press isn't answered from
          // cache with nothing visible happening.
          if (frame.current) frame.current.src = `${href}?t=${Date.now()}`;
          setRestarted(true);
          // Back to the plain label shortly after, because the button has to
          // stay pressable: the press that says "starting" is also the press
          // that may have been swallowed.
          if (restartLabel.current) clearTimeout(restartLabel.current);
          restartLabel.current = setTimeout(() => setRestarted(false), 2500);
        }}
        className={className}
      >
        {restarted ? "Starting it again…" : "Start the download again"}
      </button>
      {/* Sized to nothing rather than `display: none`, so there is no doubt
          the browser fetches it. */}
      <iframe
        ref={frame}
        src={href}
        title=""
        aria-hidden="true"
        tabIndex={-1}
        style={{
          position: "absolute",
          width: 0,
          height: 0,
          border: 0,
          opacity: 0,
          pointerEvents: "none",
        }}
      />
    </>
  );
}
