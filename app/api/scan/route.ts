import { NextResponse } from "next/server";
import { isLocalDev } from "@/lib/local-dev";
import { ScanError, scanExportFolder } from "@/lib/scan/export-folder";
import { scanSiteUrl } from "@/lib/scan/site-url";
import { getProjectStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isLocalDev()) {
    return NextResponse.json(
      { error: "Scan is only available in local development." },
      { status: 403 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }

  const folderPath = field(body, "folderPath");
  const siteUrl = field(body, "siteUrl");
  if (folderPath && siteUrl) {
    return NextResponse.json(
      { error: "Provide a folder path or a site URL, not both." },
      { status: 400 },
    );
  }
  if (!folderPath && !siteUrl) {
    return NextResponse.json({ error: "folderPath or siteUrl is required." }, { status: 400 });
  }

  try {
    if (siteUrl) {
      const { inventory } = await scanSiteUrl({
        siteUrl,
        siteId: field(body, "siteId"),
        siteName: field(body, "siteName"),
      });
      const saved = await getProjectStore().save({
        source: { type: "url", url: siteUrl },
        inventory,
      });
      return NextResponse.json({
        inventory: saved.inventory,
        visualAssetOverviewId: saved.visualAssetOverviewId,
      });
    }

    if (!folderPath) {
      return NextResponse.json({ error: "folderPath or siteUrl is required." }, { status: 400 });
    }

    const result = await scanExportFolder({
      folderPath,
      siteId: field(body, "siteId"),
      siteName: field(body, "siteName"),
    });
    const saved = await getProjectStore().save({
      source: { type: "folder", path: result.exportRoot },
      inventory: result.inventory,
    });
    return NextResponse.json({
      inventory: saved.inventory,
      visualAssetOverviewId: saved.visualAssetOverviewId,
    });
  } catch (error) {
    if (error instanceof ScanError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    const message = error instanceof Error ? error.message : "Scan failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

function field(body: unknown, key: string): string | undefined {
  if (!body || typeof body !== "object" || !(key in body)) return undefined;
  const value = (body as Record<string, unknown>)[key];
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}
