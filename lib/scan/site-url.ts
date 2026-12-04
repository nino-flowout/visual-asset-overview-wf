import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import path from "node:path";
import {
  toSiteId,
  withStatus,
  type Asset,
  type AssetType,
  type AssetUsage,
  type ProjectInventory,
} from "@/lib/inventory";
import {
  IMAGE_EXTENSIONS,
  LOTTIE_EXTENSIONS,
  VIDEO_EXTENSIONS,
  extensionOf,
  typeFromExtension,
} from "@/lib/media-types";
import { ScanError } from "@/lib/scan/error";
import {
  collectCssReferences,
  inspectHtml,
  isLottieText,
  type MarkupReference,
} from "@/lib/scan/references";

const MAX_PAGES = 40;
const MAX_STYLESHEETS = 8;
const MAX_SITEMAPS = 8;
const MAX_TEXT_BYTES = 8 * 1024 * 1024;
const MAX_HTML_BYTES = 2 * 1024 * 1024;
const MAX_CSS_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const REQUEST_TIMEOUT_MS = 12_000;
const PROBE_CONCURRENCY = 6;
const LOTTIE_SNIFF_BYTES = 8192;

const SKIP_PAGE_EXTENSIONS = new Set<string>([
  ...IMAGE_EXTENSIONS,
  ...VIDEO_EXTENSIONS,
  ...LOTTIE_EXTENSIONS,
  ".css",
  ".js",
  ".mjs",
  ".map",
  ".pdf",
  ".zip",
  ".gz",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
  ".eot",
  ".xml",
  ".txt",
]);

const BLOCKED_NAMES = new Set(["localhost", "localhost.localdomain"]);

const BLOCKED_ADDRESSES = new BlockList();
BLOCKED_ADDRESSES.addSubnet("0.0.0.0", 8, "ipv4");
BLOCKED_ADDRESSES.addSubnet("10.0.0.0", 8, "ipv4");
BLOCKED_ADDRESSES.addSubnet("127.0.0.0", 8, "ipv4");
BLOCKED_ADDRESSES.addSubnet("169.254.0.0", 16, "ipv4");
BLOCKED_ADDRESSES.addSubnet("172.16.0.0", 12, "ipv4");
BLOCKED_ADDRESSES.addSubnet("192.168.0.0", 16, "ipv4");
BLOCKED_ADDRESSES.addSubnet("224.0.0.0", 4, "ipv4");
BLOCKED_ADDRESSES.addSubnet("240.0.0.0", 4, "ipv4");
BLOCKED_ADDRESSES.addAddress("::1", "ipv6");
BLOCKED_ADDRESSES.addAddress("::", "ipv6");
BLOCKED_ADDRESSES.addSubnet("fc00::", 7, "ipv6");
BLOCKED_ADDRESSES.addSubnet("fe80::", 10, "ipv6");
BLOCKED_ADDRESSES.addSubnet("ff00::", 8, "ipv6");

const OPAQUE_URL = /^(?:data|blob|javascript|mailto|tel):/i;

interface RemoteDraft {
  url: string;
  type: AssetType;
  alt: string | null;
  lottieElement: boolean;
  json: boolean;
  needsSniff: boolean;
  keep: boolean;
  sizeBytes: number | null;
  usage: Map<string, AssetUsage>;
}

interface FetchedText {
  finalUrl: URL;
  text: string;
}

