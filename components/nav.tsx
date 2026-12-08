"use client";

import { Camera, ClipboardList, Home, MessageCircle, Package } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/util";

/**
 * Tab bar. Used hundreds of times a day, so switching tabs is instant: no
 * sliding indicator, only press feedback on the finger-down.
 */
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
      <ul className="dock mx-auto grid max-w-md grid-cols-5 items-center gap-1 rounded-md p-1.5">
        {items.map((it) => {
          const active = path.startsWith(it.href);
          if (it.primary) {
            return (
              <li key={it.href} className="flex justify-center">
                <Link
                  href={it.href}
                  aria-current={active ? "page" : undefined}
                  className="btn-glow mono flex h-[52px] w-[60px] flex-col items-center justify-center gap-0.5 rounded-md text-[9.5px] font-bold text-brand-ink transition-transform"
                >
                  <it.icon className="h-5 w-5" strokeWidth={2.2} />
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
                  "mono relative flex flex-col items-center gap-1 rounded-md border-2 py-1.5 text-[9.5px] font-bold transition-[color,background-color,transform] active:translate-x-[2px] active:translate-y-[2px]",
                  active ? "border-ink bg-ink text-white" : "border-transparent text-ink-2 hover:border-ink hover:text-ink",
                )}
              >
                <it.icon className={cn("h-5 w-5", active && "text-[var(--brand)]")} strokeWidth={2.2} />
                <span className="max-w-full truncate px-1">{it.label}</span>
                {!!it.badge && (
                  <span
                    className="tabular absolute right-[calc(50%-20px)] top-1 grid h-4 min-w-4 place-items-center border-2 border-ink bg-critical px-1 text-[10px] font-bold text-white"
                    aria-label={`${it.badge} waiting`}
                  >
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
