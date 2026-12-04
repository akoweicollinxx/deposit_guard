// Central configuration, read from environment variables.
// Everything has a sensible default so the app runs in demo mode with no setup.

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export type DepositTier = { upToPence: number | null; pct: number };

/**
 * DEPOSIT_TIERS format: "3000:10,*:20"
 *   → orders up to £30.00 pay 10%, everything above pays 20%.
 * Use "*:20" for a flat 20%.
 */
function parseTiers(raw: string | undefined): DepositTier[] {
  const src = raw?.trim() || "3000:10,*:20";
  const tiers = src.split(",").map((part) => {
    const [limit, pct] = part.split(":").map((s) => s.trim());
    return {
      upToPence: limit === "*" ? null : Number(limit),
      pct: Number(pct),
    };
  });
  if (tiers.some((t) => !Number.isFinite(t.pct) || (t.upToPence !== null && !Number.isFinite(t.upToPence)))) {
    throw new Error(`Invalid DEPOSIT_TIERS value: "${src}"`);
  }
  return tiers.sort((a, b) => (a.upToPence ?? Infinity) - (b.upToPence ?? Infinity));
}

export const config = {
  restaurantName: process.env.RESTAURANT_NAME || "Demo Kitchen",
  restaurantPhone: process.env.RESTAURANT_PHONE || "",
  baseUrl: (process.env.APP_BASE_URL || "http://localhost:3000").replace(/\/$/, ""),
  timezone: process.env.TIMEZONE || "Europe/London",
  currency: (process.env.CURRENCY || "gbp").toLowerCase(),

  staffPasscode: process.env.STAFF_PASSCODE || "1234",
  sessionSecret: process.env.SESSION_SECRET || "change-me-in-production",
  cronSecret: process.env.CRON_SECRET || "",

  depositTiers: parseTiers(process.env.DEPOSIT_TIERS),
  minDepositPence: num("MIN_DEPOSIT_PENCE", 200),
  /** Minutes the customer has to pay before the order is released. Stripe Checkout minimum is 30. */
  holdMinutes: Math.max(30, num("HOLD_MINUTES", 30)),
  /** Send the pickup reminder this many minutes before pickup. */
  reminderMinutes: num("REMINDER_MINUTES", 45),
  /** Card-hold mode: % of the order total to capture when the customer doesn't show. */
  noShowCapturePct: num("NO_SHOW_CAPTURE_PCT", 100),

  stripeSecretKey: process.env.STRIPE_SECRET_KEY || "",
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET || "",

  /** "clicksend" (app sends texts via ClickSend), "make" (Make.com sends WhatsApp + SMS),
   *  "twilio" (app sends via Twilio) or "demo" (log only).
   *  Left blank, it is picked from whichever credentials are set. */
  messagingProvider: pickProvider(),
  makeWebhookUrl: process.env.MAKE_WEBHOOK_URL || "",
  /** WhatsApp is only offered when the provider can actually send it. */
  whatsappEnabled: whatsappAvailable(),
  /** Channel pre-selected on the order form. Always "sms" when WhatsApp isn't available. */
  defaultChannel: pickDefaultChannel(),
  /** If a WhatsApp message can't be delivered (e.g. number not on WhatsApp), send it as a text instead. */
  smsFallback: process.env.SMS_FALLBACK !== "false",

  clicksendUsername: process.env.CLICKSEND_USERNAME || "",
  clicksendApiKey: process.env.CLICKSEND_API_KEY || "",
  clicksendApiUrl: (process.env.CLICKSEND_API_URL || "https://rest.clicksend.com/v3").replace(/\/$/, ""),
  /**
   * Who the text appears to come from: the restaurant's name (up to 11 letters/numbers,
   * e.g. "MamasKitch") or its own mobile number verified in ClickSend (e.g. +447700900123).
   * Defaults to the restaurant name, shortened.
   */
  smsSender: process.env.SMS_SENDER || "",

  twilioSid: process.env.TWILIO_ACCOUNT_SID || "",
  twilioToken: process.env.TWILIO_AUTH_TOKEN || "",
  /** SMS sender: a UK mobile number or an alphanumeric sender ID like "MamasKitch". */
  twilioFrom: process.env.TWILIO_FROM || "",
  /** WhatsApp sender registered with Twilio, e.g. +447… (only used by the "twilio" provider). */
  twilioWhatsappFrom: process.env.TWILIO_WHATSAPP_FROM || "",

  /** Optional: also message new paid orders to the kitchen. */
  kitchenPhone: process.env.KITCHEN_PHONE || "",
  kitchenChannel: (process.env.KITCHEN_CHANNEL === "whatsapp" ? "whatsapp" : "sms") as "whatsapp" | "sms",

  databasePath: process.env.DATABASE_PATH || "./data/depositguard.db",
};

export const isDemoPayments = () => !config.stripeSecretKey;
export const isDemoMessaging = () => config.messagingProvider === "demo";

export type MessagingProvider = "clicksend" | "make" | "twilio" | "demo";

function pickProvider(): MessagingProvider {
  const explicit = process.env.MESSAGING_PROVIDER;
  if (explicit === "clicksend" || explicit === "make" || explicit === "twilio" || explicit === "demo") return explicit;
  if (process.env.CLICKSEND_USERNAME && process.env.CLICKSEND_API_KEY) return "clicksend";
  if (process.env.MAKE_WEBHOOK_URL) return "make";
  if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) return "twilio";
  return "demo";
}

function whatsappAvailable(): boolean {
  const p = pickProvider();
  if (p === "make") return true;
  if (p === "twilio") return !!process.env.TWILIO_WHATSAPP_FROM;
  if (p === "demo") return process.env.WHATSAPP_ENABLED === "true";
  return false; // ClickSend: texts only
}

function pickDefaultChannel(): "whatsapp" | "sms" | "both" {
  if (!whatsappAvailable()) return "sms";
  const c = process.env.DEFAULT_CHANNEL;
  return c === "sms" || c === "both" || c === "whatsapp" ? c : "whatsapp";
}
