"use client";

import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";

// One clock for SSR + hydration. Components that render time-relative text ("9m ago", pace, "sending within a
// minute") read Date.now() separately on the server and in the browser, so a minute boundary between the two
// renders threw "Hydration failed because the server rendered text didn't match the client" (Shib 11-25).
// The server passes its render time down; hydration reuses it, every later render uses the real clock.
const RenderNow = createContext<number | null>(null);

export function RenderNowProvider({ at, children }: { at: number; children: ReactNode }) {
  return <RenderNow.Provider value={at}>{children}</RenderNow.Provider>;
}

// Shared clock, ticked every 30s while anything reads it, so relative labels stay fresh without each render
// calling Date.now() itself.
let clock = Date.now();
const subscribe = (onTick: () => void) => {
  clock = Date.now();
  const id = setInterval(() => {
    clock = Date.now();
    onTick();
  }, 30_000);
  return () => clearInterval(id);
};

export function useNow(): number {
  const at = useContext(RenderNow);
  // Server render and hydration read the server's time; after hydration React switches to the live clock.
  return useSyncExternalStore(subscribe, () => clock, () => at ?? clock);
}
