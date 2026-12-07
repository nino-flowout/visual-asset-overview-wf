"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { inventoryNavigationKey, navigationKeyFromHref } from "@/lib/navigation-pending";

const MIN_VISIBLE_MS = 420;
const PENDING_TIMEOUT_MS = 60_000;

const BeginNavigationContext = createContext<(href: string) => void>(() => {});
const NavigationPendingContext = createContext(false);

export function useBeginNavigation(): (href: string) => void {
  return useContext(BeginNavigationContext);
}

export function useNavigationPending(): boolean {
  return useContext(NavigationPendingContext);
}

export function NavigationPendingProvider({
  navigationKey,
  children,
}: {
  navigationKey: string;
  children: React.ReactNode;
}) {
  const [pending, setPending] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const targetRef = useRef<string | null>(null);
  const startedAtRef = useRef(0);
  const keyRef = useRef(navigationKey);
  keyRef.current = navigationKey;

  const begin = useCallback((href: string) => {
    const nextKey = navigationKeyFromHref(href);
    if (nextKey === keyRef.current) return;
    targetRef.current = nextKey;
    startedAtRef.current = performance.now();
    setPending(true);
    setAttempt((value) => value + 1);
  }, []);

  useEffect(() => {
    if (!targetRef.current || targetRef.current !== navigationKey) return;
    const key = navigationKey;
    const wait = Math.max(0, MIN_VISIBLE_MS - (performance.now() - startedAtRef.current));
    const timer = window.setTimeout(() => {
      if (targetRef.current !== key) return;
      targetRef.current = null;
      setPending(false);
    }, wait);
    return () => window.clearTimeout(timer);
  }, [navigationKey]);

  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => {
      targetRef.current = null;
      setPending(false);
    }, PENDING_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [pending, attempt]);

  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest("a");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;
      let url: URL;
      try {
        url = new URL(anchor.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin || url.pathname !== "/") return;
      begin(anchor.href);
    }

    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [begin]);

  return (
    <BeginNavigationContext.Provider value={begin}>
      <NavigationPendingContext.Provider value={pending}>
        {children}
      </NavigationPendingContext.Provider>
    </BeginNavigationContext.Provider>
  );
}

export function NavigationSpinner() {
  const pending = useNavigationPending();
  if (!pending) return null;

  return (
    <div className="nav-veil" role="status" aria-live="polite">
      <div className="sticky top-0 flex h-dvh items-center justify-center">
        <div className="flex flex-col items-center gap-3.5 border border-mist bg-foam px-8 py-7">
          <span className="relative block size-11" aria-hidden="true">
            <svg className="absolute inset-0" viewBox="0 0 44 44" fill="none">
              <circle cx="22" cy="22" r="18" stroke="#C5D3DE" strokeWidth="2" />
            </svg>
            <svg className="nav-spinner absolute inset-0" viewBox="0 0 44 44" fill="none">
              <path d="M22 4a18 18 0 1 1-14.2 7.2" stroke="#0B1F33" strokeWidth="2" />
            </svg>
          </span>
          <span className="text-[12px] leading-4 font-medium tracking-[0.08em] text-navy uppercase">
            Loading
          </span>
        </div>
      </div>
    </div>
  );
}

export { inventoryNavigationKey };
