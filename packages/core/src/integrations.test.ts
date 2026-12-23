import { describe, expect, it } from "vitest";
import { describeApiError, parseSampledgeSignature } from "./integrations";

describe("SAMPCONNECT signature header", () => {
  const v = "a".repeat(64), w = "b".repeat(64);
  it("reads the time and every signature", () => {
    expect(parseSampledgeSignature(`t=1700000000,v1=${v}`)).toEqual({ timestamp: 1700000000, signatures: [v] });
    expect(parseSampledgeSignature(`t=1, v1=${v}, v1=${w}`)?.signatures).toEqual([v, w]);
  });
  it("refuses anything incomplete", () => {
    for (const h of [undefined, null, "", "t=1", `v1=${v}`, "t=1,v1=xyz", `t=abc,v1=${v}`, `t=,v1=${v}`]) expect(parseSampledgeSignature(h)).toBeNull();
  });
});

describe("Error bodies", () => {
  it("keeps the message when details are an object instead of a list", () => {
    expect(describeApiError(400, JSON.stringify({ error: { code: "VALIDATION_FAILED", message: "Request validation failed", details: { fieldErrors: {} } } }))).toEqual({ code: "VALIDATION_FAILED", message: "Request validation failed", requestId: null });
  });
});
