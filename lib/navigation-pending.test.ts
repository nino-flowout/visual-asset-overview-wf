import { describe, expect, it } from "vitest";
import { inventoryNavigationKey, navigationKeyFromHref } from "@/lib/navigation-pending";

describe("inventory navigation key", () => {
  it("matches a bare project url to the default list and size sort", () => {
    expect(navigationKeyFromHref("/?project=flowout")).toBe(
      inventoryNavigationKey({ projectId: "flowout", view: "list", sort: "desc" }),
    );
  });

  it("changes when the project, a filter, or the sort direction changes", () => {
    const current = inventoryNavigationKey({ projectId: "flowout", view: "list", sort: "desc" });
    expect(navigationKeyFromHref("/?project=flowninja")).not.toBe(current);
    expect(navigationKeyFromHref("/?project=flowout&type=image")).not.toBe(current);
    expect(navigationKeyFromHref("/?project=flowout&status=red")).not.toBe(current);
    expect(navigationKeyFromHref("/?project=flowout&usage=unused")).not.toBe(current);
    expect(navigationKeyFromHref("/?project=flowout&sort=asc")).not.toBe(current);
  });
});
