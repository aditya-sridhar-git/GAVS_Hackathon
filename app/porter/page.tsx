import { Truck } from "lucide-react";
import { DealPayments } from "@/components/deal-payments";
import { PorterJobActions } from "@/components/porter-jobs";
import { Badge, Card, Empty, SectionTitle } from "@/components/ui";
import { UpiSettings } from "@/components/upi-settings";
import { YourData } from "@/components/your-data";
import { getStore } from "@/lib/db";
import { paymentPanels } from "@/lib/payment-panels";
import { paymentsForDeal } from "@/lib/payments";
import { porterJobs } from "@/lib/porters";
import { requirePorter } from "@/lib/session";
import { recentUpiChange } from "@/lib/upi-settings";
import { inr } from "@/lib/util";

export const dynamic = "force-dynamic";

const STAGE: Record<string, string> = { assigned: "Booked · go to pickup", at_pickup: "At pickup", in_transit: "Picked up · on the way", delivered: "Delivered", cancelled: "Cancelled" };

/** A porter's jobs, the delivery fees shops owe them, and their UPI ID. */
export default async function PorterHome() {
  const porter = await requirePorter();
  const store = getStore();
  const jobs = await porterJobs(store, porter.id);
  const names = new Map((await store.listShops()).map((s) => [s.id, s.name]));
  names.set(porter.id, porter.name);
  const changed = recentUpiChange(porter);
  const fees = new Map(await Promise.all(jobs.map(async (j) => [j.deal_id, paymentPanels(j.deal_id, (await paymentsForDeal(store, { kind: "porter", id: porter.id }, j.deal_id)).payments, names)] as const)));

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Your jobs</h1>
      {changed && (
        <p className="border-2 border-ink bg-warning-soft p-3 text-sm">
          Your UPI ID was changed to <span className="font-mono font-bold break-all">{porter.upi_id}</span> on {new Date(changed).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}. If that wasn’t you, set your own ID again below now.
        </p>
      )}
      {!porter.upi_id && (
        <p className="border-2 border-ink bg-warning-soft p-3 text-sm">Add your UPI ID below so shops can pay your delivery fee. Until then they see “Payment details not added”.</p>
      )}
      {jobs.length === 0 ? (
        <Empty>No jobs yet. Shops near PIN {porter.pincode} can book you for deliveries; their bookings show up here.</Empty>
      ) : (
        jobs.map((j) => (
          <div key={j.deal_id} className="space-y-3">
            <Card>
              <SectionTitle icon={Truck} right={<Badge tone={j.stage === "delivered" ? "good" : j.status === "cancelled" ? "neutral" : "warning"}>{STAGE[j.stage] ?? j.stage}</Badge>}>
                {j.what}
              </SectionTitle>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                <dt className="text-ink-3">Pick up</dt>
                <dd>
                  <span className="font-medium">{j.pickup.name}</span> <span className="text-ink-3">{j.pickup.address}</span>
                </dd>
                <dt className="text-ink-3">Drop</dt>
                <dd>
                  <span className="font-medium">{j.drop.name}</span> <span className="text-ink-3">{j.drop.address}</span>
                </dd>
                <dt className="text-ink-3">Fee</dt>
                <dd className="tabular font-semibold">{inr(j.fare)}</dd>
              </dl>
              {j.status === "booked" && j.stage !== "delivered" && <PorterJobActions dealId={j.deal_id} stage={j.stage} />}
            </Card>
            <DealPayments dealId={j.deal_id} panels={fees.get(j.deal_id) ?? []} canCancel={false} legacy={false} lang="en" />
          </div>
        ))
      )}
      <UpiSettings name={porter.name} upiId={porter.upi_id} updatedAt={porter.upi_updated_at} locked={false} lang="en" endpoint="/api/porter/upi" />
      <YourData lang="en" isDemo={false} khata={null} />
    </>
  );
}
