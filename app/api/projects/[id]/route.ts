import { NextResponse } from "next/server";
import { getProjectStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const project = await getProjectStore().get(id);
  if (!project) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }
  return NextResponse.json({ inventory: project.inventory });
}

const MAX_PROJECT_NAME = 120;

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }

  const visualAssetOverviewName = overviewName(body);
  if (!visualAssetOverviewName) {
    return NextResponse.json({ error: "Enter a project name." }, { status: 400 });
  }
  if (visualAssetOverviewName.length > MAX_PROJECT_NAME) {
    return NextResponse.json(
      { error: `Project name must be ${MAX_PROJECT_NAME} characters or fewer.` },
      { status: 400 },
    );
  }

  const renamed = await getProjectStore().rename(id, visualAssetOverviewName);
  if (!renamed.ok && renamed.reason === "missing") {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }
  if (!renamed.ok && renamed.reason === "conflict") {
    return NextResponse.json(
      { error: "Another project already uses that name." },
      { status: 409 },
    );
  }
  if (!renamed.ok) {
    return NextResponse.json({ error: "That name can't be saved." }, { status: 400 });
  }
  return NextResponse.json({
    visualAssetOverviewId: renamed.visualAssetOverviewId,
    visualAssetOverviewName: renamed.visualAssetOverviewName,
  });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const removed = await getProjectStore().remove(id);
  if (!removed) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }
  return NextResponse.json({ visualAssetOverviewId: id });
}

function overviewName(body: unknown): string | undefined {
  if (!body || typeof body !== "object" || !("visualAssetOverviewName" in body)) return undefined;
  const value = (body as { visualAssetOverviewName?: unknown }).visualAssetOverviewName;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}
