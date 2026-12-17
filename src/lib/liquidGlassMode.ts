import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'ebbinghaus-liquid-glass';

function readInitial(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
    if (raw === '1' || raw === 'true') return true;
  } catch {
    // ignore storage errors
  }
  return true;
}

let enabled = readInitial();
const listeners = new Set<() => void>();

function applyDomClass(next: boolean) {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('no-liquid-glass', !next);
}

applyDomClass(enabled);

export function isLiquidGlassEnabled(): boolean {
  return enabled;
}

export function setLiquidGlassEnabled(next: boolean): void {
  const normalized = Boolean(next);
  applyDomClass(normalized);
  try {
    window.localStorage.setItem(STORAGE_KEY, normalized ? '1' : '0');
  } catch {
    // ignore storage errors
  }
  if (enabled === normalized) return;
  enabled = normalized;
  listeners.forEach((fn) => fn());
}

export function subscribeLiquidGlass(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useLiquidGlassEnabled(): boolean {
  return useSyncExternalStore(
    subscribeLiquidGlass,
    isLiquidGlassEnabled,
    () => true
  );
}
