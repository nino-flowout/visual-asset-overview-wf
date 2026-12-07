export function inventoryNavigationKey(input: {
  projectId?: string;
  view: "list" | "grid";
  type?: string;
  status?: string;
  sort?: string;
  usage?: string;
}): string {
  return [
    input.projectId ?? "",
    input.view === "grid" ? "grid" : "list",
    input.type ?? "",
    input.status ?? "",
    input.sort === "asc" ? "asc" : "desc",
    input.usage ?? "",
  ].join("|");
}

/** Same identity the dashboard uses for project, view, filter, and sort. */
export function navigationKeyFromHref(href: string): string {
  const url = new URL(href, "http://localhost");
  return inventoryNavigationKey({
    projectId: url.searchParams.get("project") ?? undefined,
    view: url.searchParams.get("view") === "grid" ? "grid" : "list",
    type: url.searchParams.get("type") ?? undefined,
    status: url.searchParams.get("status") ?? undefined,
    sort: url.searchParams.get("sort") ?? undefined,
    usage: url.searchParams.get("usage") ?? undefined,
  });
}
