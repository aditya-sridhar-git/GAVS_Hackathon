import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { verifyPassword } from "@/lib/auth";
import { MemoryStore } from "@/lib/db/memory";
import { porterOptions, registerPorter, type PorterSignup } from "@/lib/porters";
import { fareFor, vehicleOf } from "@/lib/transport";
import { generateSeed } from "@/lib/seed";
import { setPorterUpi } from "@/lib/upi-settings";

// Placeholder UPI IDs on the made-up "demoupi" handle only.
const NOW = new Date("2026-11-18T06:00:00Z");
let store: MemoryStore;

beforeEach(async () => {
  store = new MemoryStore();
  await store.resetDemo(generateSeed(NOW));
});

const input = {
  username: "ravi_auto",
  password: "long enough pw",
  name: "Ravi Kumar",
  phone: "98450 12345",
  vehicle: "three_wheeler" as const,
  vehicle_number: "ka 01 ab 1234",
  pincode: "560034",
  lat: 12.9352,
  lng: 77.6245,
  service_radius_km: 5,
  upi: "Ravi.Porter@demoupi",
};

describe("registering a porter", () => {
  it("creates an active porter in that PIN code, with a login of its own", async () => {
    const { porter, user } = await registerPorter(store, input, NOW);
    expect(porter).toMatchObject({
      name: "Ravi Kumar",
      phone: "+919845012345",
      vehicle: "three_wheeler",
      vehicle_number: "KA01AB1234",
      pincode: "560034",
      cluster_id: "pin-560034",
      upi_id: "ravi.porter@demoupi",
      active: true,
    });
    expect((await store.getPorter(porter.id))!.active).toBe(true);
    expect(user).toMatchObject({ username: "ravi_auto", shop_id: null, porter_id: porter.id });
    expect(await verifyPassword("long enough pw", (await store.findUserByUsername("ravi_auto"))!.password_hash)).toBe(true);
  });

  it("leaves the UPI ID empty when none is given", async () => {
    const { porter } = await registerPorter(store, { ...input, upi: "" }, NOW);
    expect(porter.upi_id).toBeNull();
  });

  it("refuses bad details with a message the porter can act on", async () => {
    await expect(registerPorter(store, { ...input, username: "A" }, NOW)).rejects.toThrow(/Username/);
    await expect(registerPorter(store, { ...input, password: "short" }, NOW)).rejects.toThrow(/at least 8/);
    await expect(registerPorter(store, { ...input, pincode: "05603" }, NOW)).rejects.toThrow(/PIN code/);
    await expect(registerPorter(store, { ...input, phone: "12345" }, NOW)).rejects.toThrow(/mobile number/);
    await expect(registerPorter(store, { ...input, vehicle: "rocket" as never }, NOW)).rejects.toThrow(/vehicle/);
    await expect(registerPorter(store, { ...input, upi: "not-an-id" }, NOW)).rejects.toThrow(/UPI ID/);
    await expect(registerPorter(store, { ...input, service_radius_km: 500 }, NOW)).rejects.toThrow(/distance/);
    expect(await store.listPorters()).toHaveLength(0);
  });

  it("refuses a username a shop or another porter already has", async () => {
    await registerPorter(store, input, NOW);
    await expect(registerPorter(store, { ...input, name: "Someone else" }, NOW)).rejects.toThrow(/taken/);
    await store.createUser({ id: "u-shop", username: "shop_owner", password_hash: "x", shop_id: "shop-sharma", created_at: NOW.toISOString() });
    await expect(registerPorter(store, { ...input, username: "shop_owner" }, NOW)).rejects.toThrow(/taken/);
    expect(await store.listPorters()).toHaveLength(1);
  });

  it("leaves no bookable porter behind if the login can't be saved", async () => {
    store.createUser = async () => {
      throw new Error("duplicate key value violates unique constraint");
    };
    await expect(registerPorter(store, input, NOW)).rejects.toThrow(/taken/);
    expect((await store.listPorters()).filter((p) => p.active)).toHaveLength(0);
  });
});

