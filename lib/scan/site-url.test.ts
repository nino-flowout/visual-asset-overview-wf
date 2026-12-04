import { afterEach, describe, expect, it, vi } from "vitest";
import { RED_MIN_BYTES } from "@/lib/score";
import { ScanError } from "@/lib/scan/error";
import { scanSiteUrl } from "@/lib/scan/site-url";

vi.mock("node:dns/promises", () => {
  function addressFor(hostname: string): string {
    const host = String(hostname).replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
    if (host === "localhost" || host === "::1" || host === "127.0.0.1") return "127.0.0.1";
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return host;
    return "93.184.216.34";
  }

  return {
    lookup: vi.fn(async (hostname: string) => [{ address: addressFor(hostname), family: 4 }]),
  };
});

const HOME = `<!doctype html>
<html>
<head>
  <title>Northline Studio</title>
  <link rel="stylesheet" href="https://cdn.example.com/site.css">
</head>
<body>
  <a href="/about">About</a>
  <a href="https://elsewhere.example/out">Out</a>
  <img src="https://cdn.example.com/hero.jpg" alt="Harbor at dusk">
  <img src="/images/oversized.jpg" alt="Too heavy">
  <video src="https://cdn.example.com/reel.mp4"></video>
  <div data-animation-type="lottie" data-src="https://cdn.example.com/wave.json"></div>
  <script>
    const config = "https://cdn.example.com/settings.json";
    const anim = "https://cdn.example.com/orphan.json";
  </script>
</body>
</html>`;

const SITEMAP = `<?xml version="1.0" encoding="UTF-8"?>
<urlset>
  <url><loc>https://northline.studio/</loc></url>
  <url><loc>https://northline.studio/work</loc></url>
  <url><loc>https://other.example/nope</loc></url>
</urlset>`;

const WORK = `<!doctype html>
<html><head><title>Work</title></head>
<body><img src="https://cdn.example.com/work.png" alt="Work"></body>
</html>`;

function bodyLength(body: BodyInit): number | null {
  if (typeof body === "string") return Buffer.byteLength(body);
  if (body instanceof Uint8Array) return body.byteLength;
  if (body instanceof ArrayBuffer) return body.byteLength;
  return null;
}

function installFetch(routes: Record<string, BodyInit>): { requests: string[] } {
  const requests: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const href =
        typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const url = new URL(href);
      url.hash = "";
      requests.push(url.href);
      const body = routes[url.href];
      if (body === undefined) return new Response("missing", { status: 404 });
      const headers = new Headers();
      const length = bodyLength(body);
      if (length != null) headers.set("content-length", String(length));
      return new Response(body, { status: 200, headers });
    }),
  );
  return { requests };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("scanSiteUrl", () => {
  it("inventories published pages, a cross-host stylesheet, and lottie json", async () => {
    const { requests } = installFetch({
      "https://northline.studio/": HOME,
      "https://northline.studio/sitemap.xml": SITEMAP,
      "https://northline.studio/about": "<html><title>About</title></html>",
      "https://northline.studio/work": WORK,
      "https://cdn.example.com/site.css": 'body{background:url("https://cdn.example.com/bg.png")}',
      "https://cdn.example.com/hero.jpg": Buffer.alloc(1000),
      "https://northline.studio/images/oversized.jpg": Buffer.alloc(RED_MIN_BYTES + 1),
      "https://cdn.example.com/reel.mp4": Buffer.alloc(120),
      "https://cdn.example.com/wave.json": JSON.stringify({ v: "5.7.0", layers: [] }),
      "https://cdn.example.com/bg.png": Buffer.alloc(1000),
      "https://cdn.example.com/work.png": Buffer.alloc(500),
      "https://cdn.example.com/settings.json": JSON.stringify({ name: "nope" }),
      "https://cdn.example.com/orphan.json": JSON.stringify({
        v: "5.7.0",
        layers: [{ ty: 1 }],
      }),
    });

    const { inventory } = await scanSiteUrl({ siteUrl: "https://northline.studio" });

    expect(inventory.siteId).toBe("northline-studio");
    expect(inventory.siteName).toBe("Northline Studio");
    expect(inventory.scannedAt).toMatch(/^\d{4}-/);

    const byName = new Map(inventory.assets.map((asset) => [asset.name, asset]));
    expect([...byName.keys()].sort()).toEqual([
      "bg.png",
      "hero.jpg",
      "orphan.json",
      "oversized.jpg",
      "reel.mp4",
      "wave.json",
      "work.png",
    ]);

    expect(byName.get("hero.jpg")).toMatchObject({
      type: "image",
      status: "green",
      alt: "Harbor at dusk",
      path: null,
      url: "https://cdn.example.com/hero.jpg",
      sizeBytes: 1000,
      usage: [{ context: "page", location: "/" }],
    });
    expect(byName.get("oversized.jpg")).toMatchObject({
      status: "red",
      sizeBytes: RED_MIN_BYTES + 1,
      url: "https://northline.studio/images/oversized.jpg",
    });
    expect(byName.get("bg.png")).toMatchObject({
      type: "image",
      status: "yellow",
      alt: null,
      path: null,
      url: "https://cdn.example.com/bg.png",
      usage: [{ context: "page", location: "https://cdn.example.com/site.css" }],
    });
    expect(byName.get("work.png")).toMatchObject({
      alt: "Work",
      status: "green",
      usage: [{ context: "page", location: "/work" }],
    });
    expect(byName.get("reel.mp4")).toMatchObject({ type: "video", status: "green", path: null });
    expect(byName.get("wave.json")).toMatchObject({
      type: "lottie",
      status: "green",
      url: "https://cdn.example.com/wave.json",
    });
    expect(byName.get("orphan.json")).toMatchObject({
      type: "lottie",
      status: "green",
      usage: [{ context: "custom-code", location: "/" }],
    });
    expect(byName.has("settings.json")).toBe(false);

    expect(requests).toContain("https://cdn.example.com/site.css");
    expect(requests).toContain("https://northline.studio/work");
    expect(requests).toContain("https://northline.studio/about");
    expect(requests).not.toContain("https://elsewhere.example/out");
    expect(requests).not.toContain("https://other.example/nope");
  });

  it("rejects private and loopback urls without fetching", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(scanSiteUrl({ siteUrl: "http://127.0.0.1/" })).rejects.toBeInstanceOf(ScanError);
    await expect(scanSiteUrl({ siteUrl: "http://10.0.0.5/admin" })).rejects.toBeInstanceOf(
      ScanError,
    );
    await expect(scanSiteUrl({ siteUrl: "http://localhost/" })).rejects.toBeInstanceOf(ScanError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
