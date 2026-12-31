/**
 * Pure state/validation helpers for CareerLens's 6-box email OTP input.
 * Uses strictly erasable TypeScript syntax so Node's built-in test runner
 * can import and test this module directly without additional tooling.
 */

export const OTP_LENGTH = 6;
export const RESEND_COOLDOWN_SECONDS = 30;
export const OTP_PATTERN = /^\d{6}$/;

export type OtpErrorKind = "invalid" | "expired" | "incorrect";

export interface OtpUpdateResult {
  digits: string[];
  focusIndex: number;
}

export const OTP_ERROR_MESSAGES: Record<OtpErrorKind, string> = {
  invalid: "The verification code format is invalid. Please enter 6 digits.",
  expired:
    "This verification code has expired. Please request a new code and try again.",
  incorrect:
    "That verification code is incorrect. Please check your email and try again.",
};

export function createEmptyOtpDigits(): string[] {
  return Array.from({ length: OTP_LENGTH }, () => "");
}

export function joinOtpDigits(digits: readonly string[]): string {
  return digits.join("");
}

export function isValidOtpCode(code: string): boolean {
  return OTP_PATTERN.test(code);
}

export function validateOtpDigits(
  digits: readonly string[]
): string | undefined {
  if (!isValidOtpCode(joinOtpDigits(digits))) {
    return "Please enter all 6 digits of the verification code.";
  }
  return undefined;
}

export function getFirstEmptyOtpIndex(digits: readonly string[]): number {
  const emptyIndex = digits.findIndex((digit) => digit.length === 0);
  return emptyIndex === -1 ? OTP_LENGTH - 1 : emptyIndex;
}

export function applyOtpPaste(
  digits: readonly string[],
  index: number,
  rawText: string
): OtpUpdateResult {
  const cleaned = rawText.replace(/\D/g, "");
  const next = [...digits];
  if (cleaned.length === 0) {
    return { digits: next, focusIndex: index };
  }

  if (cleaned.length >= OTP_LENGTH) {
    const full = cleaned.slice(0, OTP_LENGTH);
    for (let i = 0; i < OTP_LENGTH; i += 1) {
      next[i] = full[i];
    }
    return { digits: next, focusIndex: OTP_LENGTH - 1 };
  }

  let cursor = Math.max(0, Math.min(index, OTP_LENGTH - 1));
  for (let i = 0; i < cleaned.length && cursor < OTP_LENGTH; i += 1) {
    next[cursor] = cleaned[i];
    cursor += 1;
  }

  return {
    digits: next,
    focusIndex: Math.min(cursor, OTP_LENGTH - 1),
  };
}

export function applyOtpInputChange(
  digits: readonly string[],
  index: number,
  rawValue: string
): OtpUpdateResult {
  const safeIndex = Math.max(0, Math.min(index, OTP_LENGTH - 1));
  const cleaned = rawValue.replace(/\D/g, "");
  const next = [...digits];

  if (cleaned.length === 0) {
    next[safeIndex] = "";
    return { digits: next, focusIndex: safeIndex };
  }

  if (cleaned.length === 1) {
    next[safeIndex] = cleaned;
    return {
      digits: next,
      focusIndex: Math.min(safeIndex + 1, OTP_LENGTH - 1),
    };
  }

  const prev = digits[safeIndex] ?? "";
  if (
    cleaned.length === 2 &&
    prev.length === 1 &&
    (cleaned[0] === prev || cleaned[1] === prev)
  ) {
    next[safeIndex] = cleaned[0] === prev ? cleaned[1] : cleaned[0];
    return {
      digits: next,
      focusIndex: Math.min(safeIndex + 1, OTP_LENGTH - 1),
    };
  }

  return applyOtpPaste(digits, safeIndex, cleaned);
}

export function applyOtpKeyDown(
  digits: readonly string[],
  index: number,
  key: string
): OtpUpdateResult | null {
  const safeIndex = Math.max(0, Math.min(index, OTP_LENGTH - 1));

  if (key === "Backspace") {
    const next = [...digits];
    if (next[safeIndex]) {
      next[safeIndex] = "";
      return { digits: next, focusIndex: safeIndex };
    }
    if (safeIndex > 0) {
      next[safeIndex - 1] = "";
      return { digits: next, focusIndex: safeIndex - 1 };
    }
    return { digits: next, focusIndex: 0 };
  }

  if (key === "Delete") {
    const next = [...digits];
    next[safeIndex] = "";
    return { digits: next, focusIndex: safeIndex };
  }

  if (key === "ArrowLeft") {
    return { digits: [...digits], focusIndex: Math.max(0, safeIndex - 1) };
  }

  if (key === "ArrowRight") {
    return {
      digits: [...digits],
      focusIndex: Math.min(OTP_LENGTH - 1, safeIndex + 1),
    };
  }

  if (key === "Home") {
    return { digits: [...digits], focusIndex: 0 };
  }

  if (key === "End") {
    return { digits: [...digits], focusIndex: OTP_LENGTH - 1 };
  }

  return null;
}

export function canResendOtp(secondsLeft: number, isBusy: boolean): boolean {
  return secondsLeft <= 0 && !isBusy;
}

export function tickResendCooldown(secondsLeft: number): number {
  return secondsLeft <= 1 ? 0 : secondsLeft - 1;
}

export function resolveOtpServerError(
  serverError?: string | null,
  otpErrorKind?: OtpErrorKind | null
): string | null {
  const trimmed = serverError?.trim() ?? "";
  if (trimmed) return trimmed;
  if (otpErrorKind) return OTP_ERROR_MESSAGES[otpErrorKind];
  return null;
}
