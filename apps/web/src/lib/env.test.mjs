import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { FrontendEnvError, getSupabasePublishableKey } from "./env.ts";

const ENV_KEY = "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY";
const ORIGINAL_VALUE = process.env[ENV_KEY];

function toBase64Url(input) {
  return Buffer.from(input, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function createSyntheticJwt(
  header,
  payload,
  signature = "synthetic_signature_segment"
) {
  const encodedHeader =
    typeof header === "string" ? header : toBase64Url(JSON.stringify(header));
  const encodedPayload =
    typeof payload === "string" ? payload : toBase64Url(JSON.stringify(payload));
  return `${encodedHeader}.${encodedPayload}.${signature}`;
}

function assertEnvErrorWithoutLeaking(fn, secretValue, messagePattern) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof FrontendEnvError);
    assert.equal(error.key, ENV_KEY);
    if (secretValue) {
      assert.ok(
        !error.message.includes(secretValue),
        "Error message must not expose the key value"
      );
    }
    if (messagePattern) {
      assert.match(error.message, messagePattern);
    }
    return true;
  });
}

afterEach(() => {
  if (ORIGINAL_VALUE === undefined) {
    delete process.env[ENV_KEY];
  } else {
    process.env[ENV_KEY] = ORIGINAL_VALUE;
  }
});

describe("getSupabasePublishableKey", () => {
  it("accepts a valid sb_publishable_ key and trims surrounding whitespace", () => {
    const key = "sb_publishable_synthetic_public_test_key_01";
    process.env[ENV_KEY] = `  ${key}  `;
    assert.equal(getSupabasePublishableKey(), key);
  });

  it("accepts a valid legacy JWT key with role anon", () => {
    const token = createSyntheticJwt(
      { alg: "HS256", typ: "JWT" },
      {
        iss: "supabase",
        role: "anon",
        iat: 1700000000,
        exp: 2000000000,
      }
    );
    process.env[ENV_KEY] = token;
    assert.equal(getSupabasePublishableKey(), token);
  });

  it("rejects an sb_secret_ key without exposing the key value", () => {
    const secretKey = "sb_secret_synthetic_never_use_in_browser_99";
    process.env[ENV_KEY] = secretKey;
    assertEnvErrorWithoutLeaking(
      () => getSupabasePublishableKey(),
      secretKey,
      /sb_secret_/i
    );
  });

  it("rejects a legacy JWT with role service_role without exposing the key", () => {
    const serviceJwt = createSyntheticJwt(
      { alg: "HS256", typ: "JWT" },
      { iss: "supabase", role: "service_role", iat: 1700000000 }
    );
    process.env[ENV_KEY] = serviceJwt;
    assertEnvErrorWithoutLeaking(
      () => getSupabasePublishableKey(),
      serviceJwt,
      /service_role/i
    );
  });

  it("rejects a legacy JWT with mixed-case SERVICE_ROLE role", () => {
    const serviceJwt = createSyntheticJwt(
      { alg: "HS256", typ: "JWT" },
      { iss: "supabase", role: "SERVICE_ROLE" }
    );
    process.env[ENV_KEY] = serviceJwt;
    assertEnvErrorWithoutLeaking(
      () => getSupabasePublishableKey(),
      serviceJwt,
      /service_role/i
    );
  });

  it("rejects malformed JWTs (wrong segments, invalid base64url, non-JSON, array, alg none, missing/non-anon role)", () => {
    const malformedCases = [
      {
        label: "two segments",
        value: `${toBase64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${toBase64Url(JSON.stringify({ role: "anon" }))}`,
      },
      {
        label: "four segments",
        value: `${createSyntheticJwt({ alg: "HS256", typ: "JWT" }, { role: "anon" })}.extra`,
      },
      {
        label: "empty signature segment",
        value: createSyntheticJwt({ alg: "HS256", typ: "JWT" }, { role: "anon" }, ""),
      },
      {
        label: "invalid base64url characters",
        value: createSyntheticJwt(
          { alg: "HS256", typ: "JWT" },
          "not+valid/base64url=="
        ),
      },
      {
        label: "non-JSON payload",
        value: createSyntheticJwt(
          { alg: "HS256", typ: "JWT" },
          toBase64Url("not-json")
        ),
      },
      {
        label: "JSON array payload",
        value: createSyntheticJwt(
          { alg: "HS256", typ: "JWT" },
          toBase64Url(JSON.stringify([{ role: "anon" }]))
        ),
      },
      {
        label: "unsigned alg none",
        value: createSyntheticJwt(
          { alg: "none", typ: "JWT" },
          { iss: "supabase", role: "anon" }
        ),
      },
      {
        label: "invalid typ header",
        value: createSyntheticJwt(
          { alg: "HS256", typ: "NOT_JWT" },
          { iss: "supabase", role: "anon" }
        ),
      },
      {
        label: "non-numeric iat claim",
        value: createSyntheticJwt(
          { alg: "HS256", typ: "JWT" },
          { iss: "supabase", role: "anon", iat: "1700000000" }
        ),
      },
      {
        label: "missing role claim",
        value: createSyntheticJwt(
          { alg: "HS256", typ: "JWT" },
          { iss: "supabase" }
        ),
      },
      {
        label: "non-anon role claim",
        value: createSyntheticJwt(
          { alg: "HS256", typ: "JWT" },
          { iss: "supabase", role: "authenticated" }
        ),
      },
    ];

    for (const testCase of malformedCases) {
      process.env[ENV_KEY] = testCase.value;
      assertEnvErrorWithoutLeaking(
        () => getSupabasePublishableKey(),
        testCase.value,
        /invalid|malformed/i
      );
    }
  });

  it("rejects unknown key formats and malformed sb_publishable_ keys", () => {
    const unknownCases = [
      { value: "unknown-token-value", checkLeak: true },
      // Bare prefix matches the format hint "(sb_publishable_*)" in the error message.
      { value: "sb_publishable_", checkLeak: false },
      { value: "sb_publishable_123", checkLeak: true },
      { value: "   ", checkLeak: false },
    ];

    for (const testCase of unknownCases) {
      process.env[ENV_KEY] = testCase.value;
      assertEnvErrorWithoutLeaking(
        () => getSupabasePublishableKey(),
        testCase.checkLeak ? testCase.value.trim() : null,
        /missing|invalid/i
      );
    }

    delete process.env[ENV_KEY];
    assertEnvErrorWithoutLeaking(
      () => getSupabasePublishableKey(),
      null,
      /missing/i
    );
  });
});
