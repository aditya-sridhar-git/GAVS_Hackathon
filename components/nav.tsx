"use client";

import { Camera, ClipboardList, Home, MessageCircle, Package } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/util";

export function BottomNav({ labels, pending }: { labels: Record<"home" | "scan" | "stock" | "orders" | "chat", string>; pending: number }) {
  const path = usePathname();
  const items = [
    { href: "/dashboard", label: labels.home, icon: Home },
    { href: "/inventory", label: labels.stock, icon: Package },
    { href: "/scan", label: labels.scan, icon: Camera, primary: true },
    { href: "/orders", label: labels.orders, icon: ClipboardList, badge: pending },
    { href: "/chat", label: labels.chat, icon: MessageCircle },
  ];
  return (
    <nav className="fixed inset-x-0 bottom-0 z-20 px-3" style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}>
      <ul className="mx-auto grid max-w-md grid-cols-5 items-center rounded-[28px] border border-white bg-surface/90 p-1.5 shadow-[0_18px_40px_-16px_rgba(14,47,63,0.35)] backdrop-blur-xl">
        {items.map((it) => {
          const active = path.startsWith(it.href);
          if (it.primary) {
            return (
              <li key={it.href} className="flex justify-center">
                <Link href={it.href} aria-current={active ? "page" : undefined} className="btn-glow -my-5 flex h-16 w-16 flex-col items-center justify-center gap-0.5 rounded-[22px] text-[10.5px] font-semibold text-brand-ink ring-4 ring-bg transition active:scale-95">
                  <it.icon className="h-6 w-6" strokeWidth={2.2} />
                  {it.label}
                </Link>
              </li>
            );
          }
          return (
            <li key={it.href}>
              <Link
                href={it.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex flex-col items-center gap-0.5 rounded-[22px] py-2 text-[11px] font-medium transition-colors",
                  active ? "text-navy" : "text-ink-3 hover:text-ink-2",
                )}
              >
                <it.icon className={cn("h-5 w-5", active && "text-brand")} strokeWidth={active ? 2.4 : 1.9} />
                {it.label}
                <span aria-hidden className={cn("h-1 w-1 rounded-full bg-brand transition-opacity", active ? "opacity-100" : "opacity-0")} />
                {!!it.badge && (
                  <span className="absolute right-[calc(50%-18px)] top-1 grid h-4 min-w-4 place-items-center rounded-full bg-critical px-1 text-[10px] font-bold text-white" aria-label={`${it.badge} waiting`}>
                    {it.badge}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
