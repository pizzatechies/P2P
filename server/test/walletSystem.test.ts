import { describe, expect, it } from "vitest";
import { nowIso, one, run } from "../src/db/index.js";
import { closureBlockers } from "../src/services/account.js";
import { verifyLedger } from "../src/services/ledger.js";
import { trialBalance } from "../src/services/ledgerData.js";
import { customerAssets, safeguardingPosition } from "../src/services/safeguarding.js";
import { runAutosaves } from "../src/services/wallets.js";
import { api, makeApp, signup } from "./helpers.js";

type Env = ReturnType<typeof makeApp>;
type Api = ReturnType<typeof api>;

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const main = async (A: Api, ccy = "KES") => (await A.get("/api/payments/balances")).body.balances.find((b: { currency: string }) => b.currency === ccy)?.balance ?? "0.00";
async function person(env: Env, name: string, deposit?: { amount: string; currency: string }) {
  const s = await signup(env.app, name);
  const A = api(s.agent);
  if (deposit) expect((await A.post("/api/payments/deposits", { rail: "sandbox", ...deposit })).status).toBeLessThan(300);
  return { ...s, A };
}
function approveBusiness(env: Env, userId: string, name = "Mama Mboga Ltd") {
  run(
    env.ctx.db,
    "INSERT INTO business_profiles (user_id, business_name, category, country, status, created_at, updated_at) VALUES (?, ?, 'retail', 'KE', 'approved', ?, ?)",
    userId, name, nowIso(), nowIso(),
  );
}

