import Link from "next/link";

/** Shared frame for login / sign-up: logo, glow, centred card. */
export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col px-4 py-6">
      <Link href="/" className="flex items-center gap-2.5">
        <span className="grid h-9 w-9 place-items-center rounded-md bg-ink font-display text-sm text-[var(--brand)]">DS</span>
        <span className="font-display text-lg font-black uppercase tracking-tight">
          Dukaan <span className="border-2 border-ink bg-brand px-1">Saathi</span>
        </span>
      </Link>
      <div className="flex flex-1 flex-col justify-center py-10">
        <h1 className="rise text-4xl">{title}</h1>
        {subtitle && (
          <p className="rise mt-2 font-mono text-sm text-ink-2" style={{ ["--d" as string]: "40ms" }}>
            {subtitle}
          </p>
        )}
        <div className="rise mt-8" style={{ ["--d" as string]: "80ms" }}>
          {children}
        </div>
        {footer && <div className="mt-6 text-center text-sm text-ink-3">{footer}</div>}
      </div>
      <Link href="/privacy" className="mono text-center text-[11px] text-ink-3 underline underline-offset-2">
        Privacy notice
      </Link>
    </main>
  );
}
