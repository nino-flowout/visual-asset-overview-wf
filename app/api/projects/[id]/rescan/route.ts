import { NextResponse } from "next/server";
import { isLocalDev } from "@/lib/local-dev";
import { ScanError } from "@/lib/scan/error";
import { rescanProject } from "@/lib/scan/rescan";
import { getProjectStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!isLocalDev()) {
    return NextResponse.json(
      { error: "Scan is only available in local development." },
      { status: 403 },
    );
  }

  const { id } = await context.params;
  const store = getProjectStore();
  const project = await store.get(id);
  if (!project) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  try {
    const scan = await rescanProject(project);
    const saved = await store.refresh(id, scan);
    if (!saved) {
      return NextResponse.json({ error: "Project not found." }, { status: 404 });
    }
    return NextResponse.json({
      visualAssetOverviewId: saved.visualAssetOverviewId,
      source: saved.source,
    });
  } catch (error) {
    if (error instanceof ScanError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    const message = error instanceof Error ? error.message : "Re-scan failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