describe("Savings wallets", () => {
  it("saves toward a goal, locks, auto-saves and closes, keeping the money customer money throughout", async () => {
    const env = makeApp();
    const a = await person(env, "saver", { amount: "10000", currency: "KES" });
    const x = await person(env, "nosy");

    const made = await a.A.post("/api/wallets", { kind: "savings", name: "School fees", currency: "KES", goalAmount: "5000", color: "green" });
    expect(made.status).toBe(201);
    const id = made.body.id;
    expect(made.body).toMatchObject({ kind: "savings", name: "School fees", balance: "0.00", role: "owner", color: "green", goal: { amount: "5000.00", progress: 0, reached: false } });
    expect(made.body.actions).toMatchObject({ addMoney: true, moveOut: true, contribute: false, pay: false, invite: false, close: true });
    // Nobody else can see it.
    expect((await x.A.get(`/api/wallets/${id}`)).status).toBe(404);
    expect((await x.A.post(`/api/wallets/${id}/add`, { amount: "1" })).status).toBe(404);

    // Money in and out of the main wallet.
    expect((await a.A.post(`/api/wallets/${id}/add`, { amount: "3000" })).body).toMatchObject({ balance: "3000.00", goal: { progress: 0.6 } });
    expect(await main(a.A)).toBe("7000.00");
    expect((await a.A.post(`/api/wallets/${id}/add`, { amount: "9000" })).body.error.code).toBe("insufficient_funds");
    expect((await a.A.post(`/api/wallets/${id}/move-out`, { amount: "1000" })).body.balance).toBe("2000.00");
    expect(await main(a.A)).toBe("8000.00");
    expect((await a.A.post(`/api/wallets/${id}/move-out`, { amount: "5000" })).body.error.code).toBe("insufficient_funds");

    // A lock can be set and extended but not removed or shortened, and nothing moves out while it holds.
    expect((await a.A.patch(`/api/wallets/${id}`, { lockedUntil: day(30) })).body).toMatchObject({ locked: true, lockedUntil: day(30), actions: { moveOut: false } });
    expect((await a.A.post(`/api/wallets/${id}/move-out`, {})).body.error.code).toBe("wallet_locked");
    expect((await a.A.patch(`/api/wallets/${id}`, { lockedUntil: null })).body.error.code).toBe("wallet_locked");
    expect((await a.A.patch(`/api/wallets/${id}`, { lockedUntil: day(10) })).body.error.code).toBe("wallet_locked");
    expect((await a.A.patch(`/api/wallets/${id}`, { lockedUntil: day(60) })).body.lockedUntil).toBe(day(60));
    expect((await a.A.patch(`/api/wallets/${id}`, { lockedUntil: day(-1) })).status).toBe(400);
    expect((await a.A.post(`/api/wallets/${id}/close`)).body.error.code).toBe("wallet_not_empty");
    // Settings that belong to other kinds are refused.
    expect((await a.A.patch(`/api/wallets/${id}`, { approvalsNeeded: 2 })).status).toBe(422);

    // Reaching the goal.
    expect((await a.A.post(`/api/wallets/${id}/add`, { amount: "3000" })).body.goal).toMatchObject({ reached: true, progress: 1 });

    // Auto-save: a due save moves money; a save there isn't money for is skipped, not retried.
    const auto = await a.A.post("/api/wallets", { kind: "savings", name: "Rainy day", currency: "KES", autosave: { amount: "500", every: "week" } });
    expect(auto.body.autosave).toMatchObject({ amount: "500.00", every: "week" });
    run(env.ctx.db, "UPDATE wallets SET autosave_next_at = ? WHERE id = ?", new Date(Date.now() - 60_000).toISOString(), auto.body.id);
    expect(runAutosaves(env.ctx)).toBe(1);
    expect((await a.A.get(`/api/wallets/${auto.body.id}`)).body.balance).toBe("500.00");
    expect(await main(a.A)).toBe("4500.00");
    expect(runAutosaves(env.ctx)).toBe(0); // not due again until next week
    run(env.ctx.db, "UPDATE wallets SET autosave_amount = 900000, autosave_next_at = ? WHERE id = ?", new Date(Date.now() - 60_000).toISOString(), auto.body.id);
    expect(runAutosaves(env.ctx)).toBe(0);
    const skipped = (await a.A.get(`/api/wallets/${auto.body.id}`)).body;
    expect(skipped.balance).toBe("500.00");
    expect(Date.parse(skipped.autosave.nextAt)).toBeGreaterThan(Date.now());

    // The list, the activity feed and the books.
    const list = (await a.A.get("/api/wallets")).body;
    expect(list.enabled).toBe(true);
    expect(list.wallets.map((w: { name: string }) => w.name)).toEqual(["School fees", "Rainy day"]);
    const activity = (await a.A.get("/api/payments/activity")).body.items;
    expect(activity.some((i: { kind: string }) => i.kind === "wallet_move")).toBe(true);
    expect(verifyLedger(env.ctx).ok).toBe(true);
    // Saved money is still owed to the customer: the KES 10,000 deposit is all customer money.
    expect(safeguardingPosition(env.ctx).find((p) => p.currency === "KES")!.owedMinor).toBe(1_000_000);
    expect(trialBalance(env.ctx).rows.find((r) => r.currency === "KES")).toMatchObject({ customerFunds: "10000.00", balanced: true });
    expect(customerAssets(env.ctx).wallets.find((w) => w.currency === "KES")).toMatchObject({ total: "10000.00", holders: 1 });

    // The account can't close with money in wallets.
    expect(closureBlockers(env.ctx, a.user.id).join(" ")).toMatch(/Empty and close your 2 wallets/);

    // Once the lock passes the money can come out and the wallet can close.
    run(env.ctx.db, "UPDATE wallets SET locked_until = ? WHERE id = ?", day(-1), id);
    expect((await a.A.post(`/api/wallets/${id}/move-out`, {})).body.balance).toBe("0.00");
    expect((await a.A.post(`/api/wallets/${id}/close`)).body).toEqual({ closed: true });
    expect((await a.A.get("/api/wallets")).body.wallets.map((w: { name: string }) => w.name)).toEqual(["Rainy day"]);
    expect((await a.A.post(`/api/wallets/${id}/add`, { amount: "1" })).status).toBe(422);
  });

  it("checks what it's given", async () => {
    const env = makeApp({ WALLETS_MAX_PER_USER: "2" });
    const a = await person(env, "checker");
    expect((await a.A.post("/api/wallets", { kind: "savings", name: "", currency: "KES" })).status).toBe(400);
    expect((await a.A.post("/api/wallets", { kind: "savings", name: "X", currency: "ZZZ" })).status).toBe(400);
    expect((await a.A.post("/api/wallets", { kind: "savings", name: "X", currency: "KES", color: "neon" })).status).toBe(400);
    expect((await a.A.post("/api/wallets", { kind: "crypto", name: "X", currency: "USD" })).status).toBe(400);
    expect((await a.A.post("/api/wallets", { kind: "savings", name: "X", currency: "KES", goalAmount: "-5" })).status).toBe(400);
    expect((await a.A.post("/api/wallets", { kind: "savings", name: "X", currency: "KES", lockedUntil: day(365 * 6) })).status).toBe(400);
    expect((await a.A.post("/api/wallets", { kind: "savings", name: "One", currency: "KES" })).status).toBe(201);
    expect((await a.A.post("/api/wallets", { kind: "savings", name: "Two", currency: "USD" })).status).toBe(201);
    expect((await a.A.post("/api/wallets", { kind: "savings", name: "Three", currency: "KES" })).body.error.code).toBe("too_many_wallets");
    expect((await makeAppOff()).status).toBe(422);
  });
});

