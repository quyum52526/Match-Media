// SSL Wireless SMS provider — the same vendor family as the SSLCommerz payment
// gateway already wired in lib/billing/gateways/sslcommerz.ts.
//
// Config is env-driven and validated lazily so the app boots without creds (dev
// uses the mock provider). Set SMS_PROVIDER=sslwireless + the creds below to go
// live. The HTTP shape follows SSL Wireless's "SMS API v3" single-text endpoint;
// adjust the field names to match your account's API doc if they differ.
import "server-only";
import { randomBytes } from "node:crypto";
import type { SmsProvider } from "../provider";

interface SslSmsConfig {
  apiToken: string;
  sid: string;
  apiUrl: string;
}

function config(): SslSmsConfig {
  const apiToken = process.env.SSLSMS_API_TOKEN;
  const sid = process.env.SSLSMS_SID;
  if (!apiToken || !sid) {
    throw new Error(
      "SSL Wireless SMS not configured: set SSLSMS_API_TOKEN and SSLSMS_SID",
    );
  }
  return {
    apiToken,
    sid,
    apiUrl:
      process.env.SSLSMS_API_URL ??
      "https://smsplus.sslwireless.com/api/v3/send-sms",
  };
}

const REQUEST_TIMEOUT_MS = 10_000;

/**
 * Per-request customer SMS id. SSL Wireless requires it unique per account and
 * caps it at 20 chars; a bare timestamp collides when two OTPs go out in the
 * same millisecond, so append random hex. "MM" + 13 + 5 = 20 chars.
 */
function csmsId(): string {
  return `MM${Date.now()}${randomBytes(3).toString("hex").slice(0, 5)}`;
}

export class SslWirelessProvider implements SmsProvider {
  readonly name = "sslwireless";

  async send(to: string, text: string): Promise<void> {
    const cfg = config();
    const res = await fetch(cfg.apiUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        api_token: cfg.apiToken,
        sid: cfg.sid,
        // Callers pass the normalized 8801XXXXXXXXX form (normalizeBdMobile).
        msisdn: to,
        sms: text,
        csms_id: csmsId(),
      }),
      // A hung gateway must not hang the server action.
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) {
      throw new Error(`SSL Wireless SMS HTTP ${res.status}`);
    }
    const data = (await res.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    // SSL Wireless answers HTTP 200 even for rejected messages and signals the
    // outcome in the body, so require an explicit SUCCESS. A missing or
    // unparseable body is treated as failure, never as "probably sent".
    if (!data || data.status !== "SUCCESS") {
      throw new Error(
        `SSL Wireless SMS rejected: ${String(
          data?.error_message || data?.status_code || data?.status || "no response body",
        )}`,
      );
    }
  }
}
