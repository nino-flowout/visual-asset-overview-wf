"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import {
  inventoryNavigationKey,
  NavigationPendingProvider,
  NavigationSpinner,
  useBeginNavigation,
  useNavigationPending,
} from "@/components/navigation-pending";
import { ScanForm } from "@/components/scan-form";
import { inventoryHref } from "@/components/view-toggle";
import type { AssetType, HealthStatus, SizeSort, UsageFilter } from "@/lib/inventory";
import type { ProjectSummary } from "@/lib/store/types";

export function DashboardFrame({
  projects,
  activeId,
  view,
  type,
  status,
  sort,
  usage,
  children,
}: {
  projects: ProjectSummary[];
  activeId?: string;
  view: "list" | "grid";
  type?: AssetType;
  status?: HealthStatus;
  sort?: SizeSort;
  usage?: UsageFilter;
  children: React.ReactNode;
}) {
  const navigationKey = inventoryNavigationKey({
    projectId: activeId,
    view,
    type,
    status,
    sort,
    usage,
  });

  return (
    <NavigationPendingProvider navigationKey={navigationKey}>
      <DashboardFrameView
        projects={projects}
        activeId={activeId}
        view={view}
        type={type}
        status={status}
        sort={sort}
        usage={usage}
      >
        {children}
      </DashboardFrameView>
    </NavigationPendingProvider>
  );
}

