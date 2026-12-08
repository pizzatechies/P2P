import { Router } from "express";
import { z } from "zod";
import type { Ctx } from "../context.js";
import { rateLimit } from "../lib/rateLimit.js";
import { assertCryptoAsset, assertCurrency, toMinor } from "../lib/money.js";
import { parse } from "../lib/validate.js";
import { requireAuth, requireRecentAuth } from "../middleware/auth.js";
import { buyCrypto, cryptoOverview, quoteCrypto, quoteView, sellCrypto, sendCrypto } from "../services/cryptoWallet.js";
import {
  addMoney,
  cancelRequest,
  closeWallet,
  COLORS,
  contribute,
  createWallet,
  decide,
  getWallet,
  invite,
  leaveWallet,
  listWallets,
  moveOut,
  pay,
  removeMember,
  respondToInvite,
  setRole,
  updateWallet,
  type WalletSettings,
} from "../services/wallets.js";

const AmountText = z.string().trim().regex(/^\d+(\.\d{1,8})?$/, "Enter an amount like 1500 or 12.50");
const DateText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2027-06-30");
const Settings = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  color: z.enum(COLORS).optional(),
  goalAmount: AmountText.nullable().optional(),
  goalDate: DateText.nullable().optional(),
  lockedUntil: DateText.nullable().optional(),
  autosave: z.object({ amount: AmountText, every: z.enum(["day", "week", "month"]) }).nullable().optional(),
  contribution: z.object({ amount: AmountText, every: z.enum(["week", "month"]) }).nullable().optional(),
  approvalsNeeded: z.coerce.number().int().min(1).max(10).optional(),
  approvalOver: AmountText.nullable().optional(),
});
const NewWallet = Settings.extend({
  kind: z.enum(["savings", "group", "business"]),
  name: z.string().trim().min(1, "Give the wallet a name").max(40),
  currency: z.string().trim().length(3),
});
const Amount = z.object({ amount: AmountText });
const Role = z.enum(["admin", "member", "viewer"]);

/** Request settings in decimal amounts, as minor units of the wallet's currency. */
function toSettings(b: z.infer<typeof Settings>, currency: string): WalletSettings {
  const minor = (v: string | null | undefined) => (v === undefined ? undefined : v === null ? null : toMinor(v, currency));
  return {
    name: b.name,
    color: b.color,
    goalAmountMinor: minor(b.goalAmount),
    goalDate: b.goalDate,
    lockedUntil: b.lockedUntil,
    autosave: b.autosave === undefined ? undefined : b.autosave === null ? null : { amountMinor: toMinor(b.autosave.amount, currency), every: b.autosave.every },
    contribution: b.contribution === undefined ? undefined : b.contribution === null ? null : { amountMinor: toMinor(b.contribution.amount, currency), every: b.contribution.every },
    approvalsNeeded: b.approvalsNeeded,
    approvalOverMinor: minor(b.approvalOver),
  };
}

