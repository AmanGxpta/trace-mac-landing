"use client";

import { sendGAEvent } from "@next/third-parties/google";

export default function DownloadLink({
  href,
  location,
  className,
  /**
   * Whether the href is the file itself. False for a link to a page that
   * starts the download — `download` on one of those saves the HTML instead of
   * opening it, which is silent and looks exactly like a broken build.
   */
  download = true,
  children,
}: {
  href: string;
  /** Where on the page this button lives — shows up in GA as the `location` param. */
  location: string;
  className?: string;
  download?: boolean;
  children: React.ReactNode;
}) {
  const fileName = href.split("/").pop() ?? "Trace-Installer.dmg";

  return (
    <a
      href={href}
      download={download || undefined}
      className={className}
      onClick={() =>
        sendGAEvent("event", "download_click", {
          location,
          file_name: fileName,
          file_extension: "dmg",
          link_url: href,
        })
      }
    >
      {children}
    </a>
  );
}
