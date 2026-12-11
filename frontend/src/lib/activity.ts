"use client";

import { useSyncExternalStore } from "react";

/** Tiny global store tracking in-flight engine requests (drives the logo's "busy" pulse). */
let pending = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const activity = {
  start() {
    pending++;
    emit();
  },
  end() {
    pending = Math.max(0, pending - 1);
    emit();
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

export function useBusy() {
  return useSyncExternalStore(
    activity.subscribe,
    () => pending > 0,
    () => false,
  );
}
