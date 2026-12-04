import * as cheerio from "cheerio";
import type { AssetType, UsageContext } from "@/lib/inventory";
import { MEDIA_EXTENSIONS, extensionOf } from "@/lib/media-types";

export interface MarkupReference {
  raw: string;
  fromFile: string;
  context: UsageContext;
  location: string;
  /** Document URLs resolve from the file. Script strings prefer a site-root path when that file exists. */
  source?: "document" | "script";
  alt?: string | null;
  lottieElement?: boolean;
  forceType?: AssetType;
}

export interface InspectedHtml {
  title: string | null;
  references: MarkupReference[];
  stylesheetHrefs: string[];
  anchorHrefs: string[];
}

export function collectHtmlReferences(html: string, fromFile: string): MarkupReference[] {
  return inspectHtml(html, fromFile).references;
}

export function collectCssReferences(css: string, fromFile: string): MarkupReference[] {
  return extractUrls(css).map((raw) => ({
    raw,
    fromFile,
    context: "page",
    location: fromFile,
  }));
}

export function collectScriptReferences(source: string, fromFile: string): MarkupReference[] {
  return extractQuotedPaths(source).map((raw) => ({
    raw,
    fromFile,
    context: "custom-code",
    location: fromFile,
    source: "script" as const,
  }));
}

/** Same head check as a local Lottie JSON sniff. */
export function isLottieText(head: string): boolean {
  return head.includes('"layers"') && /"v"\s*:/.test(head);
}

export function inspectHtml(html: string, fromFile: string): InspectedHtml {
  const $ = cheerio.load(html);
  const location = fromFile;
  const references: MarkupReference[] = [];
  const stylesheetHrefs: string[] = [];
  const anchorHrefs: string[] = [];

  const add = (reference: MarkupReference) => {
    references.push(reference);
  };

  const contextFor = (element: Parameters<typeof $>[0]): UsageContext => {
    const node = $(element);
    if (node.closest(".w-embed, script").length) return "custom-code";
    if (node.closest(".w-dyn-list, .w-dyn-items, .w-dyn-item, [data-wf-collection]").length) {
      return "cms";
    }
    return "page";
  };

  $("img").each((_, element) => {
    const node = $(element);
    const context = contextFor(element);
    const alt = node.attr("alt") ?? null;
    for (const raw of [node.attr("src"), node.attr("data-src")]) {
      if (raw) add({ raw, fromFile, context, location, alt });
    }
    for (const raw of splitSrcset(node.attr("srcset") ?? "")) {
      add({ raw, fromFile, context, location, alt });
    }
  });

  $("video").each((_, element) => {
    const node = $(element);
    const context = contextFor(element);
    const src = node.attr("src");
    if (src) add({ raw: src, fromFile, context, location, forceType: "video" });
    const poster = node.attr("poster");
    if (poster) add({ raw: poster, fromFile, context, location, forceType: "image" });
  });

  $("source").each((_, element) => {
    const node = $(element);
    const context = contextFor(element);
    const parent = node.parent().get(0);
    const parentTag = parent && "tagName" in parent ? parent.tagName.toLowerCase() : "";
    const typeAttr = (node.attr("type") ?? "").toLowerCase();
    let forceType: AssetType | undefined;
    if (parentTag === "video" || typeAttr.startsWith("video/")) forceType = "video";
    else if (parentTag === "picture" || typeAttr.startsWith("image/")) forceType = "image";
    const sources = [node.attr("src"), ...splitSrcset(node.attr("srcset") ?? "")].filter(
      (value): value is string => Boolean(value),
    );
    for (const raw of sources) {
      add({ raw, fromFile, context, location, forceType });
    }
  });

  $("lottie-player, [data-animation-type='lottie']").each((_, element) => {
    const node = $(element);
    const context = contextFor(element);
    for (const raw of [node.attr("src"), node.attr("data-src")]) {
      if (raw) {
        add({ raw, fromFile, context, location, lottieElement: true, forceType: "lottie" });
      }
    }
  });

  $("link[href]").each((_, element) => {
    const href = $(element).attr("href")?.trim();
    if (!href) return;
    const rel = ($(element).attr("rel") ?? "").toLowerCase().split(/\s+/);
    if (rel.includes("stylesheet")) stylesheetHrefs.push(href);
    if (!MEDIA_EXTENSIONS.has(extensionOf(href))) return;
    add({ raw: href, fromFile, context: contextFor(element), location });
  });

  $("style").each((_, element) => {
    const context = contextFor(element);
    for (const raw of extractUrls($(element).text())) {
      add({ raw, fromFile, context, location });
    }
  });

  $("[style]").each((_, element) => {
    const style = $(element).attr("style");
    if (!style) return;
    for (const raw of extractUrls(style)) {
      add({ raw, fromFile, context: contextFor(element), location });
    }
  });

  $("script").each((_, element) => {
    for (const raw of extractQuotedPaths($(element).text())) {
      add({ raw, fromFile, context: "custom-code", location, source: "script" });
    }
  });

  $("a[href]").each((_, element) => {
    const href = $(element).attr("href")?.trim();
    if (href) anchorHrefs.push(href);
  });

  const title = $("title").first().text().replace(/\s+/g, " ").trim();

  return {
    title: title || null,
    references,
    stylesheetHrefs,
    anchorHrefs,
  };
}

function extractUrls(source: string): string[] {
  const urls: string[] = [];
  const pattern = /url\(\s*(['"]?)([^'")]+)\1\s*\)/g;
  for (const match of source.matchAll(pattern)) {
    const value = match[2]?.trim();
    if (value) urls.push(value);
  }
  return urls;
}

function extractQuotedPaths(source: string): string[] {
  const urls: string[] = [];
  const pattern = /(['"])([^'"\n]{1,500})\1/g;
  for (const match of source.matchAll(pattern)) {
    const value = match[2]?.trim();
    if (value && MEDIA_EXTENSIONS.has(extensionOf(value))) urls.push(value);
  }
  return urls;
}

function splitSrcset(value: string): string[] {
  if (!value.trim()) return [];
  return value
    .split(",")
    .map((part) => part.trim().split(/\s+/)[0])
    .filter((part): part is string => Boolean(part));
}
