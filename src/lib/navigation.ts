const DEFAULT_NEXT_PATH = "/chat";

/**
 * Accepts only same-origin relative paths (starting with a single `/`) to prevent open redirects.
 */
export function sanitizeNextPath(rawNext: string | null | undefined): string {
  if (!rawNext || !rawNext.startsWith("/") || rawNext.startsWith("//") || rawNext.includes("\\")) {
    return DEFAULT_NEXT_PATH;
  }
  return rawNext;
}

/**
 * Extracts a group invite code from either a bare code or a pasted invite URL/path
 * (e.g. `https://twiggy-genie-nine-chi.vercel.app/group/abc_123?ref=copy#top` or `/group/abc_123/`).
 */
export function extractGroupInviteCode(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return "";
  }

  const groupPathMatch = trimmed.match(/\/group\/([^/?#]+)/i);
  if (groupPathMatch?.[1]) {
    const segment = groupPathMatch[1].trim();
    try {
      return decodeURIComponent(segment);
    } catch {
      return segment;
    }
  }

  return trimmed.replace(/^\/+|\/+$/g, "");
}
