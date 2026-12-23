import { describe, expect, it } from "vitest";
import { extractGroupInviteCode, sanitizeNextPath } from "@/lib/navigation";

describe("sanitizeNextPath", () => {
  it("allows safe same-origin relative paths", () => {
    expect(sanitizeNextPath("/group/abc_123")).toBe("/group/abc_123");
    expect(sanitizeNextPath("/orders/123?tab=status")).toBe("/orders/123?tab=status");
    expect(sanitizeNextPath("/chat")).toBe("/chat");
  });

  it("rejects open-redirect candidates and falls back to /chat", () => {
    expect(sanitizeNextPath("https://evil.example/group/abc")).toBe("/chat");
    expect(sanitizeNextPath("http://evil.example")).toBe("/chat");
    expect(sanitizeNextPath("//evil.example/group/abc")).toBe("/chat");
    expect(sanitizeNextPath("/\\evil.example")).toBe("/chat");
    expect(sanitizeNextPath("group/abc")).toBe("/chat");
    expect(sanitizeNextPath("")).toBe("/chat");
    expect(sanitizeNextPath(null)).toBe("/chat");
    expect(sanitizeNextPath(undefined)).toBe("/chat");
  });
});

describe("extractGroupInviteCode", () => {
  it("returns bare invite codes after trimming", () => {
    expect(extractGroupInviteCode("  abc_XYZ-123  ")).toBe("abc_XYZ-123");
    expect(extractGroupInviteCode("/abc_XYZ-123/")).toBe("abc_XYZ-123");
  });

  it("extracts invite code from full URLs and relative group paths", () => {
    expect(extractGroupInviteCode("https://twiggy-genie-nine-chi.vercel.app/group/abc_123")).toBe(
      "abc_123",
    );
    expect(
      extractGroupInviteCode(
        "https://twiggy-genie-nine-chi.vercel.app/group/abc_123/?ref=copy#section",
      ),
    ).toBe("abc_123");
    expect(extractGroupInviteCode("/group/code%20with%20space?x=1")).toBe("code with space");
  });

  it("returns empty string for blank inputs", () => {
    expect(extractGroupInviteCode("   ")).toBe("");
  });
});
