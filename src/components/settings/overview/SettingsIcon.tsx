const accent = 'var(--accent)';

const icons = {
  daily: (
    <>
      <rect x="3" y="4.8" width="18" height="16" rx="4" />
      <path d="M7.7 2.8v4m8.6-4v4M3.4 9.4h17.2" />
      <path stroke={accent} strokeWidth="2" d="m8.6 14.7 2.25 2.2 4.5-4.45" />
    </>
  ),
  pace: (
    <>
      <path d="M3.2 6.5v4.3h4.3M3.5 10.3A8.7 8.7 0 1 1 4 15.6" />
      <path stroke={accent} d="M12 7.5v4.8l3.1 1.9" />
    </>
  ),
  speak: (
    <>
      <path d="M3 10.5c0-1.3.6-2 1.85-2h2.57l4-3.32c.92-.75 1.83-.35 1.83.85v11.94c0 1.2-.91 1.6-1.83.85l-4-3.32H4.85C3.6 15.5 3 14.8 3 13.5z" />
      <path stroke={accent} d="M16.8 8.8a5.05 5.05 0 0 1 0 6.4M19.35 6.2a8.95 8.95 0 0 1 0 11.6" />
    </>
  ),
  reminder: (
    <>
      <path d="M4.93 17.3c-1.4 0-1.97-1.22-1.1-2.4C5.25 13 5.75 11.8 5.75 9.1a6.25 6.25 0 0 1 12.5 0c0 2.7.5 3.9 1.92 5.8.87 1.18.3 2.4-1.1 2.4z" />
      <path stroke={accent} strokeWidth="2" d="M9.58 20.1a3.23 3.23 0 0 0 4.84 0" />
    </>
  ),
  time: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path stroke={accent} d="M12 7v5l3 2" />
    </>
  ),
  appearance: (
    <>
      <path d="M10.6 3.15a3.6 3.6 0 0 1 2.8 0l7.25 3.5c1 .49 1 1.6 0 2.08l-7.25 3.5a3.6 3.6 0 0 1-2.8 0l-7.25-3.5c-1-.49-1-1.59 0-2.08z" />
      <path stroke={accent} d="m2.8 12 7.8 3.8a3.6 3.6 0 0 0 2.8 0l7.8-3.8" />
      <path d="m2.8 16.3 7.8 3.8a3.6 3.6 0 0 0 2.8 0l7.8-3.8" />
    </>
  ),
  ai: (
    <>
      <path d="M10 4.6c1.12 5.3 2.38 6.77 7.4 8-5.02 1.23-6.28 2.7-7.4 8-1.12-5.3-2.38-6.77-7.4-8 5.02-1.23 6.28-2.7 7.4-8Z" />
      <path stroke={accent} strokeWidth=".75" fill={accent} d="M18.1 1.6c.73 3.12 1.5 3.88 4.6 4.6-3.1.72-3.87 1.48-4.6 4.6-.73-3.12-1.5-3.88-4.6-4.6 3.1-.72 3.87-1.48 4.6-4.6Z" />
    </>
  ),
  shortcuts: (
    <>
      <rect x="1.75" y="5" width="20.5" height="14" rx="3.55" />
      <path d="M5.4 9h.04m3.26 0h.04M12 9h.04m3.26 0h.04M18.6 9h.04M5.4 12h.04m3.26 0h.04M12 12h.04m3.26 0h.04m3.26 0h.04" />
      <path stroke={accent} d="M8.35 15.4h7.3" />
    </>
  ),
  sync: (
    <>
      <path d="M7 19.2h9.85a5.1 5.1 0 0 0 .79-10.15A6.72 6.72 0 0 0 4.5 10.2a4.73 4.73 0 0 0 2.5 9Z" />
      <path stroke={accent} d="m9 12.7 2.1 2.1 4-4.2" />
    </>
  ),
  about: (
    <>
      <circle cx="12" cy="12" r="9.05" />
      <circle stroke="none" fill={accent} cx="12" cy="7.94" r="1.15" />
      <path stroke={accent} strokeWidth="2" d="M11 11.35h1.25v5.08" />
    </>
  ),
};

export function SettingsIcon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-[21px] shrink-0 text-[var(--text-secondary)]"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {icons[name]}
    </svg>
  );
}
