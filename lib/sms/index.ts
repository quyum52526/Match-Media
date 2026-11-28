import "server-only";
import type { SmsProvider } from "./provider";
import { MockSmsProvider } from "./providers/mock";
import { SslWirelessProvider } from "./providers/sslwireless";

export type { SmsProvider } from "./provider";

const PROVIDERS: Record<string, SmsProvider> = {
  mock: new MockSmsProvider(),
  sslwireless: new SslWirelessProvider(),
};

/**
 * The active SMS provider. Defaults to the mock (dev-safe: logs to the console)
 * so the app runs without credentials; set SMS_PROVIDER=sslwireless to send real
 * messages. Mirrors getGateway() in lib/billing/gateway.ts.
 */
export const DEFAULT_SMS_PROVIDER = process.env.SMS_PROVIDER ?? "mock";

let warnedMockInProd = false;

export function getSmsProvider(name: string = DEFAULT_SMS_PROVIDER): SmsProvider {
  const provider = PROVIDERS[name.trim().toLowerCase()];
  if (!provider) throw new Error(`Unknown SMS provider: ${name}`);
  // The mock "succeeds" by logging the code, so a production deploy that forgot
  // SMS_PROVIDER would silently never deliver an OTP. Keep it working (dev and
  // preview rely on it) but make the misconfiguration loud in the logs.
  if (
    provider.name === "mock" &&
    process.env.NODE_ENV === "production" &&
    !warnedMockInProd
  ) {
    warnedMockInProd = true;
    console.warn(
      '[SMS] SMS_PROVIDER is "mock" in production: OTP codes are logged, not sent. ' +
        'Set SMS_PROVIDER="sslwireless" with SSLSMS_API_TOKEN and SSLSMS_SID.',
    );
  }
  return provider;
}
