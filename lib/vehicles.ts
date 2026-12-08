import type { VehicleType } from "./types";

/** Vehicle names for forms (safe to import in the browser). */
export const VEHICLE_LABELS: Record<VehicleType, string> = {
  two_wheeler: "Bike (up to 20 kg)",
  three_wheeler: "3-wheeler (up to 500 kg)",
  tata_ace: "Tata Ace (up to 750 kg)",
  pickup_8ft: "Pickup 8 ft (up to 1,250 kg)",
  truck_14ft: "Truck 14 ft (up to 2,500 kg)",
};
