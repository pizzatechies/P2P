import { existsSync } from "node:fs";
import { proRoutes } from "./routes/pro.js";
import { supportRoutes } from "./routes/support.js";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import { ZodError } from "zod";
import type { Config } from "./config.js";
import type { Ctx } from "./context.js";
import { openDb, type DB } from "./db/index.js";
import { HttpError } from "./lib/errors.js";
import { rateLimit } from "./lib/rateLimit.js";
import { appCors, csrfGuard, loadSession, originGuard } from "./middleware/auth.js";
import { accountRoutes } from "./routes/account.js";
import { adminRoutes } from "./routes/admin.js";
import { aiRoutes } from "./routes/ai.js";
import { authRoutes } from "./routes/auth.js";
import { connectionRoutes } from "./routes/connections.js";
import { learnRoutes } from "./routes/learn.js";
import { metaRoutes } from "./routes/meta.js";
import { paymentRoutes } from "./routes/payments.js";
import { publicRoutes } from "./routes/public.js";
import { settingsRoutes } from "./routes/settings.js";
import { tradingRoutes } from "./routes/trading.js";
import { webhookRoutes } from "./routes/webhooks.js";
import { cardRoutes } from "./routes/cards.js";
import { escrowRoutes } from "./routes/escrow.js";
import { walletRoutes } from "./routes/wallets.js";
import { tapRoutes } from "./routes/tap.js";
import { rekeySecrets } from "./services/rekey.js";
import { assignMissingAccountNumbers } from "./services/users.js";
import { backfillFills } from "./services/trading/records.js";
import { sealAtStartup } from "./services/integrity.js";

