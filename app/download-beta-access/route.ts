import { BETA_DMG_FILENAME, BETA_DMG_PATH } from "@/lib/site";
import { readFile } from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";

export async function GET() {
  const filePath = path.join(
    process.cwd(),
    "public",
    BETA_DMG_PATH.replace(/^\//, ""),
  );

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
