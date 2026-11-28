"use server";

import { randomInt } from "node:crypto";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getViewerId } from "@/lib/session";
import { getSmsProvider } from "@/lib/sms";
import { isFeatureEnabled } from "@/lib/featureFlags";
import { normalizeBdMobile } from "@/lib/utils";

// Tunables for the OTP lifecycle.
const CODE_TTL_MS = 5 * 60 * 1000; // a code is valid for 5 minutes
const RESEND_COOLDOWN_MS = 60 * 1000; // ≥60s between sends
const MAX_ATTEMPTS = 5; // wrong-code guesses before the code is locked
// Hourly send caps. Every send costs money and lands on a real handset, so the
// per-minute cooldown alone is not enough: without these one account could send
// 60 SMS an hour, and several accounts could flood one victim's number.
const SEND_WINDOW_MS = 60 * 60 * 1000;
const MAX_SENDS_PER_USER_PER_WINDOW = 5;
const MAX_SENDS_PER_NUMBER_PER_WINDOW = 5;

/** Result codes the UI localizes under the `VerifyMobile.errors` namespace. */
export type SendOtpResult =
  | {
      ok: true;
      /**
       * True when ENABLE_SMS_OTP is off: no code was sent and the number is
       * already accepted, so the caller must skip the code-entry step entirely
       * rather than wait for an SMS that will never arrive.
       */
      bypassed?: boolean;
    }
  | {
      ok: false;
      error:
        | "UNAUTH"
        | "INVALID_NUMBER"
        | "NUMBER_TAKEN"
        | "RATE_LIMITED"
        | "SEND_FAILED"
        | "ALREADY";
    };

export type VerifyOtpResult =
  | { ok: true }
  | {
      ok: false;
      error:
        | "UNAUTH"
        | "NO_CODE"
        | "EXPIRED"
        | "TOO_MANY"
        | "INVALID"
        | "NUMBER_TAKEN";
    };

const VERIFY_PATH = "/[locale]/verify-mobile";

/** Six-digit numeric code from a CSPRNG (Math.random is predictable). */
function generateCode(): string {
  return String(randomInt(100000, 1000000));
}

/** True when `mobile` already belongs to another account (User.mobile is @unique). */
async function isNumberTaken(mobile: string, userId: string): Promise<boolean> {
  const owner = await prisma.user.findUnique({
    where: { mobile },
    select: { id: true },
  });
  return Boolean(owner && owner.id !== userId);
}

function isUniqueViolation(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
}

/**
 * Generate and send a fresh mobile OTP for the current user. `mobile` is the
 * number to verify; when omitted we reuse the one already on the account (the
 * resend case). Rate-limited to one send per RESEND_COOLDOWN_MS plus hourly caps
 * per account and per number. The plaintext code is never stored — only its
 * bcrypt hash — and never returned to the client (in dev the MockSmsProvider
 * logs it to the server console).
 */
export async function sendMobileOtp(mobile?: string): Promise<SendOtpResult> {
  const userId = await getViewerId();
  if (!userId) return { ok: false, error: "UNAUTH" };

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { mobile: true, isMobileVerified: true },
  });
  if (!user) return { ok: false, error: "UNAUTH" };
  if (user.isMobileVerified) return { ok: false, error: "ALREADY" };

  // Server actions accept arbitrary client input; never trust the type.
  const normalized = normalizeBdMobile(
    typeof mobile === "string" ? mobile : (user.mobile ?? ""),
  );
  if (!normalized) return { ok: false, error: "INVALID_NUMBER" };

  // Checked up front so the unique constraint on User.mobile never surfaces as
  // an unhandled P2002 (a 500), and so we never pay to SMS someone else's number.
  if (await isNumberTaken(normalized, userId)) {
    return { ok: false, error: "NUMBER_TAKEN" };
  }

  // SMS OTP disabled: record the number and accept it without a code.
  //
  // The format check above still runs (normalizeBdMobile enforces the
  // 88 01[3-9] XXXXXXXX shape), so we store a plausible number — but nothing
  // proves the user holds it. `isMobileVerified` consequently means "supplied"
  // rather than "proven" while this flag is off, which matters because that same
  // field gates messaging/calls and feeds trustScore. See lib/constants/featureFlags.ts.
  //
  // No MobileOtp row is created: there is no challenge to consume, and a stray
  // unconsumed row would let a later re-enable verify against a code that was
  // never sent.
  if (!(await isFeatureEnabled("ENABLE_SMS_OTP"))) {
    try {
      await prisma.user.update({
        where: { id: userId },
        data: { mobile: normalized, isMobileVerified: true },
      });
    } catch (e) {
      if (isUniqueViolation(e)) return { ok: false, error: "NUMBER_TAKEN" };
      throw e;
    }
    revalidatePath(VERIFY_PATH, "page");
    revalidatePath("/", "layout");
    return { ok: true, bypassed: true };
  }

  // Cooldown: refuse if the user got a code in the last minute.
  const recent = await prisma.mobileOtp.findFirst({
    where: { userId },
    orderBy: { lastSentAt: "desc" },
    select: { lastSentAt: true },
  });
  if (recent && Date.now() - recent.lastSentAt.getTime() < RESEND_COOLDOWN_MS) {
    return { ok: false, error: "RATE_LIMITED" };
  }

  // Hourly caps, per account and per destination number.
  const windowStart = new Date(Date.now() - SEND_WINDOW_MS);
  const [sendsByUser, sendsToNumber] = await Promise.all([
    prisma.mobileOtp.count({
      where: { userId, createdAt: { gte: windowStart } },
    }),
    prisma.mobileOtp.count({
      where: { mobile: normalized, createdAt: { gte: windowStart } },
    }),
  ]);
  if (
    sendsByUser >= MAX_SENDS_PER_USER_PER_WINDOW ||
    sendsToNumber >= MAX_SENDS_PER_NUMBER_PER_WINDOW
  ) {
    return { ok: false, error: "RATE_LIMITED" };
  }

  const code = generateCode();

  // Send BEFORE persisting, as the email flow does (lib/emailVerification.ts).
  // If delivery fails there is no code to enter: storing the challenge first
  // would start a cooldown against an SMS that never arrived, and reporting
  // ok:true would leave the user waiting on a code screen for nothing.
  try {
    await getSmsProvider().send(
      normalized,
      `Match Media: your verification code is ${code}. It expires in 5 minutes.`,
    );
  } catch (smsError) {
    console.error("OTP SMS send failed", smsError);
    return { ok: false, error: "SEND_FAILED" };
  }

  // Persist the number on the user and a fresh challenge, and retire any older
  // unconsumed codes so only the latest SMS is valid. Storing the mobile now
  // means a later resend works without re-entering it.
  try {
    await prisma.$transaction([
      prisma.mobileOtp.updateMany({
        where: { userId, consumedAt: null },
        data: { consumedAt: new Date() },
      }),
      prisma.user.update({
        where: { id: userId },
        data: { mobile: normalized },
      }),
      prisma.mobileOtp.create({
        data: {
          userId,
          mobile: normalized,
          codeHash: bcrypt.hashSync(code, 10),
          expiresAt: new Date(Date.now() + CODE_TTL_MS),
        },
      }),
    ]);
  } catch (e) {
    // Lost a race with another account claiming the same number.
    if (isUniqueViolation(e)) return { ok: false, error: "NUMBER_TAKEN" };
    throw e;
  }

  revalidatePath(VERIFY_PATH, "page");
  return { ok: true };
}

