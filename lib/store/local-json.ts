import { mkdir, readdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { countByStatus, toSiteId, type ProjectInventory } from "@/lib/inventory";
import type {
  ProjectScan,
  ProjectSource,
  ProjectStore,
  ProjectSummary,
  StoredProject,
} from "@/lib/store/types";

const SITE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isSafeSiteId(siteId: string): boolean {
  return siteId.length > 0 && siteId.length <= 80 && SITE_ID.test(siteId);
}

/** Stable overview id from the scan's site name and timestamp. Minted once, then left alone. */
export function createVisualAssetOverviewId(siteName: string, scannedAt: string): string {
  const stamp = scannedAt.replace(/\D/g, "").slice(0, 17) || "scan";
  const room = 80 - stamp.length - 1;
  const name = toSiteId(siteName).slice(0, Math.max(room, 1)).replace(/-+$/g, "") || "project";
  const id = `${name}-${stamp}`.replace(/-+$/g, "");
  if (isSafeSiteId(id)) return id;
  const fallback = `project-${stamp}`.slice(0, 80).replace(/-+$/g, "");
  return isSafeSiteId(fallback) ? fallback : "project";
}

interface LoadedProject {
  fileName: string;
  project: StoredProject;
}

export function createLocalJsonStore(directory: string): ProjectStore {
  function fileFor(slug: string): string {
    if (!isSafeSiteId(slug)) {
      throw new Error(`Invalid siteId: ${slug}`);
    }
    return path.join(directory, `${slug}.json`);
  }

  async function writeNamed(slug: string, project: StoredProject): Promise<void> {
    await mkdir(directory, { recursive: true });
    await writeFile(fileFor(slug), `${JSON.stringify(project, null, 2)}\n`, "utf8");
  }

  async function readAll(): Promise<LoadedProject[]> {
    let names: string[];
    try {
      names = await readdir(directory);
    } catch (error) {
      if (isMissing(error)) return [];
      throw error;
    }

    const parsed: { fileName: string; project: StoredProject; migrated: boolean }[] = [];
    const taken = new Set<string>();
    for (const fileName of names) {
      if (!fileName.endsWith(".json")) continue;
      try {
        const raw = await readFile(path.join(directory, fileName), "utf8");
        const value: unknown = JSON.parse(raw);
        const migrated = migrateProject(value, taken);
        if (!migrated) continue;
        taken.add(migrated.project.visualAssetOverviewId);
        parsed.push({ fileName, ...migrated });
      } catch {
        continue;
      }
    }

    const current = parsed.filter((item) => !item.migrated);
    const legacy = parsed.filter((item) => item.migrated);
    const usedSlugs = new Set(current.map((item) => item.fileName.slice(0, -".json".length)));
    const loaded: LoadedProject[] = current.map((item) => ({
      fileName: item.fileName,
      project: item.project,
    }));
    for (const item of legacy) {
      const slug = uniqueSlug(item.project.visualAssetOverviewName, usedSlugs);
      usedSlugs.add(slug);
      const nextName = `${slug}.json`;
      await writeNamed(slug, item.project);
      if (item.fileName !== nextName) {
        await unlink(path.join(directory, item.fileName)).catch((error: unknown) => {
          if (!isMissing(error)) throw error;
        });
      }
      loaded.push({ fileName: nextName, project: item.project });
    }
    return loaded;
  }

  const store: ProjectStore = {
    async list() {
      const projects = await readAll();
      const summaries = projects.map((item) => toSummary(item.project));
      summaries.sort((a, b) => b.scannedAt.localeCompare(a.scannedAt));
      return summaries;
    },

    async get(visualAssetOverviewId) {
      if (!isSafeSiteId(visualAssetOverviewId)) return null;
      const projects = await readAll();
      return (
        projects.find((item) => item.project.visualAssetOverviewId === visualAssetOverviewId)
          ?.project ?? null
      );
    },

    async save(scan) {
      if (!isSafeSiteId(scan.inventory.siteId)) {
        throw new Error(`Invalid siteId: ${scan.inventory.siteId}`);
      }
      const projects = await readAll();
      const existing = projects.find((item) => sameSource(item.project.source, scan.source));
      if (existing) {
        const next: StoredProject = {
          ...existing.project,
          source: scan.source,
          inventory: scan.inventory,
        };
        await writeNamed(existing.fileName.slice(0, -".json".length), next);
        return next;
      }

      const taken = new Set(projects.map((item) => item.project.visualAssetOverviewId));
      const usedSlugs = new Set(projects.map((item) => item.fileName.slice(0, -".json".length)));
      const project: StoredProject = {
        source: scan.source,
        visualAssetOverviewId: uniqueOverviewId(
          scan.inventory.siteName,
          scan.inventory.scannedAt,
          taken,
        ),
        visualAssetOverviewName: scan.inventory.siteName,
        inventory: scan.inventory,
      };
      await writeNamed(uniqueSlug(project.visualAssetOverviewName, usedSlugs), project);
      return project;
    },

    async refresh(visualAssetOverviewId, scan) {
      if (!isSafeSiteId(visualAssetOverviewId)) return null;
      if (!isSafeSiteId(scan.inventory.siteId)) {
        throw new Error(`Invalid siteId: ${scan.inventory.siteId}`);
      }
      const projects = await readAll();
      const existing = projects.find(
        (item) => item.project.visualAssetOverviewId === visualAssetOverviewId,
      );
      if (!existing) return null;
      const next: StoredProject = {
        ...existing.project,
        source: scan.source,
        inventory: scan.inventory,
      };
      await writeNamed(existing.fileName.slice(0, -".json".length), next);
      return next;
    },

    async rename(visualAssetOverviewId, visualAssetOverviewName) {
      const projects = await readAll();
      const existing = projects.find(
        (item) => item.project.visualAssetOverviewId === visualAssetOverviewId,
      );
      if (!existing) return { ok: false, reason: "missing" };

      const slug = fileSlug(visualAssetOverviewName);
      if (!isSafeSiteId(slug)) return { ok: false, reason: "invalid" };
      const currentSlug = existing.fileName.slice(0, -".json".length);
      if (slug !== currentSlug) {
        const occupant = projects.find((item) => item.fileName === `${slug}.json`);
        if (occupant && occupant.project.visualAssetOverviewId !== visualAssetOverviewId) {
          return { ok: false, reason: "conflict" };
        }
      }

      const next: StoredProject = {
        ...existing.project,
        visualAssetOverviewName,
      };
      await writeNamed(slug, next);
      if (slug !== currentSlug) {
        try {
          await unlink(fileFor(currentSlug));
        } catch (error) {
          if (!isMissing(error)) {
            await unlink(fileFor(slug)).catch(() => undefined);
            throw error;
          }
        }
      }
      return { ok: true, visualAssetOverviewId, visualAssetOverviewName };
    },

    async remove(visualAssetOverviewId) {
      if (!isSafeSiteId(visualAssetOverviewId)) return false;
      const projects = await readAll();
      const existing = projects.find(
        (item) => item.project.visualAssetOverviewId === visualAssetOverviewId,
      );
      if (!existing) return false;
      try {
        await unlink(path.join(directory, existing.fileName));
      } catch (error) {
        if (isMissing(error)) return false;
        throw error;
      }
      return true;
    },
  };

  return store;
}

function toSummary(project: StoredProject): ProjectSummary {
  return {
    visualAssetOverviewId: project.visualAssetOverviewId,
    visualAssetOverviewName: project.visualAssetOverviewName,
    scannedAt: project.inventory.scannedAt,
    assetCount: project.inventory.assets.length,
    counts: countByStatus(project.inventory.assets),
  };
}

function fileSlug(name: string): string {
  return toSiteId(name).replace(/-+$/g, "");
}

function uniqueSlug(name: string, used: Set<string>): string {
  const base = fileSlug(name);
  if (isSafeSiteId(base) && !used.has(base)) return base;
  for (let n = 2; n < 1000; n += 1) {
    const suffix = `-${n}`;
    const stem = (isSafeSiteId(base) ? base : "project").slice(0, 80 - suffix.length).replace(/-+$/g, "");
    const candidate = `${stem}${suffix}`;
    if (isSafeSiteId(candidate) && !used.has(candidate)) return candidate;
  }
  throw new Error("Could not name the project file.");
}

function uniqueOverviewId(siteName: string, scannedAt: string, taken: Set<string>): string {
  const base = createVisualAssetOverviewId(siteName, scannedAt);
  if (!taken.has(base)) return base;
  for (let n = 2; n < 1000; n += 1) {
    const suffix = `-${n}`;
    const candidate = `${base.slice(0, 80 - suffix.length).replace(/-+$/g, "")}${suffix}`;
    if (isSafeSiteId(candidate) && !taken.has(candidate)) return candidate;
  }
  throw new Error("Could not mint a project id.");
}

function sameSource(stored: ProjectSource | null, incoming: ProjectSource): boolean {
  if (!stored || stored.type !== incoming.type) return false;
  if (stored.type === "folder" && incoming.type === "folder") return stored.path === incoming.path;
  if (stored.type === "url" && incoming.type === "url") return stored.url === incoming.url;
  return false;
}

function migrateProject(
  value: unknown,
  taken: Set<string>,
): { project: StoredProject; migrated: boolean } | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const inventory = record.inventory;
  if (!isInventory(inventory)) return null;

  if (isStoredProject(record, inventory)) {
    return { project: record as unknown as StoredProject, migrated: false };
  }

  const source = legacySource(record.exportRoot);
  const visualAssetOverviewName = inventory.siteName;
  const visualAssetOverviewId = uniqueOverviewId(
    inventory.siteName,
    inventory.scannedAt,
    taken,
  );
  return {
    migrated: true,
    project: { source, visualAssetOverviewId, visualAssetOverviewName, inventory },
  };
}