export async function scanSiteUrl(input: {
  siteUrl: string;
  siteId?: string;
  siteName?: string;
}): Promise<{ inventory: ProjectInventory }> {
  const start = parseSiteUrl(input.siteUrl);
  const pageHost = hostOf(start);
  const budget = { remaining: MAX_TEXT_BYTES };
  const drafts = new Map<string, RemoteDraft>();
  const queuedPages = new Set<string>([pageKey(start)]);
  const fetchedPages = new Set<string>();
  const pageQueue: URL[] = [];
  const stylesheets: URL[] = [];
  const queuedStyles = new Set<string>();

  const first = await fetchText(start, {
    required: true,
    pageHost,
    maxBytes: MAX_HTML_BYTES,
    budget,
  });
  if (!first) throw new ScanError("Could not fetch the site.");
  fetchedPages.add(pageKey(start));
  fetchedPages.add(pageKey(first.finalUrl));
  queuedPages.add(pageKey(first.finalUrl));

  const title = absorbPage(
    first,
    drafts,
    pageHost,
    queuedPages,
    fetchedPages,
    pageQueue,
    queuedStyles,
    stylesheets,
  );

  await discoverSitemap(start, pageHost, budget, (raw, base) => {
    enqueuePage(raw, base, pageHost, queuedPages, fetchedPages, pageQueue);
  });

  while (pageQueue.length > 0 && budget.remaining > 0) {
    const page = pageQueue.shift();
    if (!page || fetchedPages.has(pageKey(page))) continue;
    const fetched = await fetchText(page, {
      required: false,
      pageHost,
      maxBytes: MAX_HTML_BYTES,
      budget,
    });
    fetchedPages.add(pageKey(page));
    if (!fetched) continue;
    fetchedPages.add(pageKey(fetched.finalUrl));
    queuedPages.add(pageKey(fetched.finalUrl));
    absorbPage(
      fetched,
      drafts,
      pageHost,
      queuedPages,
      fetchedPages,
      pageQueue,
      queuedStyles,
      stylesheets,
    );
  }

  for (const sheet of stylesheets) {
    if (budget.remaining <= 0) break;
    const fetched = await fetchText(sheet, {
      required: false,
      pageHost: null,
      maxBytes: MAX_CSS_BYTES,
      budget,
    });
    if (!fetched) continue;
    const href = fetched.finalUrl.href;
    for (const reference of collectCssReferences(fetched.text, href)) {
      remember(drafts, reference, href, href);
    }
  }

  await mapPool([...drafts.values()], PROBE_CONCURRENCY, probeDraft);

  const assets: Asset[] = [];
  for (const [key, draft] of drafts) {
    if (!draft.keep) continue;
    assets.push(toAsset(key, draft));
  }
  assets.sort((a, b) => a.name.localeCompare(b.name) || (a.url ?? "").localeCompare(b.url ?? ""));

  const siteName = input.siteName?.trim() || title || pageHost;
  const inventory: ProjectInventory = {
    siteId: toSiteId(input.siteId?.trim() || siteName),
    siteName,
    scannedAt: new Date().toISOString(),
    assets,
  };
  return { inventory };
}

function absorbPage(
  fetched: FetchedText,
  drafts: Map<string, RemoteDraft>,
  pageHost: string,
  queuedPages: Set<string>,
  fetchedPages: Set<string>,
  pageQueue: URL[],
  queuedStyles: Set<string>,
  stylesheets: URL[],
): string | null {
  const location = fetched.finalUrl.pathname || "/";
  const inspected = inspectHtml(fetched.text, location);
  for (const href of inspected.stylesheetHrefs) {
    enqueueStylesheet(href, fetched.finalUrl, queuedStyles, stylesheets);
  }
  for (const href of inspected.anchorHrefs) {
    enqueuePage(href, fetched.finalUrl, pageHost, queuedPages, fetchedPages, pageQueue);
  }
  for (const reference of inspected.references) {
    remember(drafts, reference, fetched.finalUrl.href, location);
  }
  return inspected.title;
}

function enqueuePage(
  raw: string,
  base: URL,
  pageHost: string,
  queuedPages: Set<string>,
  fetchedPages: Set<string>,
  pageQueue: URL[],
): void {
  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    return;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return;
  if (hostOf(url) !== pageHost) return;
  if (SKIP_PAGE_EXTENSIONS.has(extensionOf(url.pathname))) return;
  url.hash = "";
  const key = pageKey(url);
  if (queuedPages.has(key) || fetchedPages.has(key)) return;
  if (queuedPages.size >= MAX_PAGES) return;
  queuedPages.add(key);
  pageQueue.push(url);
}

function enqueueStylesheet(
  raw: string,
  base: URL,
  queuedStyles: Set<string>,
  stylesheets: URL[],
): void {
  if (queuedStyles.size >= MAX_STYLESHEETS) return;
  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    return;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return;
  url.hash = "";
  const key = pageKey(url);
  if (queuedStyles.has(key)) return;
  queuedStyles.add(key);
  stylesheets.push(url);
}

async function discoverSitemap(
  start: URL,
  pageHost: string,
  budget: { remaining: number },
  enqueue: (raw: string, base: URL) => void,
): Promise<void> {
  const origin = new URL(start.origin);
  const queue = [new URL("/sitemap.xml", origin)];
  const seen = new Set<string>();

  while (queue.length > 0 && seen.size < MAX_SITEMAPS && budget.remaining > 0) {
    const next = queue.shift();
    if (!next) break;
    const key = pageKey(next);
    if (seen.has(key)) continue;
    seen.add(key);
    const fetched = await fetchText(next, {
      required: false,
      pageHost,
      maxBytes: MAX_HTML_BYTES,
      budget,
    });
    if (!fetched) continue;
    const locs = sitemapLocs(fetched.text);
    if (/<sitemapindex[\s>]/i.test(fetched.text)) {
      for (const loc of locs) {
        try {
          const child = new URL(loc, origin);
          if (hostOf(child) !== pageHost) continue;
          queue.push(child);
        } catch {
          continue;
        }
      }
      continue;
    }
    for (const loc of locs) enqueue(loc, origin);
  }
}

