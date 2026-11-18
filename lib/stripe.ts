import Stripe from "stripe";
import { config } from "./config";

let client: Stripe | null = null;

export function stripe(): Stripe {
  if (!config.stripeSecretKey) throw new Error("STRIPE_SECRET_KEY is not set (app is in demo payment mode)");
  if (!client) client = new Stripe(config.stripeSecretKey);
  return client;
}
