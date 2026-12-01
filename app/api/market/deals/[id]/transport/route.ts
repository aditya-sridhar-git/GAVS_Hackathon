import { z } from "zod";
import { getStore } from "@/lib/db";
import { errorResponse } from "@/lib/http";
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
});

/** Books a vehicle for an accepted deal at the quoted, locked fare. */
export async function POST(req: Request, { params }: Ctx) {
  const s = await shopOr401();
  if ("error" in s) return s.error;
  try {
    const booking = await bookTransport(getStore(), s.shop.id, (await params).id, Book.parse(await req.json()));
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
    return Response.json({ booking: await cancelTransport(getStore(), s.shop.id, (await params).id) });
  } catch (e) {
    return errorResponse(e);
  }
}
