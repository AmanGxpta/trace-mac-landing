import { stat } from "fs/promises";
import path from "path";

/**
 * Where the installers live on disk, and how big they are.
 *
 * Split out of the two download routes when `/download-beta-access` stopped
 * being a file handler and became a page: the page wants the size so it can
 * say "20 MB" instead of asking people to trust a progress bar, and the route
 * wants the bytes. One resolver for both means the page can never advertise a
 * file the route wouldn't serve.
 */
export function installerFilePath(publicPath: string) {
  return path.join(process.cwd(), "public", publicPath.replace(/^\//, ""));
}

/**
 * The installer's size in bytes, or null if it isn't there.
 *
 * Callers are expected to carry on without it. A missing file here is not
 * proof the download will fail — the file could be served from somewhere this
 * process can't stat — so this only ever decides whether a size is *shown*,
 * never whether the download is offered.
 */
export async function installerBytes(publicPath: string): Promise<number | null> {
  try {
    return (await stat(installerFilePath(publicPath))).size;
  } catch {
    return null;
  }
}

/** "20.1 MB" — one decimal, which is all anyone reads off a download size. */
export function humanBytes(bytes: number) {
  const mb = bytes / 1_000_000;
  return mb >= 1000
    ? `${(mb / 1000).toFixed(1)} GB`
    : `${mb.toFixed(1)} MB`;
}