async function makeAppOff() {
  const env = makeApp({ WALLETS_ENABLED: "false" });
  const a = await person(env, "off");
  return a.A.post("/api/wallets", { kind: "savings", name: "X", currency: "KES" });
}

describe("Group wallets", () => {
  it("pools contributions and pays out only with approvals from people other than whoever asked", async () => {
    const env = makeApp();
    const o = await person(env, "chairman", { amount: "5000", currency: "KES" });
    const t = await person(env, "treasurer", { amount: "5000", currency: "KES" });
    const m = await person(env, "member", { amount: "5000", currency: "KES" });
    const x = await person(env, "outsider");

    const made = await o.A.post("/api/wallets", { kind: "group", name: "Wamama Chama", currency: "KES", contribution: { amount: "1000", every: "month" }, approvalsNeeded: 2 });
    expect(made.status).toBe(201);
    const id = made.body.id;
    expect(made.body).toMatchObject({ kind: "group", approvalsNeeded: 2, contribution: { amount: "1000.00", every: "month", paidUp: 0, members: 1 } });
    expect((await o.A.patch(`/api/wallets/${id}`, { approvalsNeeded: 11 })).status).toBe(400);
    expect((await o.A.patch(`/api/wallets/${id}`, { lockedUntil: day(30) })).status).toBe(400);

    // Invitations: the owner invites an admin and a member; they choose to join.
    expect((await o.A.post(`/api/wallets/${id}/members`, { who: `@${t.user.handle}`, role: "admin" })).status).toBe(200);
    expect((await o.A.post(`/api/wallets/${id}/members`, { who: m.user.handle, role: "member" })).status).toBe(200);
    expect((await o.A.post(`/api/wallets/${id}/members`, { who: m.user.handle, role: "member" })).body.error.code).toBe("already_invited");
    expect((await o.A.post(`/api/wallets/${id}/members`, { who: "nobody-here", role: "member" })).status).toBe(404);
    const invites = (await t.A.get("/api/wallets")).body.invitations;
    expect(invites).toHaveLength(1);
    expect(invites[0]).toMatchObject({ walletId: id, name: "Wamama Chama", role: "admin", members: 1 });
    expect((await t.A.get(`/api/wallets/${id}`)).status).toBe(404); // not until they join
    expect((await t.A.post(`/api/wallets/${id}/accept`)).body.role).toBe("admin");
    expect((await m.A.post(`/api/wallets/${id}/accept`)).body.role).toBe("member");
    expect((await x.A.post(`/api/wallets/${id}/accept`)).status).toBe(404);
    expect((await x.A.get(`/api/wallets/${id}`)).status).toBe(404);
    // Members can't invite, and only the owner invites admins.
    expect((await m.A.post(`/api/wallets/${id}/members`, { who: x.user.handle, role: "member" })).body.error.code).toBe("wallet_role");
    expect((await t.A.post(`/api/wallets/${id}/members`, { who: x.user.handle, role: "admin" })).body.error.code).toBe("wallet_role");

    // Everyone contributes; money leaves a group wallet only as a payout.
    for (const p of [o, t, m]) expect((await p.A.post(`/api/wallets/${id}/contribute`, { amount: "1000" })).status).toBe(200);
    const pooled = (await m.A.get(`/api/wallets/${id}`)).body;
    expect(pooled).toMatchObject({ balance: "3000.00", memberCount: 3, contribution: { paidUp: 3, members: 3 } });
    expect(pooled.members.every((p: { paidThisPeriod: string }) => p.paidThisPeriod === "1000.00")).toBe(true);
    expect(await main(m.A)).toBe("4000.00");
    expect((await m.A.post(`/api/wallets/${id}/move-out`, {})).body.error.code).toBe("wallet_role");
    expect((await o.A.post(`/api/wallets/${id}/add`, { amount: "100" })).body.error.code).toBe("wallet_role");

    // The owner can't pay out alone: two approvals are needed from admins other than the one asking.
    expect((await o.A.post(`/api/wallets/${id}/pay`, { to: o.user.handle, amount: "500" })).body.error.code).toBe("not_enough_approvers");
    expect((await m.A.post(`/api/wallets/${id}/pay`, { to: m.user.handle, amount: "9000" })).body.error.code).toBe("insufficient_funds");
    const asked = await m.A.post(`/api/wallets/${id}/pay`, { to: m.user.handle, amount: "2000", note: "Merry-go-round: March" });
    expect(asked.body.paid).toBe(false);
    const rid = asked.body.requestId;
    expect((await o.A.get("/api/wallets")).body.approvalsWaiting).toBe(1);
    expect((await m.A.post(`/api/wallets/${id}/requests/${rid}/approve`)).body.error.code).toBe("wallet_role");
    const first = await o.A.post(`/api/wallets/${id}/requests/${rid}/approve`);
    expect(first.body.requests[0]).toMatchObject({ status: "pending", approvals: 1, approvalsNeeded: 2, canDecide: false });
    expect((await o.A.post(`/api/wallets/${id}/requests/${rid}/approve`)).body.error.code).toBe("already_decided");
    expect(await main(m.A)).toBe("4000.00");
    const second = await t.A.post(`/api/wallets/${id}/requests/${rid}/approve`);
    expect(second.body).toMatchObject({ balance: "1000.00" });
    expect(second.body.requests[0]).toMatchObject({ status: "paid", approvals: 2 });
    expect(await main(m.A)).toBe("6000.00");
    expect((await t.A.post(`/api/wallets/${id}/requests/${rid}/approve`)).body.error.code).toBe("request_closed");

    // A rejection ends a request; the person who asked can cancel theirs.
    // (With two approvals needed, the treasurer has only one other approver, so the owner lowers it.)
    expect((await t.A.patch(`/api/wallets/${id}`, { approvalsNeeded: 1 })).body.error.code).toBe("wallet_role");
    expect((await o.A.patch(`/api/wallets/${id}`, { approvalsNeeded: 1 })).body.approvalsNeeded).toBe(1);
    const r2 = (await t.A.post(`/api/wallets/${id}/pay`, { to: t.user.handle, amount: "500" })).body.requestId;
    expect((await o.A.post(`/api/wallets/${id}/requests/${r2}/reject`)).body.requests.find((r: { id: string }) => r.id === r2).status).toBe("rejected");
    const r3 = (await m.A.post(`/api/wallets/${id}/pay`, { to: m.user.handle, amount: "500" })).body.requestId;
    expect((await m.A.post(`/api/wallets/${id}/requests/${r3}/cancel`)).body.requests.find((r: { id: string }) => r.id === r3).status).toBe("canceled");

    // Both sides see it in their activity, and the books balance.
    const kinds = (await m.A.get("/api/payments/activity")).body.items.map((i: { kind: string }) => i.kind);
    expect(kinds).toEqual(expect.arrayContaining(["wallet_contribution", "wallet_payout"]));
    expect(verifyLedger(env.ctx).ok).toBe(true);
    expect(safeguardingPosition(env.ctx).find((p) => p.currency === "KES")!.owedMinor).toBe(1_500_000);

    // Leaving cancels what you asked for; the owner can't leave or close a wallet with money in it.
    const r4 = (await m.A.post(`/api/wallets/${id}/pay`, { to: m.user.handle, amount: "100" })).body.requestId;
    expect((await m.A.post(`/api/wallets/${id}/leave`)).body).toEqual({ left: true });
    expect((await m.A.get(`/api/wallets/${id}`)).status).toBe(404);
    expect((await o.A.get(`/api/wallets/${id}`)).body.requests.find((r: { id: string }) => r.id === r4).status).toBe("canceled");
    expect((await o.A.post(`/api/wallets/${id}/leave`)).body.error.code).toBe("wallet_role");
    expect((await o.A.post(`/api/wallets/${id}/close`)).body.error.code).toBe("wallet_not_empty");
    expect(closureBlockers(env.ctx, t.user.id).join(" ")).toMatch(/Leave the group or business wallet/);

    // Roles: only the owner changes them; a member removed can't see the wallet.
    expect((await t.A.patch(`/api/wallets/${id}/members/${o.user.id}`, { role: "member" })).body.error.code).toBe("wallet_role");
    expect((await o.A.patch(`/api/wallets/${id}/members/${t.user.id}`, { role: "member" })).body.members.find((p: { user: { id: string } }) => p.user.id === t.user.id).role).toBe("member");
    expect((await o.A.del(`/api/wallets/${id}/members/${t.user.id}`)).status).toBe(200);
    expect((await t.A.get(`/api/wallets/${id}`)).status).toBe(404);
  });
});

