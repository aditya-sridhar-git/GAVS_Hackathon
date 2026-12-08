import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth-shell";
import { PorterSignup } from "@/components/porter-signup";
import { currentPorter, currentShop } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function PorterSignupPage() {
  if (await currentPorter()) redirect("/porter");
  const shop = await currentShop();
  if (shop && !shop.is_demo) redirect("/dashboard");
  return (
    <AuthShell
      title="Deliver for shops"
      subtitle="Nearby kirana shops book you to carry goods between them, and pay your fee by UPI"
      footer={
        <>
          Already have an account?{" "}
          <Link href="/login" className="font-medium text-brand">
            Log in
          </Link>
        </>
      }
    >
      <PorterSignup />
    </AuthShell>
  );
}