describe("porters a shop can book", () => {
  const near = { lat: 12.9352, lng: 77.6245 }; // ~0.6 km from Sharma
  const far = { lat: 13.1, lng: 77.6 }; // ~18 km away
  async function porter(username: string, extra: Partial<PorterSignup>) {
    return (await registerPorter(store, { ...input, username, ...extra }, NOW)).porter;
  }

  it("are active, serve the seller's area and have a vehicle that carries the load", async () => {
    const ok = await porter("near_auto", { ...near, pincode: "560001", service_radius_km: 5 });
    await porter("far_auto", { ...far, pincode: "560001", service_radius_km: 5 });
    const samePin = await porter("pin_auto", { lat: null, lng: null, pincode: "560095" });
    await porter("other_pin", { lat: null, lng: null, pincode: "560001" });
    await porter("bike_near", { ...near, vehicle: "two_wheeler", pincode: "560095" });
    const paused = await porter("paused_auto", { ...near, pincode: "560095" });
    await store.updatePorter(paused.id, { active: false });

    const seller = (await store.getShop("shop-sharma"))!;
    const options = await porterOptions(store, seller, 60, 1.2);
    expect(options.map((o) => o.porter_id).sort()).toEqual([ok.id, samePin.id].sort());
  });

  it("price the trip like the vehicle list, and don't reveal phone or UPI ID", async () => {
    await porter("near_auto", { ...near, service_radius_km: 5 });
    const seller = (await store.getShop("shop-sharma"))!;
    const [o] = await porterOptions(store, seller, 60, 1.2);
    expect(o.fare).toEqual(fareFor(vehicleOf("three_wheeler"), 1.2, false));
    expect(o).toMatchObject({ name: "Ravi Kumar", vehicle: "three_wheeler" });
    // Not shown until the porter is booked.
    expect(o).not.toHaveProperty("vehicle_number");
    expect(JSON.stringify(o)).not.toMatch(/demoupi|98450/);
  });
});

describe("a porter's UPI ID", () => {
  it("is changed by the porter's own login with the password, and kept in the audit", async () => {
    const { porter, user } = await registerPorter(store, input, NOW);
    const later = new Date(NOW.getTime() + 60_000);
    expect(await setPorterUpi(store, porter.id, user.id, { upi: "Ravi.New@demoupi", password: "long enough pw" }, later)).toBe("ravi.new@demoupi");
    expect((await store.getPorter(porter.id))).toMatchObject({ upi_id: "ravi.new@demoupi", upi_updated_at: later.toISOString() });
    expect(await store.listUpiChanges("porter", porter.id)).toEqual([expect.objectContaining({ old_upi: "ravi.porter@demoupi", new_upi: "ravi.new@demoupi", user_id: user.id })]);
  });

  it("can't be changed by anyone else, or with a wrong password or a bad ID", async () => {
    const { porter, user } = await registerPorter(store, input, NOW);
    const second = await registerPorter(store, { ...input, username: "suresh_auto" }, NOW);
    await expect(setPorterUpi(store, porter.id, second.user.id, { upi: "x.y@demoupi", password: "long enough pw" }, NOW)).rejects.toMatchObject({ code: "not_allowed" });
    await expect(setPorterUpi(store, porter.id, null, { upi: "x.y@demoupi", password: "long enough pw" }, NOW)).rejects.toMatchObject({ code: "not_allowed" });
    await expect(setPorterUpi(store, porter.id, user.id, { upi: "x.y@demoupi", password: "wrong one" }, NOW)).rejects.toThrow(/password/);
    await expect(setPorterUpi(store, porter.id, user.id, { upi: "nope", password: "long enough pw" }, NOW)).rejects.toMatchObject({ code: "invalid_item" });
    expect((await store.getPorter(porter.id))!.upi_id).toBe("ravi.porter@demoupi");
  });
});