describe("Business wallets", () => {
  it("is for approved businesses, pays straight away up to a limit and needs a second person above it", async () => {
    const env = makeApp();
    const b = await person(env, "boss", { amount: "20000", currency: "KES" });
    const staff = await person(env, "staff");
    const fin = await person(env, "finance");
    const aud = await person(env, "auditor");

    expect((await b.A.post("/api/wallets", { kind: "business", name: "Payroll", currency: "KES" })).body.error.code).toBe("not_business");
    expect((await b.A.get("/api/wallets")).body.canCreateBusiness).toBe(false);
    approveBusiness(env, b.user.id);
    expect((await b.A.get("/api/wallets")).body.canCreateBusiness).toBe(true);
    const made = await b.A.post("/api/wallets", { kind: "business", name: "Payroll", currency: "KES", approvalOver: "1000" });
    expect(made.status).toBe(201);
    const id = made.body.id;
    expect(made.body).toMatchObject({ businessName: "Mama Mboga Ltd", approvalOver: "1000.00" });
    expect((await b.A.patch(`/api/wallets/${id}`, { approvalsNeeded: 3 })).status).toBe(400);
    expect((await b.A.post(`/api/wallets/${id}/add`, { amount: "10000" })).body.balance).toBe("10000.00");

    for (const [p, role] of [[staff, "member"], [aud, "viewer"]] as const) {
      await b.A.post(`/api/wallets/${id}/members`, { who: p.user.handle, role });
      await p.A.post(`/api/wallets/${id}/accept`);
    }
    // Up to the limit the owner pays at once.
    const quick = await b.A.post(`/api/wallets/${id}/pay`, { to: staff.user.handle, amount: "800", note: "Transport" });
    expect(quick.body).toMatchObject({ paid: true, wallet: { balance: "9200.00" } });
    expect(await main(staff.A)).toBe("800.00");
    // Above it a second person must approve, and there's no one yet.
    expect((await b.A.post(`/api/wallets/${id}/pay`, { to: staff.user.handle, amount: "2000" })).body.error.code).toBe("not_enough_approvers");
    // Viewers see but can't pay; members ask.
    expect((await aud.A.get(`/api/wallets/${id}`)).body.balance).toBe("9200.00");
    expect((await aud.A.post(`/api/wallets/${id}/pay`, { to: aud.user.handle, amount: "10" })).body.error.code).toBe("wallet_role");
    const ask = await staff.A.post(`/api/wallets/${id}/pay`, { to: staff.user.handle, amount: "300", note: "Airtime" });
    expect(ask.body.paid).toBe(false);
    expect((await staff.A.post(`/api/wallets/${id}/requests/${ask.body.requestId}/approve`)).body.error.code).toBe("wallet_role");
    expect((await b.A.post(`/api/wallets/${id}/requests/${ask.body.requestId}/approve`)).body.balance).toBe("8900.00");
    expect(await main(staff.A)).toBe("1100.00");

    // With an admin on the team, the big payment goes through on their approval.
    await b.A.post(`/api/wallets/${id}/members`, { who: fin.user.handle, role: "admin" });
    await fin.A.post(`/api/wallets/${id}/accept`);
    const big = await b.A.post(`/api/wallets/${id}/pay`, { to: staff.user.handle, amount: "2000", note: "Salary" });
    expect(big.body.paid).toBe(false);
    expect((await fin.A.post(`/api/wallets/${id}/requests/${big.body.requestId}/approve`)).body.balance).toBe("6900.00");
    expect(await main(staff.A)).toBe("3100.00");
    // Only the owner moves money back out.
    expect((await fin.A.post(`/api/wallets/${id}/move-out`, {})).body.error.code).toBe("wallet_role");
    expect((await b.A.post(`/api/wallets/${id}/move-out`, { amount: "900" })).body.balance).toBe("6000.00");

    expect(verifyLedger(env.ctx).ok).toBe(true);
    const kinds = (await staff.A.get("/api/payments/activity")).body.items.map((i: { kind: string; direction: string }) => `${i.kind}:${i.direction}`);
    expect(kinds).toContain("wallet_payout:in");
  });
});

