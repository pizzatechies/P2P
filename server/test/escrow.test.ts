import { describe, expect, it } from "vitest";
import { one, run } from "../src/db/index.js";
import { totp } from "../src/lib/crypto.js";
import { releaseDue } from "../src/services/escrow.js";
import { verifyLedger } from "../src/services/ledger.js";
import { safeguardingPosition } from "../src/services/safeguarding.js";
import { api, makeApp, signup } from "./helpers.js";

type Env = ReturnType<typeof makeApp>;

async function people(env: Env) {
  const buyer = await signup(env.app, "buyer");
  const seller = await signup(env.app, "seller");
  const stranger = await signup(env.app, "stranger");
  const B = api(buyer.agent), S = api(seller.agent), X = api(stranger.agent);
  await B.post("/api/payments/deposits", { rail: "sandbox", amount: "20000", currency: "KES" });
  return { buyer, seller, stranger, B, S, X };
}
async function makeAdmin(env: Env) {
  const { agent, user } = await signup(env.app, "admin");
  env.ctx.db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(user.id);
  const A = api(agent);
  const setup = await A.post("/api/settings/2fa/setup");
  await A.post("/api/settings/2fa/confirm", { code: totp(setup.body.secret) });
  return { A, user };
}
const kes = async (A: ReturnType<typeof api>) => (await A.get("/api/payments/balances")).body.balances.find((b: { currency: string }) => b.currency === "KES")?.balance ?? "0.00";
const escrowHeld = (env: Env) => one<{ balance: number }>(env.ctx.db, "SELECT balance FROM accounts WHERE owner_type = 'system' AND code = 'escrow' AND currency = 'KES'")?.balance ?? 0;
const deal = { title: "Second-hand laptop", description: "HP EliteBook, 16 GB, with charger", currency: "KES", amount: "15000", inspectionDays: 3 };

