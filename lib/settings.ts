import { config, isDemoPayments, isDemoMessaging, type DepositTier } from "./config";

/** The subset of config that's safe to send to the browser. */
export type ClientSettings = {
  restaurantName: string;
  tz: string;
  currency: string;
  tiers: DepositTier[];
  minDepositPence: number;
  holdMinutes: number;
  demoPayments: boolean;
  demoSms: boolean;
  messagingProvider: "clicksend" | "make" | "twilio" | "demo";
  whatsappEnabled: boolean;
  defaultChannel: "whatsapp" | "sms" | "both";
  smsFallback: boolean;
};

export function clientSettings(): ClientSettings {
  return {
    restaurantName: config.restaurantName,
    tz: config.timezone,
    currency: config.currency,
    tiers: config.depositTiers,
    minDepositPence: config.minDepositPence,
    holdMinutes: config.holdMinutes,
    demoPayments: isDemoPayments(),
    demoSms: isDemoMessaging(),
    messagingProvider: config.messagingProvider,
    whatsappEnabled: config.whatsappEnabled,
    defaultChannel: config.defaultChannel,
    smsFallback: config.smsFallback,
  };
}
