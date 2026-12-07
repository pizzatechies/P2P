import { Router } from "express";
import { z } from "zod";
import type { Ctx } from "../context.js";
import { rateLimit } from "../lib/rateLimit.js";
import { toMinor } from "../lib/money.js";
import { parse } from "../lib/validate.js";
import { requireAuth, requireRecentAuth } from "../middleware/auth.js";
import {
  acceptEscrow,
  addNote,
  cancelEscrow,
  claimRefund,
  createEscrow,
  declineEscrow,
  disputeEscrow,
  fundEscrow,
  getEscrow,
  listEscrows,
  markDelivered,
  refundEscrow,
  releaseEscrow,
} from "../services/escrow.js";

const AmountText = z.string().regex(/^\d+(\.\d{1,2})?$/, "Enter an amount like 1500 or 12.50");
const NewEscrow = z.object({
  role: z.enum(["buyer", "seller"]),
  counterparty: z.string().trim().min(2).max(120),
  title: z.string().trim().min(3).max(80),
  description: z.string().trim().max(1000).optional(),
  currency: z.string().trim().length(3),
  amount: AmountText,
  deliverBy: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-12-31").optional(),
  inspectionDays: z.coerce.number().int().min(1).max(60).optional(),
});
const Part = z.object({ amount: AmountText.optional() });

export function escrowRoutes(ctx: Ctx) {
  const r = Router();
  r.use(requireAuth);
  const createLimiter = rateLimit({ name: "escrow-create", windowMs: 60 * 60_000, max: ctx.config.isTest ? 1000 : 30, key: (req) => req.user!.id });

  r.get("/", (req, res) => {
    res.json(listEscrows(ctx, req.user!.id));
  });
  r.post("/", createLimiter, (req, res) => {
    const b = parse(NewEscrow, req.body);
    const currency = b.currency.toUpperCase();
    res.status(201).json(
      createEscrow(ctx, req.user!.id, { ...b, currency, amountMinor: toMinor(b.amount, currency) }, req.ip),
    );
  });
  r.get("/:id", (req, res) => {
    res.json(getEscrow(ctx, req.user!.id, String(req.params.id)));
  });
  r.post("/:id/accept", (req, res) => {
    res.json(acceptEscrow(ctx, req.user!.id, String(req.params.id), req.ip));
  });
  r.post("/:id/decline", (req, res) => {
    res.json(declineEscrow(ctx, req.user!.id, String(req.params.id), req.ip));
  });
  r.post("/:id/cancel", (req, res) => {
    res.json(cancelEscrow(ctx, req.user!.id, String(req.params.id), req.ip));
  });
  // Moving money out of a wallet, or out of escrow to the seller, asks for the password again.
  r.post("/:id/fund", requireRecentAuth(ctx), async (req, res) => {
    res.json(await fundEscrow(ctx, req.user!.id, String(req.params.id), req.ip));
  });
  r.post("/:id/deliver", (req, res) => {
    const { note } = parse(z.object({ note: z.string().trim().max(1000).optional() }), req.body);
    res.json(markDelivered(ctx, req.user!.id, String(req.params.id), note, req.ip));
  });
  r.post("/:id/release", requireRecentAuth(ctx), (req, res) => {
    const { amount } = parse(Part, req.body);
    const e = getEscrow(ctx, req.user!.id, String(req.params.id));
    res.json(releaseEscrow(ctx, req.user!.id, e.id, amount ? toMinor(amount, e.currency) : undefined, req.ip));
  });
  r.post("/:id/refund", (req, res) => {
    const { amount } = parse(Part, req.body);
    const e = getEscrow(ctx, req.user!.id, String(req.params.id));
    res.json(refundEscrow(ctx, req.user!.id, e.id, amount ? toMinor(amount, e.currency) : undefined, req.ip));
  });
  r.post("/:id/claim-refund", (req, res) => {
    res.json(claimRefund(ctx, req.user!.id, String(req.params.id), req.ip));
  });
  r.post("/:id/dispute", (req, res) => {
    const { reason } = parse(z.object({ reason: z.string().trim().min(10, "Say what went wrong in a sentence or two").max(1000) }), req.body);
    res.json(disputeEscrow(ctx, req.user!.id, String(req.params.id), reason, req.ip));
  });
  r.post("/:id/notes", (req, res) => {
    const { text } = parse(z.object({ text: z.string().trim().min(1).max(1000) }), req.body);
    res.json(addNote(ctx, req.user!.id, String(req.params.id), text));
  });
  return r;
}
