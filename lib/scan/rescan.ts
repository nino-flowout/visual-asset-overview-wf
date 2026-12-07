import { ScanError } from "@/lib/scan/error";
import { scanExportFolder } from "@/lib/scan/export-folder";
import { scanSiteUrl } from "@/lib/scan/site-url";
import type { ProjectScan, StoredProject } from "@/lib/store/types";

/** Scans the folder or URL stored on the project. Does not mint a new overview. */
export async function rescanProject(project: StoredProject): Promise<ProjectScan> {
  const source = project.source;
  if (!source) {
    throw new ScanError("This project has no folder or site URL to scan.");
  }

  const siteId = project.inventory.siteId;
  const siteName = project.inventory.siteName;

  if (source.type === "folder") {
    const result = await scanExportFolder({
      folderPath: source.path,
      siteId,
      siteName,
    });
    return {
      source: { type: "folder", path: result.exportRoot },
      inventory: result.inventory,
    };
  }

  const scanned = await scanSiteUrl({
    siteUrl: source.url,
    siteId,
    siteName,
  });
  return {
    source: { type: "url", url: source.url },
    inventory: scanned.inventory,
  };
}
