import { z } from "zod";
import { getStore } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { currentUserId, porterOr401 } from "@/lib/session";
import { setPorterUpi } from "@/lib/upi-settings";

const Body = z.object({ upi: z.string().max(120), password: z.string().max(200) });

/** Changes the logged-in porter's own UPI ID. Needs the account password again. */
export async function PATCH(req: Request) {
  const s = await porterOr401();
  if ("error" in s) return s.error;
  try {
    const { upi, password } = Body.parse(await req.json());
    return Response.json({ upi_id: await setPorterUpi(getStore(), s.porter.id, await currentUserId(), { upi, password }) });
  } catch (e) {
    return errorResponse(e);
  }
}