export function walletRoutes(ctx: Ctx) {
  const r = Router();
  r.use(requireAuth);
  const createLimiter = rateLimit({ name: "wallet-create", windowMs: 60 * 60_000, max: ctx.config.isTest ? 1000 : 30, key: (req) => req.user!.id });
  const inviteLimiter = rateLimit({ name: "wallet-invite", windowMs: 60 * 60_000, max: ctx.config.isTest ? 1000 : 60, key: (req) => req.user!.id });
  const id = (v: unknown) => String(v);

  r.get("/", async (req, res) => {
    const crypto = await cryptoOverview(ctx, req.user!.id);
    res.json({ ...listWallets(ctx, req.user!.id), crypto: { enabled: crypto.enabled, walletId: crypto.walletId, totalUsd: crypto.totalUsd, held: crypto.assets.filter((a) => a.balanceMinor > 0).map((a) => a.code) } });
  });

  // ---- Crypto wallet ----
  r.get("/crypto", async (req, res) => {
    res.json(await cryptoOverview(ctx, req.user!.id));
  });
  r.get("/crypto/quote", async (req, res) => {
    const q = parse(z.object({ side: z.enum(["buy", "sell"]), asset: z.string(), currency: z.string().length(3), amount: AmountText }), req.query);
    const asset = assertCryptoAsset(q.asset).code;
    const currency = assertCurrency(q.currency).code;
    const quote = await quoteCrypto(ctx, req.user!.id, {
      side: q.side,
      asset,
      currency,
      ...(q.side === "buy" ? { fiatMinor: toMinor(q.amount, currency) } : { qtyMinor: toMinor(q.amount, asset) }),
    });
    res.json(quoteView(quote));
  });
  r.post("/crypto/buy", async (req, res) => {
    const b = parse(z.object({ asset: z.string(), currency: z.string().length(3), amount: AmountText, idempotencyKey: z.string().max(80).optional() }), req.body);
    const currency = assertCurrency(b.currency).code;
    res.json(await buyCrypto(ctx, req.user!.id, { asset: b.asset, currency, fiatMinor: toMinor(b.amount, currency), idempotencyKey: b.idempotencyKey }, req.ip));
  });
  r.post("/crypto/sell", async (req, res) => {
    const b = parse(z.object({ asset: z.string(), currency: z.string().length(3), amount: AmountText.optional(), idempotencyKey: z.string().max(80).optional() }), req.body);
    const asset = assertCryptoAsset(b.asset).code;
    res.json(await sellCrypto(ctx, req.user!.id, { asset, currency: b.currency, qtyMinor: b.amount ? toMinor(b.amount, asset) : undefined, idempotencyKey: b.idempotencyKey }, req.ip));
  });
  // Sending crypto to someone else asks for the password again, like sending money.
  r.post("/crypto/send", requireRecentAuth(ctx), async (req, res) => {
    const b = parse(z.object({ to: z.string().trim().min(2).max(120), asset: z.string(), amount: AmountText, note: z.string().max(140).optional(), idempotencyKey: z.string().max(80).optional() }), req.body);
    const asset = assertCryptoAsset(b.asset).code;
    res.json(await sendCrypto(ctx, req.user!.id, { to: b.to, asset, qtyMinor: toMinor(b.amount, asset), note: b.note, idempotencyKey: b.idempotencyKey }, req.ip));
  });

  // ---- Savings, group and business wallets ----
  r.post("/", createLimiter, (req, res) => {
    const b = parse(NewWallet, req.body);
    const currency = assertCurrency(b.currency).code;
    res.status(201).json(createWallet(ctx, req.user!.id, { ...toSettings(b, currency), kind: b.kind, name: b.name, currency }, req.ip));
  });
  r.get("/:id", (req, res) => {
    res.json(getWallet(ctx, req.user!.id, id(req.params.id)));
  });
  r.patch("/:id", (req, res) => {
    const w = getWallet(ctx, req.user!.id, id(req.params.id));
    res.json(updateWallet(ctx, req.user!.id, w.id, toSettings(parse(Settings, req.body), w.currency), req.ip));
  });
  r.post("/:id/add", async (req, res) => {
    const w = getWallet(ctx, req.user!.id, id(req.params.id));
    res.json(await addMoney(ctx, req.user!.id, w.id, toMinor(parse(Amount, req.body).amount, w.currency), req.ip));
  });
  r.post("/:id/move-out", async (req, res) => {
    const w = getWallet(ctx, req.user!.id, id(req.params.id));
    const { amount } = parse(z.object({ amount: AmountText.optional() }), req.body);
    res.json(await moveOut(ctx, req.user!.id, w.id, amount ? toMinor(amount, w.currency) : undefined, req.ip));
  });
  // Money leaving for other people (into a group, or out of a shared wallet) asks for the password again.
  r.post("/:id/contribute", requireRecentAuth(ctx), async (req, res) => {
    const w = getWallet(ctx, req.user!.id, id(req.params.id));
    res.json(await contribute(ctx, req.user!.id, w.id, toMinor(parse(Amount, req.body).amount, w.currency), req.ip));
  });
  r.post("/:id/pay", requireRecentAuth(ctx), async (req, res) => {
    const w = getWallet(ctx, req.user!.id, id(req.params.id));
    const b = parse(z.object({ to: z.string().trim().min(2).max(120), amount: AmountText, note: z.string().max(140).optional() }), req.body);
    res.json(await pay(ctx, req.user!.id, w.id, { to: b.to, amountMinor: toMinor(b.amount, w.currency), note: b.note }, req.ip));
  });
  r.post("/:id/requests/:rid/approve", requireRecentAuth(ctx), async (req, res) => {
    res.json(await decide(ctx, req.user!.id, id(req.params.id), id(req.params.rid), "approve", req.ip));
  });
  r.post("/:id/requests/:rid/reject", async (req, res) => {
    res.json(await decide(ctx, req.user!.id, id(req.params.id), id(req.params.rid), "reject", req.ip));
  });
  r.post("/:id/requests/:rid/cancel", (req, res) => {
    res.json(cancelRequest(ctx, req.user!.id, id(req.params.id), id(req.params.rid), req.ip));
  });
  r.post("/:id/members", inviteLimiter, (req, res) => {
    const b = parse(z.object({ who: z.string().trim().min(2).max(120), role: Role.default("member") }), req.body);
    res.json(invite(ctx, req.user!.id, id(req.params.id), b.who, b.role, req.ip));
  });
  r.patch("/:id/members/:userId", (req, res) => {
    const { role } = parse(z.object({ role: Role }), req.body);
    res.json(setRole(ctx, req.user!.id, id(req.params.id), id(req.params.userId), role, req.ip));
  });
  r.delete("/:id/members/:userId", (req, res) => {
    res.json(removeMember(ctx, req.user!.id, id(req.params.id), id(req.params.userId), req.ip));
  });
  r.post("/:id/accept", (req, res) => {
    res.json(respondToInvite(ctx, req.user!.id, id(req.params.id), true, req.ip));
  });
  r.post("/:id/decline", (req, res) => {
    res.json(respondToInvite(ctx, req.user!.id, id(req.params.id), false, req.ip));
  });
  r.post("/:id/leave", (req, res) => {
    res.json(leaveWallet(ctx, req.user!.id, id(req.params.id), req.ip));
  });
  r.post("/:id/close", (req, res) => {
    res.json(closeWallet(ctx, req.user!.id, id(req.params.id), req.ip));
  });
  return r;
}