function remember(
  drafts: Map<string, RemoteDraft>,
  reference: MarkupReference,
  base: string,
  location: string,
): void {
  const url = resolveHttpUrl(reference.raw, base);
  if (!url) return;
  const ext = extensionOf(url.pathname);
  const lottieElement = Boolean(reference.lottieElement);
  const json = ext === ".json";
  const type = lottieElement
    ? "lottie"
    : (reference.forceType ?? (json ? "lottie" : typeFromExtension(ext)));
  if (!type) return;

  const key = url.href;
  const existing = drafts.get(key);
  const draft: RemoteDraft = existing ?? {
    url: key,
    type,
    alt: null,
    lottieElement,
    json,
    needsSniff: json && !lottieElement,
    keep: true,
    sizeBytes: null,
    usage: new Map(),
  };
  if (!existing) drafts.set(key, draft);

  if (lottieElement) {
    draft.lottieElement = true;
    draft.type = "lottie";
    draft.needsSniff = false;
  } else if (reference.forceType && !draft.lottieElement && !draft.json) {
    draft.type = reference.forceType;
  }
  const alt = reference.alt?.trim();
  if (alt && !draft.alt) draft.alt = alt;
  const usageKey = `${reference.context}:${location}`;
  draft.usage.set(usageKey, { context: reference.context, location });
}

async function probeDraft(draft: RemoteDraft): Promise<void> {
  let response: Response;
  try {
    const fetched = await request(new URL(draft.url), { pageHost: null });
    response = fetched.response;
  } catch {
    if (draft.needsSniff) draft.keep = false;
    return;
  }

  if (!response.ok) {
    await cancel(response);
    if (draft.needsSniff) draft.keep = false;
    return;
  }

  draft.sizeBytes = contentLength(response.headers);
  if (!draft.needsSniff) {
    await cancel(response);
    return;
  }

  try {
    const head = await readBody(response, LOTTIE_SNIFF_BYTES);
    if (isLottieText(head)) {
      draft.type = "lottie";
      draft.needsSniff = false;
      return;
    }
  } catch {
    draft.keep = false;
    return;
  }
  draft.keep = false;
}

function toAsset(key: string, draft: RemoteDraft): Asset {
  const usage = [...draft.usage.values()].sort((a, b) =>
    a.context === b.context
      ? a.location.localeCompare(b.location)
      : a.context.localeCompare(b.context),
  );
  return withStatus({
    id: createHash("sha1").update(`remote:${key}`).digest("hex").slice(0, 12),
    name: assetName(draft.url),
    type: draft.type,
    sizeBytes: draft.sizeBytes,
    url: draft.url,
    path: null,
    alt: draft.alt,
    usage,
  });
}

async function fetchText(
  target: URL,
  opts: {
    required: boolean;
    pageHost: string | null;
    maxBytes: number;
    budget: { remaining: number };
  },
): Promise<FetchedText | null> {
  if (opts.budget.remaining <= 0) {
    if (opts.required) throw new ScanError("The site is too large to scan.");
    return null;
  }

  try {
    const { response, url } = await request(target, { pageHost: opts.pageHost });
    if (!response.ok) {
      await cancel(response);
      if (opts.required) throw new ScanError(`Could not fetch ${target.href}.`);
      return null;
    }
    const allowed = Math.min(opts.maxBytes, opts.budget.remaining);
    const text = await readBody(response, allowed);
    opts.budget.remaining -= Buffer.byteLength(text);
    if (opts.budget.remaining < 0) opts.budget.remaining = 0;
    return { finalUrl: url, text };
  } catch (error) {
    if (!opts.required) return null;
    if (error instanceof ScanError) throw error;
    throw new ScanError("Could not fetch the site.");
  }
}

