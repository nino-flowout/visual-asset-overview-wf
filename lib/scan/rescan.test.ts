import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ScanError } from "@/lib/scan/error";
import { rescanProject } from "@/lib/scan/rescan";
import type { StoredProject } from "@/lib/store/types";

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function project(overrides: Partial<StoredProject> = {}): StoredProject {
  return {
    source: null,
    visualAssetOverviewId: "northline-studio-20261120120000000",
    visualAssetOverviewName: "Renamed Overview",
    inventory: {
      siteId: "northline",
      siteName: "Northline Studio",
      scannedAt: "2026-11-20T12:00:00.000Z",
      assets: [],
    },
    ...overrides,
  };
}

describe("rescanProject", () => {
  it("rescans the stored folder and keeps the project name", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "vao-rescan-"));
    directories.push(root);
    await writeFile(path.join(root, "mark.png"), Buffer.from("png"));

    const scan = await rescanProject(
      project({ source: { type: "folder", path: root } }),
    );

    expect(scan.source).toEqual({ type: "folder", path: await realpath(root) });
    expect(scan.inventory.siteId).toBe("northline");
    expect(scan.inventory.siteName).toBe("Northline Studio");
    expect(scan.inventory.assets.map((asset) => asset.name)).toEqual(["mark.png"]);
    expect(scan.inventory.scannedAt).not.toBe("2026-11-20T12:00:00.000Z");
  });

  it("follows a stored site url instead of a folder", async () => {
    await expect(
      rescanProject(project({ source: { type: "url", url: "http://127.0.0.1/studio" } })),
    ).rejects.toThrow(ScanError);
    await expect(
      rescanProject(project({ source: { type: "url", url: "http://127.0.0.1/studio" } })),
    ).rejects.toThrow("Only public http and https sites can be scanned.");
  });

  it("refuses a project with no stored source", async () => {
    await expect(rescanProject(project())).rejects.toThrow(
      "This project has no folder or site URL to scan.",
    );
  });
});