describe("Crypto wallet", () => {
  it("buys, sends and sells crypto against the crypto desk, with every step in the books", async () => {
    const env = makeApp({ CRYPTO_FEE_BPS: "100" });
    const a = await person(env, "hodler", { amount: "1000", currency: "USD" });
    const f = await person(env, "friend");

    const before = (await a.A.get("/api/wallets/crypto")).body;
    expect(before).toMatchObject({ enabled: true, feeBps: 100, walletId: null, totalUsd: "0.00" });
    expect(before.assets.map((x: { code: string }) => x.code)).toEqual(["BTC", "ETH", "SOL", "USDT", "USDC"]);
    expect(before.assets.find((x: { code: string }) => x.code === "BTC").priceUsd).toBeGreaterThan(0);
    expect(before.assets.find((x: { code: string }) => x.code === "USDT").priceUsd).toBe(1);

    // A quote shows the fee; a stablecoin purchase is exact.
    const q = (await a.A.get("/api/wallets/crypto/quote?side=buy&asset=USDT&currency=USD&amount=100")).body;
    expect(q).toMatchObject({ side: "buy", asset: "USDT", amount: "100.00", fee: "1.00", quantity: "99.000000" });
    expect((await a.A.get("/api/wallets/crypto/quote?side=buy&asset=DOGE&currency=USD&amount=100")).status).toBe(400);
    const usdt = await a.A.post("/api/wallets/crypto/buy", { asset: "USDT", currency: "USD", amount: "100", idempotencyKey: "buy-usdt-1" });
    expect(usdt.body.assets.find((x: { code: string }) => x.code === "USDT").balance).toBe("99.000000");
    // The same key doesn't buy twice.
    await a.A.post("/api/wallets/crypto/buy", { asset: "USDT", currency: "USD", amount: "100", idempotencyKey: "buy-usdt-1" });
    expect(await main(a.A, "USD")).toBe("900.00");
    const btc = await a.A.post("/api/wallets/crypto/buy", { asset: "BTC", currency: "USD", amount: "200" });
    expect(btc.body.assets.find((x: { code: string }) => x.code === "BTC").balanceMinor).toBeGreaterThan(0);
    expect(await main(a.A, "USD")).toBe("700.00");
    expect((await a.A.post("/api/wallets/crypto/buy", { asset: "BTC", currency: "USD", amount: "5000" })).body.error.code).toBe("insufficient_funds");

    // Sending to another customer: instant and free, into a crypto wallet made for them.
    expect((await a.A.post("/api/wallets/crypto/send", { to: f.user.handle, asset: "USDT", amount: "500" })).body.error.code).toBe("insufficient_funds");
    expect((await a.A.post("/api/wallets/crypto/send", { to: a.user.handle, asset: "USDT", amount: "1" })).status).toBe(400);
    const sent = await a.A.post("/api/wallets/crypto/send", { to: `@${f.user.handle}`, asset: "USDT", amount: "40", note: "Lunch" });
    expect(sent.body.assets.find((x: { code: string }) => x.code === "USDT").balance).toBe("59.000000");
    const theirs = (await f.A.get("/api/wallets/crypto")).body;
    expect(theirs.assets.find((x: { code: string }) => x.code === "USDT").balance).toBe("40.000000");
    expect(theirs.activity[0]).toMatchObject({ kind: "received", asset: "USDT", amount: "40.000000" });
    expect(closureBlockers(env.ctx, f.user.id).join(" ")).toMatch(/Sell or send the crypto/);

    // Selling everything of an asset back to money.
    const sold = await a.A.post("/api/wallets/crypto/sell", { asset: "BTC", currency: "USD" });
    expect(sold.body.assets.find((x: { code: string }) => x.code === "BTC").balanceMinor).toBe(0);
    const back = Number(await main(a.A, "USD"));
    expect(back).toBeGreaterThan(890); // 700 + about 196 (two 1% fees and price moves)
    expect(back).toBeLessThan(900);
    expect((await a.A.post("/api/wallets/crypto/sell", { asset: "BTC", currency: "USD" })).body.error.code).toBe("insufficient_funds");
    expect((await f.A.post("/api/wallets/crypto/sell", { asset: "USDT", currency: "KES", amount: "10" })).status).toBe(200);
    expect(Number(await main(f.A, "KES"))).toBeGreaterThan(0);

    // The books: balanced in every currency and asset; crypto is listed apart from safeguarded money.
    expect(verifyLedger(env.ctx).ok).toBe(true);
    expect(trialBalance(env.ctx).balanced).toBe(true);
    expect(safeguardingPosition(env.ctx).some((p) => ["BTC", "USDT"].includes(p.currency))).toBe(false);
    const assets = customerAssets(env.ctx);
    expect(assets.crypto.find((c) => c.asset === "USDT")).toMatchObject({ total: "89.000000", holders: 2 });
    expect(assets.wallets.some((w) => w.currency === "USDT")).toBe(false);
    const kinds = (await a.A.get("/api/payments/activity")).body.items.map((i: { kind: string; direction: string }) => `${i.kind}:${i.direction}`);
    expect(kinds).toEqual(expect.arrayContaining(["crypto_buy:out", "crypto_sell:in"]));
    // The crypto wallet isn't one of the savings, group or business wallets.
    const list = (await a.A.get("/api/wallets")).body;
    expect(list.wallets).toEqual([]);
    expect(list.crypto).toMatchObject({ enabled: true, held: ["USDT"] });
    // The data export carries it.
    const exported = (await a.A.get("/api/account/export")).body;
    expect(exported.cryptoWallet.holdings.find((h: { asset: string }) => h.asset === "USDT").balance).toBe("59.000000");
  });

  it("is off where it isn't allowed", async () => {
    const env = makeApp({ CRYPTO_WALLET_ENABLED: "false" });
    const a = await person(env, "nocrypto", { amount: "100", currency: "USD" });
    expect((await a.A.get("/api/wallets/crypto")).body.enabled).toBe(false);
    expect((await a.A.post("/api/wallets/crypto/buy", { asset: "BTC", currency: "USD", amount: "10" })).body.error.code).toBe("crypto_off");
    expect((await a.A.get("/api/meta")).body.fees.cryptoBps).toBeNull();
    expect(one(env.ctx.db, "SELECT 1 FROM wallets")).toBeUndefined();
  });
});
