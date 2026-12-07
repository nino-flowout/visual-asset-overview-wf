"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";

type ProjectSource = "folder" | "url";

const SLIDE =
  "transition-[translate] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none";

export function ScanForm({ onCancel }: { onCancel: () => void }) {
  const router = useRouter();
  const [source, setSource] = useState<ProjectSource>("folder");
  const [folderPath, setFolderPath] = useState("");
  const [siteUrl, setSiteUrl] = useState("");
  const [siteName, setSiteName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [browsing, setBrowsing] = useState(false);

  function chooseSource(next: ProjectSource) {
    if (next === source) return;
    setSource(next);
    setError(null);
  }

  async function onBrowse() {
    setBrowsing(true);
    setError(null);
    try {
      const response = await fetch("/api/browse", { method: "POST" });
      const payload = (await response.json()) as {
        error?: string;
        folderPath?: string;
        cancelled?: boolean;
      };
      if (!response.ok) {
        setError(payload.error ?? "Could not open the folder picker.");
        return;
      }
      if (payload.folderPath) setFolderPath(payload.folderPath);
    } catch {
      setError("Could not open the folder picker.");
    } finally {
      setBrowsing(false);
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (source === "url" && !siteUrl.trim()) {
      setError("Enter a site URL.");
      return;
    }

    setPending(true);
    setError(null);

    const body =
      source === "url"
        ? { siteUrl: siteUrl.trim(), siteName: siteName.trim() || undefined }
        : { folderPath, siteName: siteName.trim() || undefined };

    try {
      const response = await fetch("/api/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await response.json()) as {
        error?: string;
        visualAssetOverviewId?: string;
      };
      if (!response.ok || !payload.visualAssetOverviewId) {
        setError(payload.error ?? "Scan failed.");
        return;
      }
      onCancel();
      router.push(`/?project=${payload.visualAssetOverviewId}`);
      router.refresh();
    } catch {
      setError("Scan failed.");
    } finally {
      setPending(false);
    }
  }

  const field =
    "h-11 w-full border border-mist bg-white px-3.5 text-[14px] leading-[18px] text-navy outline-none placeholder:text-ink";
  const urlSelected = source === "url";

  return (
    <form
      onSubmit={onSubmit}
      className="w-full bg-foam text-navy"
      aria-labelledby="add-project-title"
    >
      <div className="flex flex-col gap-2 px-8 pt-7">
        <p className="text-[12px] leading-4 font-semibold tracking-[0.08em] text-ink uppercase">
          Projects
        </p>
        <h2
          id="add-project-title"
          className="text-[36px] leading-10 font-bold tracking-[-0.03em]"
        >
          Add project
        </h2>
        <p className="text-[14px] leading-[22px] text-ink">
          Choose a local export folder or a site URL. A folder scan reads HTML, CSS, JS, and
          media (images, videos, Lottie) and builds the inventory.
        </p>
      </div>

      <div className="flex flex-col gap-5 px-8 pt-6">
        <label className="flex flex-col gap-2">
          <span className="flex items-center justify-between gap-3">
            <span className="text-[12px] leading-4 font-semibold tracking-[0.06em] text-ink uppercase">
              Project name
            </span>
            <span className="text-[12px] leading-4 text-ink">Optional</span>
          </span>
          <input
            value={siteName}
            onChange={(event) => setSiteName(event.target.value)}
            placeholder="e.g. Atlas Commerce"
            className={field}
            autoFocus
          />
        </label>

        <div className="flex flex-col gap-2">
          <span
            id="add-from-label"
            className="text-[12px] leading-4 font-semibold tracking-[0.06em] text-ink uppercase"
          >
            Add from
          </span>
          <SourceToggle source={source} onChange={chooseSource} />
        </div>

        <div className="grid">
          <SourcePanel open={source === "folder"}>
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-3">
                <label
                  htmlFor="export-folder"
                  className="text-[12px] leading-4 font-semibold tracking-[0.06em] text-ink uppercase"
                >
                  Export folder
                </label>
                <span className="text-[12px] leading-4 text-ink">Local Webflow zip/export</span>
              </div>
              <div className="flex gap-2.5">
                <input
                  id="export-folder"
                  required={source === "folder"}
                  value={folderPath}
                  onChange={(event) => setFolderPath(event.target.value)}
                  placeholder="/Users/you/exports/northline-studio"
                  className={`${field} min-w-0 flex-1 font-mono text-[13px]`}
                />
                <button
                  type="button"
                  onClick={onBrowse}
                  disabled={pending || browsing}
                  className="h-11 shrink-0 border border-mist bg-white px-4 text-[14px] leading-[18px] font-semibold text-navy disabled:opacity-60"
                >
                  {browsing ? "Opening…" : "Browse…"}
                </button>
              </div>
              <p className="text-[13px] leading-5 text-ink">
                Scans the folder for pages and assets — HTML/CSS/JS references plus images,
                videos, and Lottie files.
              </p>
            </div>
          </SourcePanel>

          <SourcePanel open={source === "url"}>
            <div className="flex flex-col gap-2">
              <label
                htmlFor="site-url"
                className="text-[12px] leading-4 font-semibold tracking-[0.06em] text-ink uppercase"
              >
                Site URL
              </label>
              <input
                id="site-url"
                type="url"
                inputMode="url"
                required={source === "url"}
                value={siteUrl}
                onChange={(event) => setSiteUrl(event.target.value)}
                placeholder="https://northline.studio"
                className={`${field} font-mono text-[13px]`}
              />
              <p className="text-[13px] leading-5 text-ink">
                Scans published pages and their stylesheets for images, videos, and Lottie
                files. Files that never appear on the site are not included.
              </p>
            </div>
          </SourcePanel>
        </div>

        {error ? (
          <p className="text-[13px] leading-5 text-mark-red" role="alert">
            {error}
          </p>
        ) : null}
      </div>

      <div className="flex items-center justify-end gap-3 px-8 py-7">
        <button
          type="button"
          onClick={onCancel}
          className="border border-mist px-[18px] py-3 text-[14px] leading-[18px] font-medium text-navy"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={pending || browsing}
          className="bg-navy px-5 py-3 text-[14px] leading-[18px] font-medium text-foam disabled:opacity-60"
        >
          {pending ? "Scanning…" : urlSelected ? "Scan site" : "Scan folder"}
        </button>
      </div>
    </form>
  );
}

function SourceToggle({
  source,
  onChange,
}: {
  source: ProjectSource;
  onChange: (source: ProjectSource) => void;
}) {
  const urlSelected = source === "url";

  return (
    <div
      role="radiogroup"
      aria-labelledby="add-from-label"
      className="relative grid grid-cols-2 border border-mist bg-white p-1"
    >
      <span
        className="pointer-events-none absolute inset-1 grid grid-cols-2 text-ink"
        aria-hidden="true"
      >
        <ToggleLabel>Export folder</ToggleLabel>
        <ToggleLabel>Site URL</ToggleLabel>
      </span>
      <span className="pointer-events-none absolute inset-1" aria-hidden="true">
        <span
          className={`absolute inset-y-0 left-0 w-1/2 overflow-hidden bg-navy [will-change:translate] ${SLIDE} ${
            urlSelected ? "translate-x-full" : "translate-x-0"
          }`}
        >
          <span
            className={`absolute inset-y-0 left-0 grid w-[200%] grid-cols-2 text-foam [will-change:translate] ${SLIDE} ${
              urlSelected ? "-translate-x-1/2" : "translate-x-0"
            }`}
          >
            <ToggleLabel>Export folder</ToggleLabel>
            <ToggleLabel>Site URL</ToggleLabel>
          </span>
        </span>
      </span>

      <SourceOption
        label="Export folder"
        checked={source === "folder"}
        onSelect={() => onChange("folder")}
      />
      <SourceOption
        label="Site URL"
        checked={source === "url"}
        onSelect={() => onChange("url")}
      />
    </div>
  );
}

function ToggleLabel({ children }: { children: ReactNode }) {
  return (
    <span className="flex items-center justify-center text-[14px] leading-[18px] font-medium">
      {children}
    </span>
  );
}

function SourceOption({
  label,
  checked,
  onSelect,
}: {
  label: string;
  checked: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onSelect}
      className="relative z-10 h-10 text-[14px] leading-[18px] font-medium text-transparent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
    >
      {label}
    </button>
  );
}

function SourcePanel({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div
      className={`col-start-1 row-start-1 transition-opacity duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
        open ? "z-10 opacity-100" : "pointer-events-none opacity-0"
      }`}
      inert={open ? undefined : true}
      aria-hidden={open ? undefined : true}
    >
      {children}
    </div>
  );
}
