import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api";
import { Icon } from "../components/icons";
import { AmountInput, Empty, ErrorText, Field, Modal } from "../components/ui";
import { money, timeAgo } from "../format";
import { useAuth, useLoad, useToast } from "../state";

type Status = "awaiting_acceptance" | "awaiting_funding" | "funded" | "delivered" | "disputed" | "completed" | "refunded" | "canceled";
interface Person { id: string; handle: string; displayName: string }
export interface Escrow {
  id: string;
  ref: string;
  title: string;
  description: string | null;
  currency: string;
  amount: string;
  held: string;
  released: string;
  refunded: string;
  fees: string;
  feeBps: number;
  status: Status;
  myRole: "buyer" | "seller" | null;
  iCreated: boolean;
  buyer: Person;
  seller: Person;
  ownership: { owner: Person; fundsWith: "buyer" | "escrow" | "seller" | "split" | "nobody"; text: string };
  inspectionDays: number;
  deliverBy: string | null;
  deliveredAt: string | null;
  autoReleaseAt: string | null;
  dispute: { by: "buyer" | "seller"; reason: string; at: string } | null;
  resolution: string | null;
  actions: string[];
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  events?: { id: string; kind: string; who: "buyer" | "seller" | "admin" | "aurex"; message: string | null; amount: string | null; at: string }[];
}
interface ListData { enabled: boolean; feeBps: number; maxInspectionDays: number; escrows: Escrow[] }

/** What each stage means, in a few words. */
export const STATUS_TEXT: Record<Status, string> = {
  awaiting_acceptance: "Waiting to be accepted",
  awaiting_funding: "Waiting for the buyer to fund",
  funded: "Funded: waiting for delivery",
  delivered: "Delivered: buyer checking",
  disputed: "In dispute",
  completed: "Completed",
  refunded: "Refunded",
  canceled: "Cancelled",
};
const STATUS_TONE: Record<Status, string> = {
  awaiting_acceptance: "warn",
  awaiting_funding: "warn",
  funded: "brand",
  delivered: "brand",
  disputed: "bad",
  completed: "good",
  refunded: "",
  canceled: "",
};
const OPEN: Status[] = ["awaiting_acceptance", "awaiting_funding", "funded", "delivered", "disputed"];
const STEPS: { key: Status[]; label: string }[] = [
  { key: ["awaiting_acceptance"], label: "Agreed" },
  { key: ["awaiting_funding"], label: "Funded" },
  { key: ["funded"], label: "Delivered" },
  { key: ["delivered", "disputed"], label: "Released" },
];

function StatusTag({ status }: { status: Status }) {
  return <span className={`pill ${STATUS_TONE[status]}`}>{STATUS_TEXT[status]}</span>;
}

/** The four steps of a deal, with the current one marked. */
function Steps({ e }: { e: Escrow }) {
  const at = e.status === "completed" || e.status === "refunded" ? 4 : STEPS.findIndex((s) => s.key.includes(e.status));
  if (e.status === "canceled") return null;
  return (
    <ol className="escrow-steps" aria-label="Progress">
      {STEPS.map((s, i) => (
        <li key={s.label} className={i < at ? "done" : i === at ? "now" : ""}>
          <span className="dot" aria-hidden="true">{i < at ? "✓" : i + 1}</span>
          <span>{s.label}</span>
        </li>
      ))}
    </ol>
  );
}