async function request(
  initial: URL,
  opts: { pageHost: string | null },
): Promise<{ response: Response; url: URL }> {
  let current = new URL(initial.href);
  current.hash = "";

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    await assertPublicHttpUrl(current);
    if (opts.pageHost && hostOf(current) !== opts.pageHost) {
      throw new ScanError("The page redirected off the site.");
    }

    const response = await globalThis.fetch(current, {
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: {
        Accept: "*/*",
        "User-Agent": "visual-asset-overview",
      },
    });

    if (!isRedirect(response.status)) {
      const followed = response.url ? safeUrl(response.url) : null;
      if (followed && pageKey(followed) !== pageKey(current)) {
        followed.hash = "";
        await assertPublicHttpUrl(followed);
        if (opts.pageHost && hostOf(followed) !== opts.pageHost) {
          await cancel(response);
          throw new ScanError("The page redirected off the site.");
        }
        current = followed;
      }
      return { response, url: current };
    }

    const location = response.headers.get("location");
    await cancel(response);
    if (!location || hop === MAX_REDIRECTS) throw new ScanError("Too many redirects.");
    current = new URL(location, current);
    current.hash = "";
  }

  throw new ScanError("Too many redirects.");
}

async function assertPublicHttpUrl(target: URL): Promise<void> {
  if (target.protocol !== "http:" && target.protocol !== "https:") {
    throw new ScanError("Only public http and https sites can be scanned.");
  }
  if (target.username || target.password) {
    throw new ScanError("Only public http and https sites can be scanned.");
  }

  const host = hostOf(target);
  if (!host || BLOCKED_NAMES.has(host) || host.endsWith(".localhost") || host.endsWith(".local")) {
    throw new ScanError("Only public http and https sites can be scanned.");
  }
  if (isIP(host) && isBlockedAddress(host)) {
    throw new ScanError("Only public http and https sites can be scanned.");
  }

  let records: { address: string }[];
  try {
    records = await lookup(host, { all: true, verbatim: true });
  } catch {
    throw new ScanError(`Could not resolve ${host}.`);
  }
  if (records.length === 0 || records.some((record) => isBlockedAddress(record.address))) {
    throw new ScanError("Only public http and https sites can be scanned.");
  }
}

function isBlockedAddress(address: string): boolean {
  const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped?.[1]) return BLOCKED_ADDRESSES.check(mapped[1], "ipv4");
  const family = isIP(address);
  if (family === 4) return BLOCKED_ADDRESSES.check(address, "ipv4");
  if (family === 6) return BLOCKED_ADDRESSES.check(address, "ipv6");
  return true;
}

function parseSiteUrl(value: string): URL {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new ScanError("Enter a valid http or https site URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ScanError("Enter a valid http or https site URL.");
  }
  url.hash = "";
  return url;
}

function resolveHttpUrl(raw: string, base: string): URL | null {
  const trimmed = raw.trim();
  if (!trimmed || OPAQUE_URL.test(trimmed)) return null;
  try {
    const url = trimmed.startsWith("//") ? new URL(`https:${trimmed}`) : new URL(trimmed, base);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    url.hash = "";
    return url;
  } catch {
    return null;
  }
}

function sitemapLocs(xml: string): string[] {
  const locs: string[] = [];
  for (const match of xml.matchAll(/<loc>([\s\S]*?)<\/loc>/gi)) {
    const value = decodeXml((match[1] ?? "").replace(/<!\[CDATA\[|\]\]>/g, "")).trim();
    if (value) locs.push(value);
  }
  return locs;
}

function decodeXml(value: string): string {
  return value
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'");
}

function contentLength(headers: Headers): number | null {
  const length = headers.get("content-length")?.trim();
  if (length && /^\d+$/.test(length)) return Number(length);
  const range = headers.get("content-range")?.match(/\/(\d+)\s*$/);
  if (range?.[1]) return Number(range[1]);
  return null;
}

async function readBody(response: Response, maxBytes: number): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      const remaining = maxBytes - total;
      const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value;
      chunks.push(slice);
      total += slice.byteLength;
      if (value.byteLength > remaining) break;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function cancel(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => undefined);
}

function isRedirect(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

function hostOf(url: URL): string {
  return url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
}

function pageKey(url: URL): string {
  const copy = new URL(url.href);
  copy.hash = "";
  return copy.href;
}

function safeUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function assetName(value: string): string {
  try {
    const base = path.posix.basename(decodeURIComponent(new URL(value).pathname));
    return base || value;
  } catch {
    return value;
  }
}

async function mapPool<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  if (items.length === 0) return;
  let next = 0;
  async function run(): Promise<void> {
    while (next < items.length) {
      const index = next;
      next += 1;
      await worker(items[index] as T);
    }
  }
  const workers = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: workers }, () => run()));
}
