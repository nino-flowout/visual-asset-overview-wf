"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ProjectSource } from "@/lib/store/types";

export function ScannedFrom({
  projectId,
  source,
}: {
  projectId: string;
  source: ProjectSource;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const kind = source.type === "folder" ? "Folder" : "URL";
  const value = source.type === "folder" ? source.path : source.url;
  const href = source.type === "url" && /^https?:\/\//i.test(source.url) ? source.url : null;
  const label = pending ? "Scanning…" : "Re-scan";

  async function rescan() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/projects/${projectId}/rescan`, { method: "POST" });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setError(payload.error ?? "Re-scan failed.");
        return;
      }
      router.refresh();
    } catch {
      setError("Re-scan failed.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex max-w-[760px] flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <span className="inline-flex items-center gap-1.5">
          <span className="text-[12px] leading-4 font-medium tracking-[0.06em] text-ink uppercase">
            Scanned from
          </span>
          <button
            type="button"
            aria-label={label}
            aria-busy={pending}
            disabled={pending}
            onClick={() => void rescan()}
            className="group/rescan relative flex size-5 shrink-0 cursor-pointer items-center justify-center text-ink hover:text-navy focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy disabled:cursor-progress"
          >
            <RescanIcon spinning={pending} />
            <span
              role="tooltip"
              className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1.5 -translate-x-1/2 bg-navy px-2 py-1 text-[11px] leading-4 font-medium tracking-normal whitespace-nowrap text-foam normal-case opacity-0 group-hover/rescan:opacity-100 group-focus-visible/rescan:opacity-100"
            >
              {label}
            </span>
          </button>
        </span>
        <span className="text-[13px] leading-4 font-medium text-navy">{kind}</span>
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="min-w-0 font-mono text-[13px] leading-5 break-all text-navy underline decoration-mist underline-offset-[3px] hover:decoration-navy"
          >
            {value}
          </a>
        ) : (
          <span className="min-w-0 font-mono text-[13px] leading-5 break-all text-navy">{value}</span>
        )}
      </div>
      {error ? (
        <p className="text-[13px] leading-5 text-mark-red" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function RescanIcon({ spinning }: { spinning: boolean }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
      className={spinning ? "animate-spin motion-reduce:animate-none" : undefined}
    >
      <path d="M11.6 6.2A4.6 4.6 0 1 1 9.7 3.1" stroke="currentColor" strokeWidth="1.2" />
      <path d="M9.1 1.2V3.5H11.4" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="miter" />
    </svg>
  );
}
