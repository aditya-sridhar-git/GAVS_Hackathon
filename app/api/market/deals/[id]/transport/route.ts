import { after } from "next/server";
import { z } from "zod";
import { getStore } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { notifyTransport } from "@/lib/market-notify";
import { shopOr401 } from "@/lib/session";
import { bookTransport, cancelTransport, transportFor } from "@/lib/transport";

type Ctx = { params: Promise<{ id: string }> };

/** Route, load weight, a fare for each vehicle, and the booking with its trip status. */
export async function GET(_req: Request, { params }: Ctx) {
  const s = await shopOr401();
  if ("error" in s) return s.error;
  try {
    return Response.json(await transportFor(getStore(), s.shop.id, (await params).id));
  } catch (e) {
    return errorResponse(e);
  }
}

const Book = z.object({
  vehicle: z.enum(["two_wheeler", "three_wheeler", "tata_ace", "pickup_8ft", "truck_14ft"]),
  loading_help: z.boolean().default(false),
  /** The total the owner saw; booking is refused if the fare has changed since. */
  expected_total: z.number().nonnegative().max(1_000_000),
  /** Book this registered porter (paid by UPI) instead of the delivery provider. */
  porter_id: z.string().max(64).optional(),
});

/** Books a vehicle for an accepted deal at the quoted, locked fare. */
export async function POST(req: Request, { params }: Ctx) {
  const s = await shopOr401();
  if ("error" in s) return s.error;
  try {
    const store = getStore();
    const id = (await params).id;
    const booking = await bookTransport(store, s.shop.id, id, Book.parse(await req.json()));
    after(async () => {
      const deal = await store.getDeal(id);
      if (deal) await notifyTransport(store, deal, booking, "booked");
    });
    return Response.json({ booking });
  } catch (e) {
    return errorResponse(e);
  }
}

/** Cancels the booking before pickup. */
export async function DELETE(_req: Request, { params }: Ctx) {
  const s = await shopOr401();
  if ("error" in s) return s.error;
  try {
    const store = getStore();
    const id = (await params).id;
    const booking = await cancelTransport(store, s.shop.id, id);
    after(async () => {
      const deal = await store.getDeal(id);
      if (deal) await notifyTransport(store, deal, booking, "cancelled");
    });
    return Response.json({ booking });
  } catch (e) {
    return errorResponse(e);
  }
}