function DashboardFrameView({
  projects,
  activeId,
  view,
  type,
  status,
  sort,
  usage,
  children,
}: {
  projects: ProjectSummary[];
  activeId?: string;
  view: "list" | "grid";
  type?: AssetType;
  status?: HealthStatus;
  sort?: SizeSort;
  usage?: UsageFilter;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pending = useNavigationPending();
  const begin = useBeginNavigation();
  const [railOpen, setRailOpen] = useState(true);
  const [adding, setAdding] = useState(false);
  const [pendingRemove, setPendingRemove] = useState<ProjectSummary | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);

  function askToRemove(project: ProjectSummary) {
    setRemoveError(null);
    setPendingRemove(project);
  }

  async function confirmRemove() {
    if (!pendingRemove || removing) return;
    setRemoving(true);
    setRemoveError(null);
    const removed = pendingRemove;
    try {
      const response = await fetch(`/api/projects/${removed.visualAssetOverviewId}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        setRemoveError(payload.error ?? "Couldn't remove this project.");
        return;
      }
      setPendingRemove(null);
      if (removed.visualAssetOverviewId === activeId) {
        const next = projects.find(
          (project) => project.visualAssetOverviewId !== removed.visualAssetOverviewId,
        );
        const href = next
          ? inventoryHref(next.visualAssetOverviewId, view, { type, status, sort, usage })
          : "/";
        begin(href);
        router.push(href);
      }
      router.refresh();
    } catch {
      setRemoveError("Couldn't remove this project.");
    } finally {
      setRemoving(false);
    }
  }

  return (
    <div className="relative min-h-screen bg-[linear-gradient(165deg,#F7FAFC_0%,#E6EDF2_42%,#D5E2EB_100%)]">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-[260px] -left-[180px] size-[720px] rounded-full bg-[radial-gradient(circle,#FFFFFFB3_0%,transparent_70%)]" />
        <div className="absolute top-[120px] -right-[120px] size-[560px] rounded-full bg-[radial-gradient(circle,#0B1F3314_0%,transparent_70%)]" />
        <div className="absolute -bottom-[160px] left-[38%] size-[420px] rounded-full bg-[radial-gradient(circle,#1F7A4D12_0%,transparent_72%)]" />
      </div>

      <div className="relative flex min-h-screen">
        {railOpen ? (
          <aside className="sticky top-0 flex h-screen w-[260px] shrink-0 flex-col gap-7 bg-navy/96 px-[18px] py-6 text-foam">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2.5">
                <span className="size-2.5 rounded-full bg-foam" />
                <span className="text-[12px] leading-4 font-semibold tracking-[0.08em] text-mist uppercase">
                  Projects
                </span>
              </span>
              <button
                type="button"
                onClick={() => setRailOpen(false)}
                aria-label="Collapse projects"
                className="flex size-7 items-center justify-center border border-mist/35 text-[14px] leading-[18px] text-foam"
              >
                ‹
              </button>
            </div>

            <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto">
              {projects.map((project) => (
                <ProjectRow
                  key={project.visualAssetOverviewId}
                  project={project}
                  active={project.visualAssetOverviewId === activeId}
                  href={inventoryHref(project.visualAssetOverviewId, view, { type, status, sort, usage })}
                  onRemove={() => askToRemove(project)}
                />
              ))}
              <button
                type="button"
                onClick={() => setAdding(true)}
                className="mt-1 inline-flex items-center gap-2 border border-dashed border-mist/45 px-3 py-3 text-left"
              >
                <span className="text-[16px] leading-5 font-medium text-foam">+</span>
                <span className="text-[13px] leading-4 font-medium text-foam">Add project</span>
              </button>
            </div>

            <p className="font-mono text-[11px] leading-[14px] text-mist/55">
              {projectCountLabel(projects.length)}
            </p>
          </aside>
        ) : (
          <aside className="sticky top-0 flex h-screen w-14 shrink-0 flex-col items-center gap-5 bg-navy/96 py-5">
            <button
              type="button"
              onClick={() => setRailOpen(true)}
              aria-label="Expand projects"
              className="flex size-7 items-center justify-center border border-mist/35 text-[14px] leading-[18px] text-foam"
            >
              ›
            </button>
            <div className="flex flex-col items-center gap-2.5">
              {projects.map((project) => (
                <Link
                  key={project.visualAssetOverviewId}
                  href={inventoryHref(project.visualAssetOverviewId, view, { type, status, sort, usage })}
                  aria-label={project.visualAssetOverviewName}
                  aria-current={project.visualAssetOverviewId === activeId ? "page" : undefined}
                  className={`size-2.5 rounded-full ${
                    project.visualAssetOverviewId === activeId ? "bg-foam" : "bg-mist/35"
                  }`}
                />
              ))}
            </div>
          </aside>
        )}

        <div className="dashboard-main relative min-w-0 flex-1" aria-busy={pending}>
          {children}
          <NavigationSpinner />
        </div>
      </div>

      {adding ? (
        <div className="fixed inset-0 z-30 flex items-center justify-center p-6 [contain:layout]">
          <button
            type="button"
            aria-label="Close add project"
            className="absolute inset-0 cursor-default bg-navy/48 transform-gpu"
            onClick={() => setAdding(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-project-title"
            className="relative z-10 w-full max-w-[660px] transform-gpu"
          >
            <ScanForm onCancel={() => setAdding(false)} />
          </div>
        </div>
      ) : null}

      {pendingRemove ? (
        <RemoveProjectDialog
          name={pendingRemove.visualAssetOverviewName}
          pending={removing}
          error={removeError}
          onCancel={() => {
            if (removing) return;
            setPendingRemove(null);
          }}
          onConfirm={() => void confirmRemove()}
        />
      ) : null}
    </div>
  );
}

function ProjectRow({
  project,
  active,
  href,
  onRemove,
}: {
  project: ProjectSummary;
  active: boolean;
  href: string;
  onRemove: () => void;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const savingRef = useRef(false);
  const cancelRef = useRef(false);
  const closedRef = useRef(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(project.visualAssetOverviewName);
  const [displayName, setDisplayName] = useState(project.visualAssetOverviewName);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDisplayName(project.visualAssetOverviewName);
  }, [project.visualAssetOverviewName]);

  useEffect(() => {
    if (!editing) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [editing]);

  function beginEdit() {
    cancelRef.current = false;
    closedRef.current = false;
    setDraft(displayName);
    setError(null);
    setEditing(true);
  }

  function closeEdit() {
    closedRef.current = true;
    setEditing(false);
  }

  function cancelEdit() {
    cancelRef.current = true;
    setDraft(displayName);
    setError(null);
    closeEdit();
  }

  async function commit() {
    if (savingRef.current) return;
    const next = draft.trim();
    if (!next) {
      setError("Enter a project name.");
      inputRef.current?.focus();
      return;
    }
    if (next === displayName) {
      setError(null);
      closeEdit();
      return;
    }

    savingRef.current = true;
    setError(null);
    try {
      const response = await fetch(`/api/projects/${project.visualAssetOverviewId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ visualAssetOverviewName: next }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        visualAssetOverviewName?: string;
      };
      if (!response.ok || !payload.visualAssetOverviewName) {
        setError(payload.error ?? "Couldn't rename this project.");
        inputRef.current?.focus();
        return;
      }
      setDisplayName(payload.visualAssetOverviewName);
      closeEdit();
      router.refresh();
    } catch {
      setError("Couldn't rename this project.");
      inputRef.current?.focus();
    } finally {
      savingRef.current = false;
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void commit();
  }

  function onBlur() {
    if (cancelRef.current || closedRef.current) {
      cancelRef.current = false;
      return;
    }
    void commit();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    cancelEdit();
  }

  return (
    <div
      className={`group relative border-l-[3px] ${
        active ? "border-foam bg-foam/12" : "border-transparent hover:bg-foam/6"
      }`}
    >
      {editing ? (
        <form onSubmit={onSubmit} className="flex flex-col gap-2 px-3 py-3.5">
          <input
            ref={inputRef}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={onBlur}
            onKeyDown={onKeyDown}
            aria-label={`Project name for ${displayName}`}
            aria-invalid={error ? true : undefined}
            maxLength={120}
            spellCheck={false}
            className="w-full border-0 border-b border-foam/80 bg-transparent p-0 text-[14px] leading-[18px] font-semibold text-foam outline-none"
          />
          {error ? (
            <span className="text-[11px] leading-[14px] text-mark-red">{error}</span>
          ) : null}
          <StatusCounts project={project} active={active} />
        </form>
      ) : (
        <Link
          href={href}
          aria-current={active ? "page" : undefined}
          className="flex flex-col gap-2 px-3 py-3.5"
        >
          <span
            className={`truncate text-[14px] leading-[18px] ${
              active
                ? "pr-12 font-semibold text-foam"
                : "font-medium text-mist group-hover:pr-12 group-focus-within:pr-12"
            }`}
          >
            {displayName}
          </span>
          <StatusCounts project={project} active={active} />
        </Link>
      )}
      {editing ? null : (
        <span
          className={`absolute top-2 right-1.5 flex items-center gap-0.5 ${
            active
              ? ""
              : "pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100"
          }`}
        >
          <ProjectIconButton label={`Edit ${displayName}`} onClick={beginEdit}>
            <PencilIcon />
          </ProjectIconButton>
          <ProjectIconButton label={`Remove ${displayName}`} destructive onClick={onRemove}>
            <TrashIcon />
          </ProjectIconButton>
        </span>
      )}
    </div>
  );
}

function RemoveProjectDialog({
  name,
  pending,
  error,
  onCancel,
  onConfirm,
}: {
  name: string;
  pending: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") onCancel();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-6 [contain:layout]">
      <button
        type="button"
        aria-label="Cancel remove project"
        className="absolute inset-0 cursor-default bg-navy/48 transform-gpu"
        onClick={onCancel}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="remove-project-title"
        className="relative z-10 w-full max-w-[480px] bg-foam text-navy transform-gpu"
      >
        <div className="flex flex-col gap-2 px-8 pt-7">
          <p className="text-[12px] leading-4 font-semibold tracking-[0.08em] text-ink uppercase">
            Projects
          </p>
          <h2
            id="remove-project-title"
            className="text-[32px] leading-9 font-bold tracking-[-0.03em]"
          >
            Remove project
          </h2>
          <p className="text-[14px] leading-[22px] text-ink">
            Remove <span className="font-semibold text-navy">{name}</span> from the dashboard and
            delete its inventory file. The scanned folder or site is left in place.
          </p>
        </div>
        {error ? (
          <p className="px-8 pt-4 text-[13px] leading-5 text-mark-red" role="alert">
            {error}
          </p>
        ) : null}
        <div className="flex items-center justify-end gap-3 px-8 py-7">
          <button
            type="button"
            onClick={onCancel}
            autoFocus
            disabled={pending}
            className="cursor-pointer border border-mist px-[18px] py-3 text-[14px] leading-[18px] font-medium text-navy disabled:cursor-default disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={pending}
            className="cursor-pointer bg-mark-red px-5 py-3 text-[14px] leading-[18px] font-medium text-foam disabled:cursor-default disabled:opacity-60"
          >
            {pending ? "Removing…" : "Remove"}
          </button>
        </div>
      </div>
    </div>
  );
}

function StatusCounts({ project, active }: { project: ProjectSummary; active: boolean }) {
  return (
    <span className="inline-flex items-center gap-2">
      <Dot color="#C23B2A" />
      <Dot color="#C99212" />
      <Dot color="#1F7A4D" />
      <span
        className={`font-mono text-[11px] leading-[14px] whitespace-nowrap ${
          active ? "text-mist" : "text-mist/70"
        }`}
      >
        {project.counts.red} · {project.counts.yellow} · {project.counts.green}
      </span>
    </span>
  );
}

function ProjectIconButton({
  label,
  destructive = false,
  onClick,
  children,
}: {
  label: string;
  destructive?: boolean;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`flex size-6 cursor-pointer items-center justify-center text-mist ${
        destructive ? "hover:text-mark-red" : "hover:text-foam"
      }`}
    >
      {children}
    </button>
  );
}

function PencilIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path
        d="M8.2 2.4 11.6 5.8 4.7 12.7H1.3V9.3L8.2 2.4Z"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="miter"
      />
      <path d="M6.7 3.9 10.1 7.3" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path d="M2.2 3.6H11.8" stroke="currentColor" strokeWidth="1.2" />
      <path d="M5.2 3.6V2.2H8.8V3.6" stroke="currentColor" strokeWidth="1.2" />
      <path
        d="M3.2 3.6 3.8 12H10.2L10.8 3.6"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="miter"
      />
      <path d="M5.6 5.8V9.8M8.4 5.8V9.8" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

function Dot({ color }: { color: string }) {
  return (
    <span
      className="size-1.5 shrink-0 rounded-full"
      style={{ backgroundColor: color }}
      aria-hidden="true"
    />
  );
}

function projectCountLabel(count: number): string {
  if (count === 0) return "No Webflow projects";
  if (count === 1) return "1 Webflow project";
  return `${count} Webflow projects`;
}
