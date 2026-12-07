import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ProjectInventory } from "@/lib/inventory";
import { createLocalJsonStore, createVisualAssetOverviewId } from "@/lib/store/local-json";
import type { ProjectSource } from "@/lib/store/types";

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function inventory(overrides: Partial<ProjectInventory> = {}): ProjectInventory {
  return {
    siteId: "northline",
    siteName: "Northline Studio",
    scannedAt: "2026-11-20T12:00:00.000Z",
    assets: [],
    ...overrides,
  };
}

function folder(folderPath: string): ProjectSource {
  return { type: "folder", path: folderPath };
}

const northlineId = createVisualAssetOverviewId("Northline Studio", "2026-11-20T12:00:00.000Z");

describe("createLocalJsonStore", () => {
  it("mints an overview id and names the file from the site name", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "vao-store-"));
    directories.push(directory);
    const store = createLocalJsonStore(directory);

    const saved = await store.save({
      source: folder("/tmp/exports/northline"),
      inventory: inventory({
        assets: [
          {
            id: "a",
            name: "hero.jpg",
            type: "image",
            sizeBytes: 10,
            url: null,
            path: "images/hero.jpg",
            alt: null,
            usage: [],
            status: "red",
          },
        ],
      }),
    });
    await store.save({
      source: folder("/tmp/exports/harbor"),
      inventory: inventory({
        siteId: "harbor",
        siteName: "Harbor CMS",
        scannedAt: "2026-11-19T12:00:00.000Z",
      }),
    });

    expect(saved.visualAssetOverviewId).toBe("northline-studio-20261120120000000");
    expect(northlineId).toBe(saved.visualAssetOverviewId);
    expect(saved.visualAssetOverviewName).toBe("Northline Studio");
    expect(saved.inventory.siteId).toBe("northline");

    const listed = await store.list();
    expect(listed.map((item) => item.visualAssetOverviewName)).toEqual([
      "Northline Studio",
      "Harbor CMS",
    ]);
    expect(listed[0]).toMatchObject({
      visualAssetOverviewId: northlineId,
      assetCount: 1,
      counts: { red: 1, yellow: 0, green: 0 },
    });
    expect(listed[0]).not.toHaveProperty("source");

    const loaded = await store.get(northlineId);
    expect(loaded?.source).toEqual(folder("/tmp/exports/northline"));
    expect(loaded?.inventory.assets).toHaveLength(1);
    await expect(access(path.join(directory, "northline-studio.json"))).resolves.toBeUndefined();
  });

  it("stores the scanned site url as the project source", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "vao-store-"));
    directories.push(directory);
    const store = createLocalJsonStore(directory);

    const saved = await store.save({
      source: { type: "url", url: "https://northline.studio" },
      inventory: inventory(),
    });

    expect(saved.source).toEqual({ type: "url", url: "https://northline.studio" });
    const loaded = await store.get(saved.visualAssetOverviewId);
    expect(loaded?.source).toEqual({ type: "url", url: "https://northline.studio" });
  });

  it("rejects a site id that could escape the data directory", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "vao-store-"));
    directories.push(directory);
    const store = createLocalJsonStore(directory);

    await expect(
      store.save({
        source: folder("/tmp/exports/secret"),
        inventory: inventory({ siteId: "../secret" }),
      }),
    ).rejects.toThrow(/Invalid siteId/);

    expect(await store.get("../secret")).toBeNull();
    expect(await store.get("missing")).toBeNull();
  });

  it("renames the overview and moves the file without changing the scan identity", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "vao-store-"));
    directories.push(directory);
    const store = createLocalJsonStore(directory);
    const northline = await store.save({
      source: folder("/tmp/exports/northline"),
      inventory: inventory(),
    });
    const harbor = await store.save({
      source: { type: "url", url: "https://harbor.example" },
      inventory: inventory({
        siteId: "harbor",
        siteName: "Harbor",
        scannedAt: "2026-11-19T12:00:00.000Z",
      }),
    });

    expect(await store.rename(northline.visualAssetOverviewId, "Northline Revised")).toEqual({
      ok: true,
      visualAssetOverviewId: northline.visualAssetOverviewId,
      visualAssetOverviewName: "Northline Revised",
    });
    expect(await store.rename("missing", "Nowhere")).toEqual({ ok: false, reason: "missing" });
    expect(await store.rename(harbor.visualAssetOverviewId, "Northline Revised")).toEqual({
      ok: false,
      reason: "conflict",
    });

    await expect(access(path.join(directory, "northline-studio.json"))).rejects.toThrow();
    await expect(access(path.join(directory, "northline-revised.json"))).resolves.toBeUndefined();
    const loaded = await store.get(northline.visualAssetOverviewId);
    expect(loaded?.source).toEqual(folder("/tmp/exports/northline"));
    expect(loaded?.inventory.siteId).toBe("northline");
    expect(loaded?.inventory.siteName).toBe("Northline Studio");
    expect(loaded?.visualAssetOverviewName).toBe("Northline Revised");
    expect(await store.get(harbor.visualAssetOverviewId)).not.toBeNull();

    expect(await store.rename(northline.visualAssetOverviewId, "NORTHLINE REVISED")).toEqual({
      ok: true,
      visualAssetOverviewId: northline.visualAssetOverviewId,
      visualAssetOverviewName: "NORTHLINE REVISED",
    });
    await expect(access(path.join(directory, "northline-revised.json"))).resolves.toBeUndefined();
  });

  it("refreshes an existing folder or url without minting a new overview", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "vao-store-"));
    directories.push(directory);
    const store = createLocalJsonStore(directory);
    const folderProject = await store.save({
      source: folder("/tmp/exports/northline"),
      inventory: inventory(),
    });
    const urlProject = await store.save({
      source: { type: "url", url: "https://northline.studio" },
      inventory: inventory({
        siteId: "remote",
        siteName: "Remote",
        scannedAt: "2026-11-18T12:00:00.000Z",
      }),
    });

    const refreshedFolder = await store.save({
      source: folder("/tmp/exports/northline"),
      inventory: inventory({
        siteName: "Northline From Rescan",
        assets: [
          {
            id: "b",
            name: "logo.png",
            type: "image",
            sizeBytes: 4,
            url: null,
            path: "images/logo.png",
            alt: null,
            usage: [],
            status: "green",
          },
        ],
      }),
    });
    const refreshedUrl = await store.save({
      source: { type: "url", url: "https://northline.studio" },
      inventory: inventory({
        siteId: "remote",
        siteName: "Remote Updated",
        scannedAt: "2026-12-01T12:00:00.000Z",
      }),
    });

    expect(refreshedFolder.visualAssetOverviewId).toBe(folderProject.visualAssetOverviewId);
    expect(refreshedFolder.visualAssetOverviewName).toBe("Northline Studio");
    expect(refreshedFolder.inventory.siteName).toBe("Northline From Rescan");
    expect(refreshedFolder.inventory.assets).toHaveLength(1);
    expect(refreshedUrl.visualAssetOverviewId).toBe(urlProject.visualAssetOverviewId);
    expect(refreshedUrl.visualAssetOverviewName).toBe("Remote");
    expect(refreshedUrl.inventory.siteName).toBe("Remote Updated");
    expect(await store.list()).toHaveLength(2);
  });

  it("refreshes one overview in place and leaves its display name and file", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "vao-store-"));
    directories.push(directory);
    const store = createLocalJsonStore(directory);
    const saved = await store.save({
      source: folder("/tmp/exports/northline"),
      inventory: inventory(),
    });
    const urlProject = await store.save({
      source: { type: "url", url: "https://northline.studio" },
      inventory: inventory({
        siteId: "remote",
        siteName: "Remote",
        scannedAt: "2026-11-18T12:00:00.000Z",
      }),
    });
    const renamed = await store.rename(saved.visualAssetOverviewId, "Northline Revised");
    expect(renamed.ok).toBe(true);

    const refreshed = await store.refresh(saved.visualAssetOverviewId, {
      source: folder("/tmp/exports/northline-canonical"),
      inventory: inventory({
        scannedAt: "2026-12-07T12:00:00.000Z",
        assets: [
          {
            id: "b",
            name: "logo.png",
            type: "image",
            sizeBytes: 4,
            url: null,
            path: "images/logo.png",
            alt: null,
            usage: [],
            status: "green",
          },
        ],
      }),
    });

    expect(refreshed?.visualAssetOverviewId).toBe(saved.visualAssetOverviewId);
    expect(refreshed?.visualAssetOverviewName).toBe("Northline Revised");
    expect(refreshed?.source).toEqual(folder("/tmp/exports/northline-canonical"));
    expect(refreshed?.inventory.assets).toHaveLength(1);
    expect(refreshed?.inventory.scannedAt).toBe("2026-12-07T12:00:00.000Z");
    const listed = await store.list();
    expect(listed).toHaveLength(2);
    expect(
      listed.find((item) => item.visualAssetOverviewId === saved.visualAssetOverviewId)?.assetCount,
    ).toBe(1);
    const untouched = await store.get(urlProject.visualAssetOverviewId);
    expect(untouched?.source).toEqual({ type: "url", url: "https://northline.studio" });
    expect(untouched?.inventory.assets).toHaveLength(0);
    expect(untouched?.visualAssetOverviewName).toBe("Remote");
    expect(await store.refresh("missing-project", {
      source: folder("/tmp/exports/northline"),
      inventory: inventory(),
    })).toBeNull();
    await expect(access(path.join(directory, "northline-revised.json"))).resolves.toBeUndefined();
  });

  it("deletes the project json file", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "vao-store-"));
    directories.push(directory);
    const store = createLocalJsonStore(directory);
    const saved = await store.save({
      source: folder("/tmp/exports/northline"),
      inventory: inventory(),
    });
    await store.save({
      source: { type: "url", url: "https://harbor.example" },
      inventory: inventory({
        siteId: "harbor",
        siteName: "Harbor",
        scannedAt: "2026-11-19T12:00:00.000Z",
      }),
    });

    expect(await store.remove(saved.visualAssetOverviewId)).toBe(true);
    expect(await store.get(saved.visualAssetOverviewId)).toBeNull();
    expect(await store.remove(saved.visualAssetOverviewId)).toBe(false);
    await expect(access(path.join(directory, "northline-studio.json"))).rejects.toThrow();
    expect(await store.list()).toHaveLength(1);
  });

  it("migrates a legacy export root into an overview id and a folder source", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "vao-store-"));
    directories.push(directory);
    await writeFile(
      path.join(directory, "legacy.json"),
      `${JSON.stringify({
        exportRoot: "/tmp/exports/legacy",
        inventory: inventory({
          siteId: "legacy",
          siteName: "Legacy Site",
          scannedAt: "2026-11-01T00:00:00.000Z",
        }),
      })}\n`,
      "utf8",
    );
    const store = createLocalJsonStore(directory);

    const listed = await store.list();
    expect(listed).toHaveLength(1);
    expect(listed[0]?.visualAssetOverviewName).toBe("Legacy Site");
    expect(listed[0]?.visualAssetOverviewId).toBe(
      createVisualAssetOverviewId("Legacy Site", "2026-11-01T00:00:00.000Z"),
    );

    const loaded = await store.get(listed[0]!.visualAssetOverviewId);
    expect(loaded?.source).toEqual(folder("/tmp/exports/legacy"));
    expect(loaded?.inventory.siteId).toBe("legacy");
    await expect(access(path.join(directory, "legacy.json"))).rejects.toThrow();
    await expect(access(path.join(directory, "legacy-site.json"))).resolves.toBeUndefined();
  });
});