describe("Escrow", () => {
  it("runs a deal from creation to payout, showing who owns the deal and the money at every step", async () => {
    const env = makeApp({ ESCROW_FEE_BPS: "100" });
    const { buyer, seller, B, S, X } = await people(env);

    // The seller opens it and owns it; the buyer has to accept.
    const made = await S.post("/api/escrow", { ...deal, role: "seller", counterparty: `@${buyer.user.handle}` });
    expect(made.status).toBe(201);
    const id = made.body.id;
    expect(made.body).toMatchObject({ status: "awaiting_acceptance", myRole: "seller", iCreated: true, amount: "15000.00", ref: expect.stringMatching(/^ESC-[2-9A-Z]{6}$/) });
    expect(made.body.ownership.owner.handle).toBe(seller.user.handle);
    expect(made.body.ownership.fundsWith).toBe("buyer");
    expect(made.body.actions).toEqual(["cancel", "note"]);
    // Nobody else can see it, and the owner can't accept their own deal.
    expect((await X.get(`/api/escrow/${id}`)).status).toBe(404);
    expect((await S.post(`/api/escrow/${id}/accept`)).status).toBe(422);
    expect((await B.get(`/api/escrow/${made.body.ref}`)).body.actions).toEqual(["accept", "decline", "note"]);

    // Accepted, then funded: the money leaves the buyer's wallet and is held in escrow.
    expect((await B.post(`/api/escrow/${id}/accept`)).body.status).toBe("awaiting_funding");
    expect((await S.post(`/api/escrow/${id}/fund`)).body.error.code).toBe("escrow_role");
    const funded = await B.post(`/api/escrow/${id}/fund`);
    expect(funded.body).toMatchObject({ status: "funded", held: "15000.00" });
    expect(funded.body.ownership).toMatchObject({ fundsWith: "escrow" });
    expect(funded.body.ownership.text).toMatch(/held by Aurex \(Pizza Technologies\).*belongs to @buyer/);
    expect(await kes(B)).toBe("5000.00");
    expect(escrowHeld(env)).toBe(1_500_000);
    // Customers' money in escrow counts in what Aurex owes them.
    const kesPosition = safeguardingPosition(env.ctx).find((p: { currency: string }) => p.currency === "KES")!;
    expect(kesPosition.owedMinor).toBe(2_000_000);
    expect(kesPosition.heldForCustomers).toBe("15000.00");
    // A funded deal can't be cancelled, and the buyer can't refund themselves.
    expect((await B.post(`/api/escrow/${id}/cancel`)).status).toBe(422);
    expect((await B.post(`/api/escrow/${id}/refund`)).body.error.code).toBe("escrow_role");

    // Delivered: the buyer's checking time starts. A part release, then the rest.
    const delivered = await S.post(`/api/escrow/${id}/deliver`, { note: "Handed over at Sarit Centre" });
    expect(delivered.body.status).toBe("delivered");
    expect(Date.parse(delivered.body.autoReleaseAt) - Date.now()).toBeGreaterThan(2.9 * 24 * 3600_000);
    expect((await S.post(`/api/escrow/${id}/release`)).body.error.code).toBe("escrow_role");
    expect((await B.post(`/api/escrow/${id}/release`, { amount: "16000" })).status).toBe(400);
    expect((await B.post(`/api/escrow/${id}/release`, { amount: "5000" })).body).toMatchObject({ status: "delivered", held: "10000.00", released: "5000.00" });
    const done = await B.post(`/api/escrow/${id}/release`);
    expect(done.body).toMatchObject({ status: "completed", held: "0.00", released: "15000.00", fees: "150.00", actions: [] });
    expect(done.body.ownership.text).toMatch(/KES 14,850\.00 went to @seller\d* after a KES 150\.00 escrow fee/);
    expect(await kes(S)).toBe("14850.00");
    expect(escrowHeld(env)).toBe(0);
    expect(done.body.events.map((e: { kind: string }) => e.kind)).toEqual(["created", "accepted", "funded", "delivered", "released", "released"]);

    // It shows in both sides' activity, and the books balance.
    const sellerActivity = (await S.get("/api/payments/activity")).body.activity ?? (await S.get("/api/payments/activity")).body.items;
    expect(JSON.stringify(sellerActivity)).toContain("escrow_release");
    expect(verifyLedger(env.ctx).ok).toBe(true);
    expect((await B.get("/api/escrow")).body.escrows[0]).toMatchObject({ id, status: "completed", myRole: "buyer" });
    void seller;
  });

  it("refunds: by the seller at any time, or to the buyer once the delivery date passes", async () => {
    const env = makeApp();
    const { seller, B, S } = await people(env);
    const a = (await B.post("/api/escrow", { ...deal, role: "buyer", counterparty: `@${seller.user.handle}`, deliverBy: new Date(Date.now() + 86400_000).toISOString().slice(0, 10) })).body;
    await S.post(`/api/escrow/${a.id}/accept`);
    await B.post(`/api/escrow/${a.id}/fund`);
    // Not before the date has passed.
    expect((await B.post(`/api/escrow/${a.id}/claim-refund`)).status).toBe(422);
    run(env.ctx.db, "UPDATE escrows SET deliver_by = ? WHERE id = ?", new Date(Date.now() - 3600_000).toISOString(), a.id);
    expect((await B.get(`/api/escrow/${a.id}`)).body.actions).toContain("claim_refund");
    const back = await B.post(`/api/escrow/${a.id}/claim-refund`);
    expect(back.body).toMatchObject({ status: "refunded", refunded: "15000.00" });
    expect(back.body.ownership.text).toMatch(/Refunded/);
    expect(await kes(B)).toBe("20000.00");

    const b = (await B.post("/api/escrow", { ...deal, title: "Phone repair", amount: "3000", role: "buyer", counterparty: `@${seller.user.handle}` })).body;
    await S.post(`/api/escrow/${b.id}/accept`);
    await B.post(`/api/escrow/${b.id}/fund`);
    expect((await S.post(`/api/escrow/${b.id}/refund`, { amount: "1000" })).body).toMatchObject({ status: "funded", held: "2000.00", refunded: "1000.00" });
    expect((await S.post(`/api/escrow/${b.id}/refund`)).body.status).toBe("refunded");
    expect(await kes(B)).toBe("20000.00");
    expect(verifyLedger(env.ctx).ok).toBe(true);
  });

  it("stops for a dispute, which an admin outside the deal decides", async () => {
    const env = makeApp();
    const { buyer, seller, B, S } = await people(env);
    const admin = await makeAdmin(env);
    const e = (await S.post("/api/escrow", { ...deal, role: "seller", counterparty: `@${buyer.user.handle}` })).body;
    await B.post(`/api/escrow/${e.id}/accept`);
    await B.post(`/api/escrow/${e.id}/fund`);
    await S.post(`/api/escrow/${e.id}/deliver`);
    expect((await B.post(`/api/escrow/${e.id}/dispute`, { reason: "short" })).status).toBe(400);
    const disputed = await B.post(`/api/escrow/${e.id}/dispute`, { reason: "The screen is cracked, which the listing didn't say." });
    expect(disputed.body).toMatchObject({ status: "disputed", autoReleaseAt: null, dispute: { by: "buyer" } });
    await S.post(`/api/escrow/${e.id}/notes`, { text: "It was in perfect condition when collected." });
    // The clock stopped: nothing is released automatically, and the buyer can't release now.
    run(env.ctx.db, "UPDATE escrows SET auto_release_at = ? WHERE id = ?", new Date(Date.now() - 1000).toISOString(), e.id);
    expect(releaseDue(env.ctx)).toBe(0);
    expect((await B.post(`/api/escrow/${e.id}/release`)).status).toBe(422);

    const list = (await admin.A.get("/api/admin/escrows?status=disputed")).body;
    expect(list.escrows).toHaveLength(1);
    expect(list.totals[0]).toMatchObject({ currency: "KES", deals: 1, held: "15000.00" });
    expect((await B.get("/api/admin/escrows")).status).toBe(403);
    expect((await admin.A.post(`/api/admin/escrows/${e.id}/resolve`, { toSeller: "10000", toBuyer: "1000", note: "Agreed partial refund for the crack." })).status).toBe(400);
    const decided = await admin.A.post(`/api/admin/escrows/${e.id}/resolve`, { toSeller: "10000", toBuyer: "5000", note: "Agreed partial refund for the crack." });
    expect(decided.body).toMatchObject({ status: "completed", released: "10000.00", refunded: "5000.00", resolution: "Agreed partial refund for the crack." });
    expect(decided.body.ownership.fundsWith).toBe("split");
    expect(await kes(S)).toBe("10000.00");
    expect(await kes(B)).toBe("10000.00");
    expect(decided.body.events.map((x: { kind: string }) => x.kind)).toEqual(["created", "accepted", "funded", "delivered", "disputed", "note", "resolved"]);
    expect(verifyLedger(env.ctx).ok).toBe(true);

    // An admin who is part of a deal can't decide it.
    run(env.ctx.db, "UPDATE users SET role = 'admin' WHERE id = ?", seller.user.id);
    const f = (await S.post("/api/escrow", { ...deal, role: "seller", counterparty: `@${buyer.user.handle}`, amount: "100" })).body;
    await B.post(`/api/escrow/${f.id}/accept`);
    await B.post(`/api/escrow/${f.id}/fund`);
    await B.post(`/api/escrow/${f.id}/dispute`, { reason: "Not what was agreed at all." });
    const setup = await S.post("/api/settings/2fa/setup");
    await S.post("/api/settings/2fa/confirm", { code: totp(setup.body.secret) });
    expect((await S.post(`/api/admin/escrows/${f.id}/resolve`, { toSeller: "100", toBuyer: "0", note: "Deciding my own case here." })).body.error.code).toBe("own_case");
  });

  it("releases to the seller when the buyer's checking time ends", async () => {
    const env = makeApp();
    const { buyer, B, S } = await people(env);
    const e = (await S.post("/api/escrow", { ...deal, role: "seller", counterparty: `@${buyer.user.handle}` })).body;
    await B.post(`/api/escrow/${e.id}/accept`);
    await B.post(`/api/escrow/${e.id}/fund`);
    await S.post(`/api/escrow/${e.id}/deliver`);
    expect(releaseDue(env.ctx)).toBe(0); // not yet
    expect(releaseDue(env.ctx, Date.now() + 3.1 * 24 * 3600_000)).toBe(1);
    const after = (await S.get(`/api/escrow/${e.id}`)).body;
    expect(after).toMatchObject({ status: "completed", released: "15000.00" });
    expect(after.events.at(-1)).toMatchObject({ kind: "auto_released", who: "aurex" });
    expect(await kes(S)).toBe("15000.00");
  });

  it("checks people and money before anything moves", async () => {
    const env = makeApp();
    const { buyer, seller, B, S, X } = await people(env);
    expect((await B.post("/api/escrow", { ...deal, role: "buyer", counterparty: `@${buyer.user.handle}` })).status).toBe(400); // with yourself
    expect((await B.post("/api/escrow", { ...deal, role: "buyer", counterparty: "@nobody_here" })).status).toBe(404);
    expect((await B.post("/api/escrow", { ...deal, role: "buyer", counterparty: `@${seller.user.handle}`, inspectionDays: 30 })).status).toBe(400);
    expect((await B.post("/api/escrow", { ...deal, role: "buyer", counterparty: `@${seller.user.handle}`, deliverBy: "2020-01-01" })).status).toBe(400);

    // Not enough money: nothing moves.
    const big = (await S.post("/api/escrow", { ...deal, amount: "50000", role: "seller", counterparty: `@${buyer.user.handle}` })).body;
    await B.post(`/api/escrow/${big.id}/accept`);
    expect((await B.post(`/api/escrow/${big.id}/fund`)).body.error.code).toBe("insufficient_funds");
    expect(await kes(B)).toBe("20000.00");

    // A frozen account can't fund; an open deal blocks closing the account.
    expect((await B.get("/api/account")).body.closureBlockers.join(" ")).toMatch(/open escrow deal/);
    run(env.ctx.db, "UPDATE users SET status = 'frozen' WHERE id = ?", buyer.user.id);
    expect((await B.post(`/api/escrow/${big.id}/fund`)).status).toBe(403); // a frozen account can't act at all
    run(env.ctx.db, "UPDATE users SET status = 'active' WHERE id = ?", buyer.user.id);
    expect((await B.post(`/api/escrow/${big.id}/cancel`)).body.status).toBe("canceled");
    expect((await B.get("/api/account")).body.closureBlockers.join(" ")).not.toMatch(/escrow/);

    // Turned off: no new deals.
    const off = makeApp({ ESCROW_ENABLED: "false" });
    const u = api((await signup(off.app, "offbuyer")).agent);
    const v = await signup(off.app, "offseller");
    expect((await u.post("/api/escrow", { ...deal, role: "buyer", counterparty: `@${v.user.handle}` })).body.error.code).toBe("escrow_off");
    void X;
  });
});
