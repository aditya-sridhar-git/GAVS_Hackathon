import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth-shell";
import { LoginForm } from "@/components/login-form";
import { currentPorter, currentShop } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  // Only a real login skips this page; a demo visitor still needs to reach the form.
  if (await currentPorter()) redirect("/porter");
  const shop = await currentShop();
  if (shop && !shop.is_demo) redirect("/dashboard");
  return (
    <AuthShell
      title="Welcome back"
      subtitle="Log in to your shop"
      footer={
        <>
          New here?{" "}
          <Link href="/signup" className="font-medium text-brand">
            Set up your shop
          </Link>
          <span className="mx-2">·</span>
          <Link href="/#demo" className="hover:text-ink-2">
            Try a demo
          </Link>
          <span className="mx-2">·</span>
          <Link href="/signup/porter" className="hover:text-ink-2">
            Deliver for shops
          </Link>
        </>
      }
    >
      <LoginForm />
    </AuthShell>
  );
}
