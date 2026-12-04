import { cn } from "@/lib/util";

/**
 * Formerly a pointer-tracking 3D tilt. Retired: cards are seen many times a
 * day, and decorative hover motion on them makes the app feel slower, not
 * richer. Kept as a plain wrapper so existing call sites keep working.
 */
export function Tilt({ children, className, style }: { children: React.ReactNode; className?: string; max?: number; style?: React.CSSProperties }) {
  return (
    <div className={cn("relative", className)} style={style}>
      {children}
    </div>
  );
}