function NewEscrow({ data, onDone, onClose }: { data: ListData; onDone: (e: Escrow) => void; onClose: () => void }) {
  const { user } = useAuth();
  const [f, setF] = useState({ role: "buyer" as "buyer" | "seller", counterparty: "", title: "", description: "", amount: "", currency: user?.defaultCurrency ?? "KES", deliverBy: "", inspectionDays: "3" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const fee = data.feeBps && Number(f.amount) ? (Number(f.amount) * data.feeBps) / 10_000 : 0;
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onDone(await api.post<Escrow>("/api/escrow", {
        role: f.role,
        counterparty: f.counterparty.trim(),
        title: f.title.trim(),
        description: f.description.trim() || undefined,
        amount: f.amount,
        currency: f.currency,
        deliverBy: f.deliverBy || undefined,
        inspectionDays: Number(f.inspectionDays),
      }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const them = f.role === "buyer" ? "seller" : "buyer";
  return (
    <Modal title="New escrow" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <div className="field">
          <span>I'm the</span>
          <div className="seg" role="radiogroup" aria-label="Your role">
            {(["buyer", "seller"] as const).map((r) => (
              <button key={r} type="button" role="radio" aria-checked={f.role === r} className={f.role === r ? "on" : ""} onClick={() => set("role")(r)}>
                {r === "buyer" ? "Buyer (I pay)" : "Seller (I get paid)"}
              </button>
            ))}
          </div>
        </div>
        <Field label={`The ${them}`} hint="Their @handle, email or Aurex account number. They accept the deal before any money moves.">
          <input id="escrow-counterparty" className="input" value={f.counterparty} onChange={(e) => set("counterparty")(e.target.value)} placeholder="@handle" required autoComplete="off" />
        </Field>
        <Field label="What's being bought">
          <input id="escrow-title" className="input" value={f.title} onChange={(e) => set("title")(e.target.value)} placeholder="Second-hand laptop, logo design, car deposit…" required minLength={3} maxLength={80} />
        </Field>
        <Field label="Terms (optional)" hint="What counts as delivered: condition, what's included, where and how it's handed over.">
          <textarea id="escrow-terms" className="input" rows={3} value={f.description} onChange={(e) => set("description")(e.target.value)} maxLength={1000} />
        </Field>
        <Field label="Price">
          <AmountInput amount={f.amount} currency={f.currency} onAmount={set("amount")} onCurrency={set("currency")} />
        </Field>
        <div className="grid grid-2">
          <Field label="Deliver by (optional)" hint="If it isn't delivered by then, the buyer can take a refund.">
            <input id="escrow-deliver-by" className="input" type="date" value={f.deliverBy} min={new Date().toISOString().slice(0, 10)} onChange={(e) => set("deliverBy")(e.target.value)} />
          </Field>
          <Field label="Buyer's checking time" hint="After delivery, the money is released by itself when this ends, unless there's a dispute.">
            <select id="escrow-inspection" className="input" value={f.inspectionDays} onChange={(e) => set("inspectionDays")(e.target.value)}>
              {[1, 2, 3, 5, 7, 10, 14].filter((d) => d <= data.maxInspectionDays).map((d) => <option key={d} value={d}>{d} day{d === 1 ? "" : "s"}</option>)}
            </select>
          </Field>
        </div>
        {fee > 0 && <p className="faint small" style={{ margin: 0 }}>Escrow fee: {money(fee.toFixed(2), f.currency)}, taken from the seller's payout.</p>}
        <ErrorText error={error} />
        <div className="row" style={{ gap: 8 }}>
          <button className="btn" disabled={busy}>{busy ? "Creating…" : "Create escrow"}</button>
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}

export function EscrowPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { data, reload } = useLoad(() => api.get<ListData>("/api/escrow"));
  const [creating, setCreating] = useState(false);
  const [tab, setTab] = useState<"open" | "closed">("open");
  const list = (data?.escrows ?? []).filter((e) => (tab === "open" ? OPEN.includes(e.status) : !OPEN.includes(e.status)));
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Escrow</h1>
          <p className="muted">Buy and sell safely. Aurex holds the buyer's money until the seller has delivered.</p>
        </div>
        {data?.enabled && <div className="row"><button className="btn" onClick={() => setCreating(true)}><Icon.Plus size={16} /> New escrow</button></div>}
      </div>
      {data && !data.enabled ? (
        <div className="card"><p className="muted" style={{ margin: 0 }}>Escrow isn't available on this server.</p></div>
      ) : (
        <div className="stack" style={{ gap: 16 }}>
          <div className="card escrow-how">
            <ol>
              <li><b>Agree the deal.</b> One side sets it up; the other accepts it.</li>
              <li><b>The buyer funds it.</b> The money is held by Aurex, not the seller.</li>
              <li><b>The seller delivers.</b> The buyer checks it within the agreed days.</li>
              <li><b>The money is released.</b> Or refunded, or decided by Aurex if there's a dispute.</li>
            </ol>
          </div>
          <div className="card">
            <div className="card-head">
              <h2>Your deals</h2>
              <div className="seg" role="tablist">
                <button role="tab" aria-selected={tab === "open"} className={tab === "open" ? "on" : ""} onClick={() => setTab("open")}>Open</button>
                <button role="tab" aria-selected={tab === "closed"} className={tab === "closed" ? "on" : ""} onClick={() => setTab("closed")}>Closed</button>
              </div>
            </div>
            {!data ? null : list.length === 0 ? (
              <Empty>{tab === "open" ? "No open deals. Create one to buy or sell with your money protected." : "No closed deals yet."}</Empty>
            ) : (
              <div className="list">
                {list.map((e) => {
                  const them = e.myRole === "buyer" ? e.seller : e.buyer;
                  const waiting = e.actions.some((a) => ["accept", "fund", "deliver", "release"].includes(a));
                  return (
                    <Link key={e.id} to={`/app/escrow/${e.id}`} className="list-item escrow-row">
                      <div className="grow" style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600 }}>{e.title}</div>
                        <div className="faint small">
                          {e.myRole === "buyer" ? "Buying from" : "Selling to"} @{them.handle} · {e.ref} · {timeAgo(e.updatedAt)}
                        </div>
                        <div style={{ marginTop: 4 }}><StatusTag status={e.status} />{waiting && <span className="pill warn" style={{ marginLeft: 6 }}>Your move</span>}</div>
                      </div>
                      <div className="num" style={{ fontWeight: 650 }}>{money(e.amount, e.currency)}</div>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
      {creating && data && (
        <NewEscrow
          data={data}
          onClose={() => setCreating(false)}
          onDone={(e) => {
            setCreating(false);
            toast(`Escrow ${e.ref} created. @${e.myRole === "buyer" ? e.seller.handle : e.buyer.handle} has been asked to accept it.`);
            void reload();
            navigate(`/app/escrow/${e.id}`);
          }}
        />
      )}
    </>
  );
}

const EVENT_TEXT: Record<string, string> = {
  created: "created the deal",
  accepted: "accepted the deal",
  declined: "declined the deal",
  canceled: "cancelled the deal",
  funded: "funded the escrow",
  delivered: "marked it delivered",
  released: "released money to the seller",
  refunded: "refunded money to the buyer",
  auto_released: "released the money: the checking time ended",
  disputed: "raised a dispute",
  resolved: "decided the dispute",
  note: "added a note",
};

export function EscrowDetailPage() {
  const { id = "" } = useParams();
  const toast = useToast();
  const { data: e, setData, error } = useLoad(() => api.get<Escrow>(`/api/escrow/${id}`), [id]);
  const [busy, setBusy] = useState<string | null>(null);
  const [dialog, setDialog] = useState<null | "release" | "refund" | "dispute" | "deliver">(null);
  const [amount, setAmount] = useState("");
  const [text, setText] = useState("");
  const [note, setNote] = useState("");

  async function act(path: string, body: object, done: string) {
    setBusy(path);
    try {
      setData(await api.post<Escrow>(`/api/escrow/${id}/${path}`, body));
      toast(done);
      setDialog(null);
      setAmount("");
      setText("");
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setBusy(null);
    }
  }
  if (error) return <div className="card"><p className="muted" style={{ margin: 0 }}>{error}</p><Link to="/app/escrow">Back to escrow</Link></div>;
  if (!e) return null;
  const has = (a: string) => e.actions.includes(a);
  const them = e.myRole === "buyer" ? e.seller : e.buyer;
  return (
    <>
      <div className="page-head">
        <div style={{ minWidth: 0 }}>
          <Link to="/app/escrow" className="small">← Escrow</Link>
          <h1 style={{ marginTop: 4 }}>{e.title}</h1>
          <p className="muted">{e.ref} · {e.myRole === "buyer" ? "You're buying from" : "You're selling to"} {them.displayName} (@{them.handle})</p>
        </div>
      </div>
      <div className="grid grid-2" style={{ alignItems: "start" }}>
        <div className="stack" style={{ gap: 16 }}>
          <div className="card stack" style={{ gap: 14 }}>
            <div className="row between wrap" style={{ alignItems: "baseline", gap: 8 }}>
              <span className="num" style={{ fontSize: 30, fontWeight: 750 }}>{money(e.amount, e.currency)}</span>
              <StatusTag status={e.status} />
            </div>
            <Steps e={e} />
            <div className={`escrow-owner ${e.ownership.fundsWith}`}>
              <div className="label">Where the money is</div>
              <p style={{ margin: "4px 0 0" }}>{e.ownership.text}</p>
            </div>
            <dl className="kv escrow-facts">
              <div><dt>Buyer</dt><dd>@{e.buyer.handle}</dd></div>
              <div><dt>Seller</dt><dd>@{e.seller.handle}</dd></div>
              <div><dt>Owner of the deal</dt><dd>@{e.ownership.owner.handle}{e.iCreated ? " (you)" : ""}</dd></div>
              <div><dt>Held now</dt><dd className="num">{money(e.held, e.currency)}</dd></div>
              {Number(e.released) > 0 && <div><dt>Released</dt><dd className="num">{money(e.released, e.currency)}</dd></div>}
              {Number(e.refunded) > 0 && <div><dt>Refunded</dt><dd className="num">{money(e.refunded, e.currency)}</dd></div>}
              {Number(e.fees) > 0 && <div><dt>Escrow fee</dt><dd className="num">{money(e.fees, e.currency)}</dd></div>}
              <div><dt>Deliver by</dt><dd>{e.deliverBy ? e.deliverBy.slice(0, 10) : "No date set"}</dd></div>
              <div><dt>Checking time</dt><dd>{e.inspectionDays} day{e.inspectionDays === 1 ? "" : "s"}</dd></div>
              {e.autoReleaseAt && <div><dt>Released by itself on</dt><dd>{e.autoReleaseAt.slice(0, 10)}</dd></div>}
            </dl>
            {e.description && (
              <div>
                <div className="label">Terms</div>
                <p className="small" style={{ margin: "4px 0 0", whiteSpace: "pre-wrap" }}>{e.description}</p>
              </div>
            )}
            {e.dispute && (
              <div className="banner small" role="status">
                <span><b>In dispute</b> (raised by the {e.dispute.by}): {e.dispute.reason}{e.status === "disputed" ? " Aurex will decide how the held money is split. Add your side in the notes." : ""}</span>
              </div>
            )}
            {e.resolution && <p className="small" style={{ margin: 0 }}><b>Aurex's decision:</b> {e.resolution}</p>}
            {e.actions.filter((a) => a !== "note").length > 0 && (
              <div className="row wrap" style={{ gap: 8 }}>
                {has("accept") && <button className="btn" disabled={!!busy} onClick={() => void act("accept", {}, "Deal accepted")}>Accept the deal</button>}
                {has("decline") && <button className="btn ghost" disabled={!!busy} onClick={() => void act("decline", {}, "Deal declined")}>Decline</button>}
                {has("fund") && <button className="btn" disabled={!!busy} onClick={() => void act("fund", {}, "Funded: the money is held in escrow")}>Fund {money(e.amount, e.currency)}</button>}
                {has("deliver") && <button className="btn" disabled={!!busy} onClick={() => setDialog("deliver")}>Mark delivered</button>}
                {has("release") && <button className="btn" disabled={!!busy} onClick={() => { setAmount(e.held); setDialog("release"); }}>Release to seller</button>}
                {has("refund") && <button className="btn secondary" disabled={!!busy} onClick={() => { setAmount(e.held); setDialog("refund"); }}>Refund buyer</button>}
                {has("claim_refund") && <button className="btn secondary" disabled={!!busy} onClick={() => void act("claim-refund", {}, "Refunded to your wallet")}>Not delivered: get a refund</button>}
                {has("dispute") && <button className="btn ghost" disabled={!!busy} onClick={() => setDialog("dispute")}>Raise a dispute</button>}
                {has("cancel") && <button className="btn ghost" disabled={!!busy} onClick={() => void act("cancel", {}, "Deal cancelled")}>Cancel deal</button>}
              </div>
            )}
          </div>
        </div>
        <div className="card stack" style={{ gap: 12 }}>
          <h2>Timeline</h2>
          <ol className="escrow-timeline">
            {(e.events ?? []).map((ev) => (
              <li key={ev.id} className={ev.kind}>
                <div className="small">
                  <b>{ev.who === "aurex" ? "Aurex" : ev.who === "admin" ? "Aurex support" : `${ev.who === "buyer" ? "Buyer" : "Seller"}${(ev.who === "buyer") === (e.myRole === "buyer") ? " (you)" : ""}`}</b> {EVENT_TEXT[ev.kind] ?? ev.kind}
                  {ev.amount && <span className="num"> · {money(ev.amount, e.currency)}</span>}
                </div>
                {ev.message && <div className="small muted" style={{ whiteSpace: "pre-wrap" }}>{ev.message}</div>}
                <div className="faint xs">{timeAgo(ev.at)}</div>
              </li>
            ))}
          </ol>
          {has("note") && (
            <form className="row" style={{ gap: 8, alignItems: "flex-end" }} onSubmit={(ev) => { ev.preventDefault(); if (note.trim()) void act("notes", { text: note.trim() }, "Note added").then(() => setNote("")); }}>
              <Field label="Add a note for both of you">
                <input id="escrow-note" className="input" value={note} onChange={(ev) => setNote(ev.target.value)} maxLength={1000} placeholder="Tracking number, meeting place, photos sent…" />
              </Field>
              <button className="btn ghost sm" disabled={!note.trim() || !!busy}>Add</button>
            </form>
          )}
        </div>
      </div>

      {dialog === "deliver" && (
        <Modal title="Mark delivered" onClose={() => setDialog(null)}>
          <form className="stack" onSubmit={(ev) => { ev.preventDefault(); void act("deliver", { note: text.trim() || undefined }, "Marked delivered"); }}>
            <p className="small muted" style={{ margin: 0 }}>The buyer then has {e.inspectionDays} day{e.inspectionDays === 1 ? "" : "s"} to check it. If they don't release it or raise a dispute by then, the money is released to you.</p>
            <Field label="How it was delivered (optional)"><input id="escrow-deliver-note" className="input" value={text} onChange={(ev) => setText(ev.target.value)} maxLength={1000} placeholder="Collected at Sarit Centre, tracking number…" /></Field>
            <button className="btn" disabled={!!busy} style={{ alignSelf: "flex-start" }}>Mark delivered</button>
          </form>
        </Modal>
      )}
      {(dialog === "release" || dialog === "refund") && (
        <Modal title={dialog === "release" ? "Release to the seller" : "Refund the buyer"} onClose={() => setDialog(null)}>
          <form className="stack" onSubmit={(ev) => { ev.preventDefault(); void act(dialog, { amount }, dialog === "release" ? "Released to the seller" : "Refunded to the buyer"); }}>
            <p className="small muted" style={{ margin: 0 }}>
              {dialog === "release"
                ? `Only release once you have what you paid for. Money released to @${e.seller.handle} can't be taken back by Aurex.`
                : `The money goes back to @${e.buyer.handle}'s wallet straight away.`}{" "}
              {money(e.held, e.currency)} is held; you can {dialog} part of it.
            </p>
            <Field label={`Amount (${e.currency})`}>
              <input id="escrow-move-amount" className="input num" inputMode="decimal" value={amount} onChange={(ev) => setAmount(ev.target.value.replace(/[^\d.]/g, ""))} required />
            </Field>
            {dialog === "release" && e.feeBps > 0 && Number(amount) > 0 && <p className="faint small" style={{ margin: 0 }}>The seller receives {money((Number(amount) * (1 - e.feeBps / 10_000)).toFixed(2), e.currency)} after the escrow fee.</p>}
            <button className="btn" disabled={!!busy || !Number(amount)} style={{ alignSelf: "flex-start" }}>{dialog === "release" ? `Release ${amount ? money(amount, e.currency) : ""}` : `Refund ${amount ? money(amount, e.currency) : ""}`}</button>
          </form>
        </Modal>
      )}
      {dialog === "dispute" && (
        <Modal title="Raise a dispute" onClose={() => setDialog(null)}>
          <form className="stack" onSubmit={(ev) => { ev.preventDefault(); void act("dispute", { reason: text.trim() }, "Dispute raised: the money stays held"); }}>
            <p className="small muted" style={{ margin: 0 }}>The money stays held and nothing is released by itself. Aurex looks at both sides and decides how it's split. Try talking to @{them.handle} first; most problems are sorted that way.</p>
            <Field label="What went wrong"><textarea id="escrow-dispute" className="input" rows={4} value={text} onChange={(ev) => setText(ev.target.value)} minLength={10} maxLength={1000} required /></Field>
            <button className="btn" disabled={!!busy || text.trim().length < 10} style={{ alignSelf: "flex-start" }}>Raise dispute</button>
          </form>
        </Modal>
      )}
    </>
  );
}
