import { describe, it, expect } from "vitest";
import { redactText, redactValue } from "../src/lib/redact";

describe("redact", () => {
  it("masks sk- keys", () => {
    expect(redactText("key=sk-abcdefghijklmnop")).toContain("***");
    expect(redactText("key=sk-abcdefghijklmnop")).not.toContain("sk-abcdefghijklmnop");
  });

  it("masks Bearer tokens", () => {
    const out = redactText("Authorization: Bearer abcdefghijklmnop");
    expect(out.toLowerCase()).toContain("bearer ***");
  });

  it("masks object apiKey fields", () => {
    const out = redactValue({ apiKey: "sk-secretvalue123", nested: { token: "xyz" } }) as Record<string, unknown>;
    expect(out.apiKey).toBe("***");
    expect((out.nested as Record<string, unknown>).token).toBe("***");
  });
});
