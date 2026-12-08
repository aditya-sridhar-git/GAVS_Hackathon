import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { generateSeed } from "@/lib/seed";
import { normalizeUpi, parseUtr, upiUri } from "@/lib/upi";

describe("demo shops' UPI IDs", () => {
  it("are valid placeholders on the fake demoupi handle, never real ones", () => {
    const shops = generateSeed(new Date("2026-11-18T06:00:00Z")).shops;
    expect(shops.length).toBeGreaterThan(0);
    for (const s of shops) {
      expect(s.upi_id, s.id).toMatch(/@demoupi$/);
      expect(normalizeUpi(s.upi_id!)).toBe(s.upi_id);
    }
  });
});

// Every UPI ID here is a made-up placeholder on a fake "demoupi" handle.

describe("UPI ID format", () => {
  it("trims and lowercases a valid ID", () => {
    expect(normalizeUpi("  Sharma.Demo@DemoUPI ")).toBe("sharma.demo@demoupi");
    expect(normalizeUpi("9800000000@demoupi")).toBe("9800000000@demoupi");
    expect(normalizeUpi("a_b-c.d@demo.upi")).toBe("a_b-c.d@demo.upi");
  });

  it("rejects anything that isn't name@handle", () => {
    for (const bad of ["", "sharma", "@demoupi", "sharma@", "a@demoupi", "sharma@@demoupi", "sha rma@demoupi", "sharma@1demo", "sharma@demo upi", "<b>@demoupi", "x".repeat(65) + "@demoupi"]) {
      expect(normalizeUpi(bad), bad).toBeNull();
    }
  });
});

describe("UPI pay link", () => {
  it("encodes every value, keeps @ readable and fixes two decimals", () => {
    expect(upiUri({ pa: "sharma.demo@demoupi", pn: "Sharma & Sons", am: 1250, tn: "Order 7631" })).toBe(
      "upi://pay?pa=sharma.demo@demoupi&pn=Sharma%20%26%20Sons&am=1250.00&cu=INR&tn=Order%207631",
    );
  });

  it("leaves the amount out for a test QR", () => {
    expect(upiUri({ pa: "a.test@demoupi", pn: "Shop A" })).toBe("upi://pay?pa=a.test@demoupi&pn=Shop%20A&cu=INR");
  });
});

describe("UTR", () => {
  it("accepts 12 digits, ignoring spaces", () => {
    expect(parseUtr("1234 5678 9012")).toBe("123456789012");
    expect(parseUtr("123456789012")).toBe("123456789012");
  });

  it("rejects anything that isn't exactly 12 digits", () => {
    for (const bad of ["", "12345678901", "1234567890123", "12345678901a", "abcdefghijkl"]) expect(parseUtr(bad), bad).toBeNull();
  });
});
