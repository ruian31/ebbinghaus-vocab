import type { CSSProperties, ReactNode } from 'react';
import {
  Toast,
  ToastAction,
  ToastClose,
  ToastDescription,
  ToastRegion,
  ToastTitle,
  type ToastData,
} from '@ui-sdk/react/toast';

export { createToaster, toast } from '@ui-sdk/react/toast';
export type { ToastData as AppToastData } from '@ui-sdk/react/toast';

export interface AppToasterProps {
  /** Mobile layout sits neatly below the 48px top header; desktop floats near top-center. */
  isMobile?: boolean;
  /** Maximum number of visible stacked pills (default 3). */
  maxVisible?: number;
}

/** Semantic icon badge inside the left end of the frosted capsule. */
function PillTypeIcon({ type }: { type: ToastData<ReactNode>['type'] }) {
  if (type === 'success') {
    return (
      <span
        aria-hidden="true"
        className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:bg-emerald-400/20 dark:text-emerald-300"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.6}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-[13px] w-[13px]"
        >
          <path d="M5.5 12.5l4.25 4.25L18.5 8" />
        </svg>
      </span>
    );
  }

  if (type === 'error') {
    return (
      <span
        aria-hidden="true"
        className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-rose-500/15 text-rose-600 dark:bg-rose-400/20 dark:text-rose-300"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-[12.5px] w-[12.5px]"
        >
          <path d="M16 8l-8 8M8 8l8 8" />
        </svg>
      </span>
    );
  }

  if (type === 'warning') {
    return (
      <span
        aria-hidden="true"
        className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-amber-500/16 text-amber-600 dark:bg-amber-400/20 dark:text-amber-300"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.4}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-[13px] w-[13px]"
        >
          <path d="M12 8.5v4.5M12 16.5v.01" />
        </svg>
      </span>
    );
  }

  if (type === 'info') {
    return (
      <span
        aria-hidden="true"
        className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-blue-500/14 text-blue-600 dark:bg-blue-400/20 dark:text-blue-300"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.4}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-[13px] w-[13px]"
        >
          <path d="M12 11v5M12 7.5v.01" />
        </svg>
      </span>
    );
  }

  if (type === 'loading') {
    return (
      <span
        aria-hidden="true"
        className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-blue-500/12 text-blue-600 dark:bg-blue-400/18 dark:text-blue-300"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.5}
          strokeLinecap="round"
          className="h-[13.5px] w-[13.5px] animate-spin"
        >
          <circle cx="12" cy="12" r="8.5" opacity="0.25" />
          <path d="M20.5 12a8.5 8.5 0 0 0-8.5-8.5" />
        </svg>
      </span>
    );
  }

  // Neutral default pill: subtle breathing indicator dot so the capsule stays visually balanced
  return (
    <span
      aria-hidden="true"
      className="flex h-[20px] w-[20px] shrink-0 items-center justify-center rounded-full bg-slate-900/[0.07] dark:bg-white/[0.12]"
    >
      <span className="h-[6px] w-[6px] rounded-full bg-[var(--accent)]" />
    </span>
  );
}

/**
 * Unified Frosted Dynamic Pill Toaster.
 * Combines compact content-hugging capsule geometry (iOS Dynamic Pill) with translucent
 * frosted-glass materiality, specular top highlight, and subtle semantic tint glow.
 */
export function AppToaster({ isMobile = false, maxVisible = 3 }: AppToasterProps) {
  const regionStyle = {
    top: isMobile
      ? 'calc(env(safe-area-inset-top, 0px) + 56px)'
      : 'calc(env(safe-area-inset-top, 0px) + 16px)',
  } as CSSProperties;

  return (
    <ToastRegion
      side="top"
      align="center"
      maxVisible={maxVisible}
      aria-label="通知提示"
      style={regionStyle}
      className="pointer-events-none w-[calc(100vw-2rem)] max-w-[26rem] select-none outline-none [&>[data-slot=toast-list]]:pointer-events-none [&>[data-slot=toast-list]]:relative [&>[data-slot=toast-list]]:w-full"
    >
      {(item) => {
        const hasDescription = item.description != null && item.description !== '';
        const hasAction = Boolean(item.action);
        const hasCancel = Boolean(item.cancel);

        return (
          <Toast
            data-has-desc={hasDescription ? '' : undefined}
            className={`app-toast-pill pointer-events-auto cursor-grab active:cursor-grabbing outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
              hasDescription
                ? 'rounded-[22px] py-2 pl-2.5 pr-4'
                : 'rounded-full py-[7px] pl-2 pr-3.5'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <PillTypeIcon type={item.type} />
              <div className="flex min-w-0 flex-1 flex-col">
                <ToastTitle className="text-[13px] font-semibold leading-snug tracking-[-0.006em] text-[var(--text-primary)] break-words" />
                {hasDescription && (
                  <ToastDescription className="mt-0.5 text-[12px] leading-snug text-[var(--text-secondary)] break-words" />
                )}
              </div>
              {hasAction && (
                <ToastAction className="ml-0.5 inline-flex h-7 shrink-0 cursor-pointer items-center justify-center rounded-full bg-slate-900/[0.08] px-2.5 text-[12px] font-semibold text-[var(--text-primary)] transition-[background-color,transform] duration-150 hover:bg-slate-900/[0.13] active:scale-[0.96] dark:bg-white/[0.14] dark:hover:bg-white/[0.2] whitespace-nowrap" />
              )}
              {hasCancel && item.cancel && (
                <ToastClose
                  action={item.cancel.onCancel}
                  className="inline-flex h-7 shrink-0 cursor-pointer items-center justify-center rounded-full px-2 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] active:scale-[0.96] whitespace-nowrap"
                >
                  {item.cancel.label}
                </ToastClose>
              )}
            </div>
          </Toast>
        );
      }}
    </ToastRegion>
  );
}

export default AppToaster;