function isStoredProject(record: Record<string, unknown>, inventory: ProjectInventory): boolean {
  return (
    typeof record.visualAssetOverviewId === "string" &&
    isSafeSiteId(record.visualAssetOverviewId) &&
    typeof record.visualAssetOverviewName === "string" &&
    record.visualAssetOverviewName.trim().length > 0 &&
    isSource(record.source) &&
    inventory.siteId.length > 0
  );
}

function isInventory(value: unknown): value is ProjectInventory {
  if (!value || typeof value !== "object") return false;
  const inventory = value as Partial<ProjectInventory>;
  return (
    typeof inventory.siteId === "string" &&
    typeof inventory.siteName === "string" &&
    typeof inventory.scannedAt === "string" &&
    Array.isArray(inventory.assets)
  );
}

function isSource(value: unknown): value is ProjectSource | null {
  if (value === null) return true;
  if (!value || typeof value !== "object") return false;
  const source = value as Partial<ProjectSource>;
  if (source.type === "folder") return typeof source.path === "string" && source.path.length > 0;
  if (source.type === "url") return typeof source.url === "string" && source.url.length > 0;
  return false;
}

function legacySource(value: unknown): ProjectSource | null {
  if (typeof value === "string" && value.length > 0) return { type: "folder", path: value };
  return null;
}

function isMissing(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "ENOENT"
  );
}