/**
 * Verify a submitted code against the latest unconsumed challenge. On success
 * marks the user verified and consumes the challenge so the code can't be
 * reused. Wrong codes increment `attempts`; after MAX_ATTEMPTS the code is dead
 * (the user must request a new one).
 */
export async function verifyMobileOtp(code: string): Promise<VerifyOtpResult> {
  const userId = await getViewerId();
  if (!userId) return { ok: false, error: "UNAUTH" };
  const submitted = typeof code === "string" ? code.trim() : "";

  // With SMS OTP off there is no challenge to check. Treat an already-accepted
  // number as success so a client still sitting on the code screen (flag flipped
  // mid-session, or a stale tab) can complete instead of failing on NO_CODE.
  if (!(await isFeatureEnabled("ENABLE_SMS_OTP"))) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { mobile: true, isMobileVerified: true },
    });
    if (user?.isMobileVerified) return { ok: true };
    if (!user?.mobile) return { ok: false, error: "NO_CODE" };
    await prisma.user.update({
      where: { id: userId },
      data: { isMobileVerified: true },
    });
    revalidatePath(VERIFY_PATH, "page");
    revalidatePath("/", "layout");
    return { ok: true };
  }

  const challenge = await prisma.mobileOtp.findFirst({
    where: { userId, consumedAt: null },
    orderBy: { createdAt: "desc" },
  });
  if (!challenge) return { ok: false, error: "NO_CODE" };
  if (challenge.expiresAt.getTime() < Date.now()) {
    return { ok: false, error: "EXPIRED" };
  }
  if (challenge.attempts >= MAX_ATTEMPTS) {
    return { ok: false, error: "TOO_MANY" };
  }

  // Reserve the attempt atomically BEFORE comparing, conditioned on the cap, so
  // parallel requests cannot all read attempts=4 and get extra guesses.
  const reserved = await prisma.mobileOtp.updateMany({
    where: {
      id: challenge.id,
      consumedAt: null,
      attempts: { lt: MAX_ATTEMPTS },
    },
    data: { attempts: { increment: 1 } },
  });
  if (reserved.count === 0) return { ok: false, error: "TOO_MANY" };

  if (
    !/^\d{6}$/.test(submitted) ||
    !bcrypt.compareSync(submitted, challenge.codeHash)
  ) {
    return { ok: false, error: "INVALID" };
  }

  // Verify the number the code was actually sent to (challenge.mobile), not
  // whatever happens to be on the user row now.
  try {
    await prisma.$transaction([
      prisma.user.update({
        where: { id: userId },
        data: { mobile: challenge.mobile, isMobileVerified: true },
      }),
      prisma.mobileOtp.update({
        where: { id: challenge.id },
        data: { consumedAt: new Date() },
      }),
    ]);
  } catch (e) {
    if (isUniqueViolation(e)) return { ok: false, error: "NUMBER_TAKEN" };
    throw e;
  }

  revalidatePath(VERIFY_PATH, "page");
  // isMobileVerified gates messaging/calls and the verify banner in the layout.
  revalidatePath("/", "layout");
  return { ok: true };
}