/** Strips secrets that can appear in URLs (the M-Pesa callback token) before anything is logged. */
export function redactUrl(url: string) {
  return url.replace(/(\/api\/webhooks\/mpesa\/)[^/?#]+/, "$1[redacted]");
}

const PERMISSIONS_POLICY = [
  "accelerometer=()",
  "camera=()",
  "display-capture=()",
  "geolocation=()",
  "gyroscope=()",
  "hid=()",
  "magnetometer=()",
  "microphone=()",
  "midi=()",
  "payment=()",
  "serial=()",
  "usb=()",
  "interest-cohort=()",
  "browsing-topics=()",
].join(", ");

export interface App {
  app: express.Express;
  ctx: Ctx;
}

export function createApp(config: Config, db: DB = openDb(config.DATABASE_PATH)): App {
  const ctx: Ctx = { config, db };
  const app = express();

  const rekey = rekeySecrets(ctx);
  assignMissingAccountNumbers(ctx);
  backfillFills(ctx);
  const sealing = sealAtStartup(ctx);
  for (const [chain, state] of Object.entries(sealing)) {
    if (state === "broken") console.error(`[integrity] the ${chain === "journals" ? "ledger" : "audit log"} chain doesn't verify: records may have been changed outside Aurex`);
    else if (state !== "ok") console.log(`[integrity] ${chain} ${state}`);
  }
  if (rekey.rekeyed || rekey.unreadable) {
    console.warn(`[security] re-encrypted ${rekey.rekeyed} secret(s) with the current MASTER_KEY; ${rekey.unreadable} could not be read with any configured key`);
  }

  app.disable("x-powered-by");
  // Cloudflare Turnstile's script and challenge frame, allowed only when bot protection is on.
  const turnstile = Boolean(config.TURNSTILE_SITE_KEY && config.TURNSTILE_SECRET_KEY);
  const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";
  // Smile ID's camera component (live selfies): it loads its face-detection code and model from
  // web-models.smileidentity.com, runs WebAssembly, and its animations fetch a WebAssembly player from
  // jsdelivr or unpkg (and the animation itself from a data: URL). Allowed, with the camera, only when
  // live selfies are on.
  const liveSelfie = Boolean(config.SMILEID_LIVENESS && config.SMILEID_PARTNER_ID && config.SMILEID_API_KEY);
  const SMILE_MODELS = "https://web-models.smileidentity.com";
  // Aurex cards show the card number in Stripe's own secure fields (Stripe.js and its frames).
  const cardFields = Boolean(config.cardIssuer === "stripe" && config.STRIPE_PUBLISHABLE_KEY);
  const STRIPE_JS = "https://js.stripe.com";
  if (config.TRUST_PROXY) app.set("trust proxy", 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          "default-src": ["'self'"],
          "script-src": ["'self'", ...(turnstile ? [TURNSTILE_ORIGIN] : []), ...(liveSelfie ? ["'wasm-unsafe-eval'", SMILE_MODELS] : []), ...(cardFields ? [STRIPE_JS] : [])],
          "script-src-attr": ["'none'"],
          // (data: for the component's own animation, which it fetches from an inline data: URL.)
          "connect-src": ["'self'", ...(liveSelfie ? [SMILE_MODELS, "https://cdn.jsdelivr.net", "https://unpkg.com", "data:"] : []), ...(cardFields ? ["https://api.stripe.com"] : [])],
          "img-src": ["'self'", "data:", ...(liveSelfie ? ["blob:"] : [])],
          "media-src": ["'self'"],
          "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
          "font-src": ["'self'", "https://fonts.gstatic.com"],
          "object-src": ["'none'"],
          "base-uri": ["'self'"],
          "form-action": ["'self'"],
          "frame-ancestors": ["'none'"],
          "frame-src": turnstile || cardFields ? [...(turnstile ? [TURNSTILE_ORIGIN] : []), ...(cardFields ? [STRIPE_JS] : [])] : ["'none'"],
          "worker-src": ["'self'"],
          "manifest-src": ["'self'"],
          // Only force HTTPS sub-requests in production; in development it breaks plain-HTTP access
          // from other devices on the network (e.g. testing on a phone via http://192.168.x.x).
          "upgrade-insecure-requests": config.isProd ? [] : null,
        },
      },
      crossOriginEmbedderPolicy: false,
      // Two years, every subdomain, and eligible for browsers' built-in HTTPS-only list.
      strictTransportSecurity: config.isProd ? { maxAge: 63_072_000, includeSubDomains: true, preload: true } : false,
      referrerPolicy: { policy: "no-referrer" },
      xFrameOptions: { action: "deny" },
    }),
  );
  const permissions = liveSelfie ? PERMISSIONS_POLICY.replace("camera=()", "camera=(self)") : PERMISSIONS_POLICY;
  app.use((_req, res, next) => {
    res.setHeader("Permissions-Policy", permissions);
    next();
  });

  // Vulnerability disclosure contact (RFC 9116).
  app.get("/.well-known/security.txt", (_req, res) => {
    const expires = new Date(Date.now() + 180 * 86_400_000).toISOString();
    res
      .type("text/plain")
      .send(
        `Contact: ${new URL("/security", config.APP_URL).toString()}\nContact: https://github.com/pizzatechies/P2P/security/advisories/new\nExpires: ${expires}\nPreferred-Languages: en\nPolicy: https://github.com/pizzatechies/P2P/blob/claude/gifted-ritchie-8xzdk9/SECURITY.md\n`,
      );
  });

  // Webhooks need the exact raw bytes for signature verification, so they're mounted before the
  // JSON parser and don't go through session/CSRF middleware.
  // Nothing from the API may be stored by browsers or shared caches (balances, keys, sessions).
  app.use("/api", (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  app.use(
    "/api/webhooks",
    rateLimit({ name: "webhooks", windowMs: 60_000, max: config.isTest ? 100_000 : 120 }),
    express.raw({ type: "*/*", limit: "1mb" }),
    webhookRoutes(ctx),
  );

  // A live selfie capture is several MB: its route parses its own body with a larger limit.
  // Routes that take bigger bodies parse them themselves, with their own limits.
  const OWN_BODY_PARSER = new Set(["/api/account/verification/liveness", "/api/admin/sanctions/own-list"]);
  app.use(express.json({ limit: "256kb", strict: true, type: (req) => !OWN_BODY_PARSER.has(String(req.url).split("?")[0]) && /^application\/json\b/i.test(String(req.headers["content-type"] ?? "")) }));
  app.use("/api", rateLimit({ name: "api", windowMs: 60_000, max: config.isTest ? 100_000 : 600 }));
  app.use("/api", appCors(ctx), originGuard(ctx), loadSession(ctx), csrfGuard);

  app.get("/api/health", (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));
  app.use("/api", metaRoutes(ctx));
  app.use("/api/auth", authRoutes(ctx));
  app.use("/api/public", publicRoutes(ctx));
  app.use("/api/settings", settingsRoutes(ctx));
  app.use("/api/account", accountRoutes(ctx));
  app.use("/api/payments", paymentRoutes(ctx));
  app.use("/api/cards", cardRoutes(ctx));
  app.use("/api/escrow", escrowRoutes(ctx));
  app.use("/api/wallets", walletRoutes(ctx));
  app.use("/api/tap", tapRoutes(ctx));
  app.use("/api/connections", connectionRoutes(ctx));
  app.use("/api/ai", aiRoutes(ctx));
  app.use("/api/trading", tradingRoutes(ctx));
  app.use("/api/learn", learnRoutes(ctx));
  app.use("/api/pro", proRoutes(ctx));
  app.use("/api/support", supportRoutes(ctx));
  app.use("/api/admin", adminRoutes(ctx));

  app.use("/api", (_req, _res, next) => next(new HttpError(404, "not_found", "No such endpoint")));

  // In production the API also serves the built web app.
  const here = dirname(fileURLToPath(import.meta.url));
  const webDist = [resolve(here, "../../web/dist"), resolve(process.cwd(), "web/dist")].find((p) =>
    existsSync(join(p, "index.html")),
  );
  if (webDist) {
    app.use(express.static(webDist, { index: false, maxAge: "1h" }));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(join(webDist, "index.html")));
  }

  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    }
    if (err instanceof ZodError) {
      return res.status(400).json({ error: { code: "bad_request", message: "Invalid request", details: err.issues } });
    }
    const status = (err as { status?: number; statusCode?: number })?.status ?? (err as { statusCode?: number })?.statusCode;
    if (status && status >= 400 && status < 500) {
      // e.g. malformed JSON from express.json()
      return res.status(status).json({ error: { code: "bad_request", message: (err as Error).message } });
    }
    console.error(`[error] ${req.method} ${redactUrl(req.originalUrl)}`, err);
    res.status(500).json({ error: { code: "internal", message: "Something went wrong on our side" } });
  });

  return { app, ctx };
}
