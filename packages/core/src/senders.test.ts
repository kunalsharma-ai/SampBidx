import { describe, expect, it } from "vitest";
import { senderKey, sentAt, sentBy, sentKind } from "./senders";

describe("who sent it", () => {
  it("takes the salesperson, not the assistant who pressed the button", () => {
    const r = sentBy({ sales_rep: { id: 7, name: " Ada  Example ", email: "ADA@Example.com" }, sent_by: { id: "9", name: "Bo Helper" } });
    expect(r).toEqual({ person: { id: "7", name: "Ada Example", email: "ada@example.com" }, helper: "Bo Helper" }); expect(senderKey(r.person!)).toBe("id:7");
    expect(sentBy({ sales_rep: { id: "7", name: "Ada" }, sent_by: { id: "7", name: "Ada E." } }).helper).toBeNull();
  });
  it("falls back to the mapped field, the owner and the sender", () => {
    expect(sentBy({ owner: { name: "Olga" } }, { name: "Mapped", email: "m@x.example" }).person?.name).toBe("Mapped");
    expect(sentBy({ owner: { name: "Olga" } }, { name: undefined }).person?.name).toBe("Olga"); expect(sentBy({ sent_by: { email: "s@x.example" } })).toEqual({ person: { id: null, name: "s@x.example", email: "s@x.example" }, helper: null });
    expect(sentBy({ owner: "text", sales_rep: {} }).person).toBeNull(); expect(senderKey({ id: null, name: "Olga O", email: null })).toBe("name:olga o");
  });
  it("reads kinds and days with care", () => {
    expect(["note", "follow-up", "Follow up", "visit", "REQUEST", "dance"].map(sentKind)).toEqual(["NOTE", "FOLLOW_UP", "FOLLOW_UP", "MEETING", "OTHER", "OTHER"]);
    const now = new Date("2027-01-10T10:00:00Z"); expect(sentAt({ sent_at: "2027-01-05T09:00:00Z", created_at: "2027-01-01" }, now).toISOString()).toBe("2027-01-05T09:00:00.000Z");
    expect(sentAt({ sent_at: "2099-01-01", received_at: "2027-01-02" }, now).toISOString().slice(0, 10)).toBe("2027-01-02"); expect(sentAt({ sent_at: "soon" }, now)).toBe(now);
  });
});
