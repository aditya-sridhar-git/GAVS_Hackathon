import Link from "next/link";
import { PorterLogout } from "@/components/porter-jobs";
import { requirePorter } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function PorterLayout({ children }: { children: React.ReactNode }) {
  const porter = await requirePorter();
  return (
    <div className="min-h-dvh pb-16">
      <header className="sticky top-0 z-10 border-b-2 border-ink bg-bg" style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <div className="mx-auto flex max-w-2xl items-center gap-3 px-4 py-3">
          <Link href="/porter" className="min-w-0">
            <span className="block truncate text-[15px] font-bold leading-tight">{porter.name}</span>
            <span className="mono block truncate text-[10px] leading-tight text-ink-3">
              Porter · {porter.vehicle_number} · PIN {porter.pincode}
            </span>
          </Link>
          <div className="ml-auto">
            <PorterLogout />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-2xl space-y-4 px-4 py-4">{children}</main>
    </div>
  );
}
