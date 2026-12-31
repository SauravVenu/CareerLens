import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  OTP_ERROR_MESSAGES,
  OTP_LENGTH,
  RESEND_COOLDOWN_SECONDS,
  applyOtpInputChange,
  applyOtpKeyDown,
  applyOtpPaste,
  canResendOtp,
  createEmptyOtpDigits,
  getFirstEmptyOtpIndex,
  isValidOtpCode,
  joinOtpDigits,
  resolveOtpServerError,
  tickResendCooldown,
  validateOtpDigits,
} from "./otpInputModel.ts";

describe("OTP digit entry", () => {
  it("initializes 6 empty digit slots", () => {
    const digits = createEmptyOtpDigits();
    assert.equal(digits.length, OTP_LENGTH);
    assert.deepEqual(digits, ["", "", "", "", "", ""]);
  });

  it("sets one digit and advances focus to the next box", () => {
    const step1 = applyOtpInputChange(createEmptyOtpDigits(), 0, "4");
    assert.deepEqual(step1.digits, ["4", "", "", "", "", ""]);
    assert.equal(step1.focusIndex, 1);

    const stepLast = applyOtpInputChange(["1", "2", "3", "4", "5", ""], 5, "6");
    assert.deepEqual(stepLast.digits, ["1", "2", "3", "4", "5", "6"]);
    assert.equal(stepLast.focusIndex, 5);
  });

  it("ignores non-numeric characters and clears when empty", () => {
    const nonDigit = applyOtpInputChange(["1", "", "", "", "", ""], 1, "a");
    assert.deepEqual(nonDigit.digits, ["1", "", "", "", "", ""]);
    assert.equal(nonDigit.focusIndex, 1);

    const cleared = applyOtpInputChange(["1", "2", "", "", "", ""], 1, "");
    assert.deepEqual(cleared.digits, ["1", "", "", "", "", ""]);
    assert.equal(cleared.focusIndex, 1);
  });

  it("replaces an existing digit cleanly when overwriting a filled box", () => {
    const overwriteAfter = applyOtpInputChange(["1", "2", "", "", "", ""], 1, "29");
    assert.deepEqual(overwriteAfter.digits, ["1", "9", "", "", "", ""]);
    assert.equal(overwriteAfter.focusIndex, 2);

    const overwriteBefore = applyOtpInputChange(["1", "2", "", "", "", ""], 1, "72");
    assert.deepEqual(overwriteBefore.digits, ["1", "7", "", "", "", ""]);
    assert.equal(overwriteBefore.focusIndex, 2);
  });

  it("distributes OS one-time-code autofill entered into box 0", () => {
    const autofill = applyOtpInputChange(createEmptyOtpDigits(), 0, "839201");
    assert.deepEqual(autofill.digits, ["8", "3", "9", "2", "0", "1"]);
    assert.equal(autofill.focusIndex, 5);
  });
});

describe("OTP paste handling", () => {
  it("distributes a complete 6-digit code across all boxes", () => {
    const result = applyOtpPaste(createEmptyOtpDigits(), 0, "123456");
    assert.deepEqual(result.digits, ["1", "2", "3", "4", "5", "6"]);
    assert.equal(result.focusIndex, 5);
  });

  it("strips spaces, dashes, and extra characters when pasting formatted codes", () => {
    const result = applyOtpPaste(createEmptyOtpDigits(), 0, "123 - 456 999");
    assert.deepEqual(result.digits, ["1", "2", "3", "4", "5", "6"]);
    assert.equal(result.focusIndex, 5);
  });

  it("fills from box 0 when a full 6-digit code is pasted into a middle box", () => {
    const result = applyOtpPaste(["9", "", "", "", "", ""], 3, "654321");
    assert.deepEqual(result.digits, ["6", "5", "4", "3", "2", "1"]);
    assert.equal(result.focusIndex, 5);
  });

  it("fills sequentially for partial pastes and ignores non-numeric pastes", () => {
    const partial = applyOtpPaste(["1", "", "", "", "", ""], 2, "45");
    assert.deepEqual(partial.digits, ["1", "", "4", "5", "", ""]);
    assert.equal(partial.focusIndex, 4);

    const ignored = applyOtpPaste(["1", "2", "", "", "", ""], 2, "abc--");
    assert.deepEqual(ignored.digits, ["1", "2", "", "", "", ""]);
    assert.equal(ignored.focusIndex, 2);
  });
});

