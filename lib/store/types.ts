import type { HealthStatus, ProjectInventory } from "@/lib/inventory";

export type ProjectSource =
  | { type: "folder"; path: string }
  | { type: "url"; url: string };

export interface ProjectSummary {
  visualAssetOverviewId: string;
  visualAssetOverviewName: string;
  scannedAt: string;
  assetCount: number;
  counts: Record<HealthStatus, number>;
}

/** Scan source and overview identity sit beside the inventory. A later rescan can replace `inventory` without minting a new project. */
export interface StoredProject {
  source: ProjectSource | null;
  visualAssetOverviewId: string;
  visualAssetOverviewName: string;
  inventory: ProjectInventory;
}

/** What a scan hands the store. Overview id and name are assigned here, not by the scanner. */
export interface ProjectScan {
  source: ProjectSource;
  inventory: ProjectInventory;
}

export type ProjectRenameResult =
  | { ok: true; visualAssetOverviewId: string; visualAssetOverviewName: string }
  | { ok: false; reason: "missing" | "conflict" | "invalid" };

export interface ProjectStore {
  list(): Promise<ProjectSummary[]>;
  get(visualAssetOverviewId: string): Promise<StoredProject | null>;
  save(scan: ProjectScan): Promise<StoredProject>;
  /** Replaces the inventory and source for an existing overview. The id, display name, and file stay put. */
  refresh(visualAssetOverviewId: string, scan: ProjectScan): Promise<StoredProject | null>;
  /** Updates the overview name and moves the JSON file when its slug changes. The overview id stays put. */
  rename(visualAssetOverviewId: string, visualAssetOverviewName: string): Promise<ProjectRenameResult>;
  /** Deletes the project JSON file. Does not touch the scanned folder or site. */
  remove(visualAssetOverviewId: string): Promise<boolean>;
}
