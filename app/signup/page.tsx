import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth-shell";
import { SignupWizard } from "@/components/signup-wizard";
import { currentShop } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function SignupPage() {
  // A logged-in owner would otherwise create a second shop and silently switch to it.
  const shop = await currentShop();
  if (shop && !shop.is_demo) redirect("/dashboard");
  return (
    <AuthShell
      title="Set up your shop"
      subtitle="Takes about a minute"
      footer={
        <>
          Already have an account?{" "}
          <Link href="/login" className="font-medium text-brand">
            Log in
          </Link>
        </>
      }
    >
      <SignupWizard />
    </AuthShell>
  );
}