describe("OTP keyboard navigation", () => {
  it("clears current box on Backspace when filled, or moves back and clears previous when empty", () => {
    const clearCurrent = applyOtpKeyDown(["1", "2", "3", "", "", ""], 2, "Backspace");
    assert.deepEqual(clearCurrent.digits, ["1", "2", "", "", "", ""]);
    assert.equal(clearCurrent.focusIndex, 2);

    const moveBack = applyOtpKeyDown(["1", "2", "", "", "", ""], 2, "Backspace");
    assert.deepEqual(moveBack.digits, ["1", "", "", "", "", ""]);
    assert.equal(moveBack.focusIndex, 1);

    const atStart = applyOtpKeyDown(["", "", "", "", "", ""], 0, "Backspace");
    assert.deepEqual(atStart.digits, ["", "", "", "", "", ""]);
    assert.equal(atStart.focusIndex, 0);
  });

  it("clears current box on Delete and clamps arrow/Home/End navigation", () => {
    const deleted = applyOtpKeyDown(["1", "2", "3", "", "", ""], 1, "Delete");
    assert.deepEqual(deleted.digits, ["1", "", "3", "", "", ""]);
    assert.equal(deleted.focusIndex, 1);

    assert.equal(applyOtpKeyDown(createEmptyOtpDigits(), 0, "ArrowLeft").focusIndex, 0);
    assert.equal(applyOtpKeyDown(createEmptyOtpDigits(), 3, "ArrowLeft").focusIndex, 2);
    assert.equal(applyOtpKeyDown(createEmptyOtpDigits(), 3, "ArrowRight").focusIndex, 4);
    assert.equal(applyOtpKeyDown(createEmptyOtpDigits(), 5, "ArrowRight").focusIndex, 5);
    assert.equal(applyOtpKeyDown(createEmptyOtpDigits(), 4, "Home").focusIndex, 0);
    assert.equal(applyOtpKeyDown(createEmptyOtpDigits(), 1, "End").focusIndex, 5);
    assert.equal(applyOtpKeyDown(createEmptyOtpDigits(), 2, "Tab"), null);
  });
});

describe("OTP validation, resend cooldown, and error states", () => {
  it("validates strictly 6 numeric digits and locates the first empty box", () => {
    assert.equal(isValidOtpCode("123456"), true);
    assert.equal(isValidOtpCode("12345"), false);
    assert.equal(isValidOtpCode("12345a"), false);
    assert.equal(isValidOtpCode(""), false);

    assert.equal(validateOtpDigits(["1", "2", "3", "4", "5", "6"]), undefined);
    assert.match(
      validateOtpDigits(["1", "2", "3", "", "5", "6"]) ?? "",
      /6 digits/i
    );
    assert.equal(getFirstEmptyOtpIndex(["1", "2", "", "4", "", ""]), 2);
    assert.equal(getFirstEmptyOtpIndex(["1", "2", "3", "4", "5", "6"]), 5);
    assert.equal(joinOtpDigits(["0", "1", "2", "3", "4", "5"]), "012345");
  });

  it("enforces the 30-second resend cooldown and busy guard", () => {
    assert.equal(RESEND_COOLDOWN_SECONDS, 30);
    assert.equal(canResendOtp(30, false), false);
    assert.equal(canResendOtp(1, false), false);
    assert.equal(canResendOtp(0, true), false);
    assert.equal(canResendOtp(0, false), true);

    assert.equal(tickResendCooldown(30), 29);
    assert.equal(tickResendCooldown(1), 0);
    assert.equal(tickResendCooldown(0), 0);
  });

  it("maps invalid, expired, and incorrect OTP states cleanly with serverError precedence", () => {
    assert.equal(resolveOtpServerError(null, "invalid"), OTP_ERROR_MESSAGES.invalid);
    assert.equal(resolveOtpServerError(null, "expired"), OTP_ERROR_MESSAGES.expired);
    assert.equal(
      resolveOtpServerError(null, "incorrect"),
      OTP_ERROR_MESSAGES.incorrect
    );
    assert.equal(
      resolveOtpServerError("Custom backend message", "expired"),
      "Custom backend message"
    );
    assert.equal(resolveOtpServerError("   ", null), null);
  });
});
