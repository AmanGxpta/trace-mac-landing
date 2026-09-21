import { BETA_DMG_FILENAME, BETA_DMG_PATH } from "@/lib/site";
import { installerFilePath } from "@/lib/installer";
import { readFile } from "fs/promises";
import { NextResponse } from "next/server";

/**
 * The bytes behind `/download-beta-access`.
 *
 * This used to *be* `/download-beta-access`. It moved down a level when that
 * path became the thank-you page, because the page has to start the download
 * without navigating away from itself — which needs a URL of its own that
 * answers with `Content-Disposition: attachment`. The dynamic handler was kept
 * rather than pointing people at the static `/downloads/*.dmg` file, the same
 * call made when the DMG was signed: one route is where anything about handing
 * out a build gets to live.
 */
export async function GET() {
  const filePath = installerFilePath(BETA_DMG_PATH);

  try {
    const file = await readFile(filePath);

    return new NextResponse(file, {
      headers: {
        "Content-Type": "application/x-apple-diskimage",
        "Content-Disposition": `attachment; filename="${BETA_DMG_FILENAME}"`,
        // Without this the response goes out chunked and the browser downloads
        // 17 MB against an unknown total: no percentage, no time remaining, and
        // no way to resume a drop halfway through.
        "Content-Length": String(file.byteLength),
        "Cache-Control": "private, no-cache",
      },
    });
  } catch {
    return NextResponse.json({ error: "Installer not found" }, { status: 404 });
  }
}
