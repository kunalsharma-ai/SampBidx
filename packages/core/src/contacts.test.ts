import { describe, expect, it } from "vitest";
import { addressesOf, contactCategory, contactMarks, contactWithMail, lineOf, placeRecipient, suggestRecipients, typedAddresses } from "./contacts";
import { guessClientColumns, readClientRow, CLIENT_COLUMNS } from "./clients";

const people = [
  { id: "1", name: "Ana", email: "Ana@a.example", isPrimary: true, defaultTo: true },
  { id: "2", name: "Ben", email: "ben@a.example", altEmail: "b@home.example", category: "CC" },
  { id: "3", name: "Cy", email: "cy@a.example", defaultCc: true },
  { id: "4", name: "Di", email: "di@a.example", category: "CC", status: "INACTIVE" },
  { id: "5", name: "Eve", email: null },
];

describe("client contacts", () => {
  it("reads the category of older contacts from their marks", () => {
    expect(people.map(contactCategory)).toEqual(["PRIMARY", "CC", "CC", "CC", "CONTACT"]);
    expect(contactMarks("CC", false)).toEqual({ category: "CC", isPrimary: false, defaultTo: false, defaultCc: true });
    expect(contactMarks("CC", true)).toMatchObject({ category: "PRIMARY", defaultTo: true, defaultCc: false });
  });
  it("finds a person by the official and the alternative address", () => {
    expect(contactWithMail(people, ["B@home.example"])?.id).toBe("2"); expect(contactWithMail(people, ["ana@a.example"], "1")).toBeUndefined(); expect(contactWithMail(people, [null, ""])).toBeUndefined();
  });
  it("suggests the primary contact and the CC contacts, never somebody inactive", () => {
    expect(addressesOf(suggestRecipients(people))).toEqual({ to: ["ana@a.example"], cc: ["ben@a.example", "cy@a.example"], bcc: [] });
    expect(addressesOf(suggestRecipients(people, { email: "BEN@a.example" }))).toEqual({ to: ["ben@a.example"], cc: ["cy@a.example"], bcc: [] });
    expect(suggestRecipients(people, { email: "new@a.example", name: "Nia" }).to[0]).toMatchObject({ source: "BID_ONLY", name: "Nia", contactId: null });
    expect(addressesOf(suggestRecipients([people[4]]))).toEqual({ to: [], cc: [], bcc: [] });
  });
  it("reads typed addresses and names what is not one", () => {
    expect(typedAddresses(" Name+Bid@Domain.com; ben@a.example,ben@a.example ")).toEqual({ ok: ["name+bid@domain.com", "ben@a.example"], bad: [] });
    expect(typedAddresses("ana@a.example ana@a nope a..b@a.example @a.example ana@-a.example")).toEqual({ ok: ["ana@a.example"], bad: ["ana@a", "nope", "a..b@a.example", "@a.example", "ana@-a.example"] });
    expect(typedAddresses("  ")).toEqual({ ok: [], bad: [] });
  });
  it("keeps everybody on one line only", () => {
    const r = suggestRecipients(people), ben = r.cc[0];
    const a = placeRecipient(r, ben, "to"); expect(addressesOf(a)).toEqual({ to: ["ana@a.example", "ben@a.example"], cc: ["cy@a.example"], bcc: [] });
    expect(addressesOf(placeRecipient(a, ben, "to", true)).to).toEqual(["ben@a.example", "ana@a.example"]);
    expect(addressesOf(placeRecipient(a, ben, "to")).to).toEqual(["ana@a.example", "ben@a.example"]);
    expect(lineOf(placeRecipient(a, ben, null), "ben@a.example")).toBeNull(); expect(lineOf(a, "Ben@a.example")).toBe("to");
  });
  it("reads the details of a contact from a client file", () => {
    const head = CLIENT_COLUMNS.map((c) => c.label); expect(Object.keys(guessClientColumns(head))).toHaveLength(CLIENT_COLUMNS.length);
    const h = ["Company", "Contact name", "Email", "Alternate email", "Contact type", "WhatsApp", "Contact notes"]; const map = guessClientColumns(h);
    const r = readClientRow(["Acme", "Ana", "ana@a.example", "ana2@a.example", "cc", "+49 1", "Prefers calls"], map);
    expect(r.contact).toMatchObject({ name: "Ana", altEmail: "ana2@a.example", category: "CC", whatsapp: "+49 1", notes: "Prefers calls" }); expect(r.notes).toEqual([]);
    expect(readClientRow(["Acme", "Ana", "ana@a.example", "nope", "boss", "", ""], map).notes).toHaveLength(2);
  });
});
