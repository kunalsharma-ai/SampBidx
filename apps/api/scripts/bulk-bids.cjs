// Adds N copies of existing bids (with countries and history) to one organisation, for load testing only.
const { PrismaClient } = require("@prisma/client");
const p = new PrismaClient();
(async () => {
  const N = Number(process.argv[2] || 3000);
  const t = await p.tenant.findFirst({ where: { slug: "northwind" } });
  const src = await p.bid.findMany({ where: { tenantId: t.id }, include: { countries: true } });
  const statuses = ["draft", "quotation_prepared", "quotation_sent", "won", "lost", "partially_won", "negotiation", "approved"];
  const { randomUUID } = require("crypto");
  for (let i = 0; i < N; i += 500) {
    const bids = [], countries = [], hist = [];
    for (let j = i; j < Math.min(N, i + 500); j++) {
      const s = src[j % src.length]; const id = randomUUID(); const st = statuses[j % statuses.length];
      bids.push({ ...s, countries: undefined, id, ref: `LT-${String(j).padStart(6, "0")}`, status: st, createdAt: new Date(Date.now() - (j % 180) * 86400_000), updatedAt: new Date(Date.now() - (j % 90) * 86400_000), masterSpec: s.masterSpec ?? {}, pricingInput: s.pricingInput ?? undefined, pricingResult: s.pricingResult ?? undefined, approvedSnapshot: s.approvedSnapshot ?? undefined, outcome: undefined, awardLines: undefined, archivedAt: null });
      for (const c of s.countries) countries.push({ id: randomUUID(), bidId: id, country: c.country, values: c.values, overridden: c.overridden, locked: c.locked });
      hist.push({ id: randomUUID(), bidId: id, from: "draft", to: st, byId: s.ownerId, at: new Date() });
    }
    for (const b of bids) delete b.countries;
    await p.bid.createMany({ data: bids }); await p.bidCountry.createMany({ data: countries }); await p.bidStatusHistory.createMany({ data: hist });
  }
  console.log("bids now", await p.bid.count({ where: { tenantId: t.id } }));
  await p.$disconnect();
})();
