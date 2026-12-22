/**
 * Lightweight, deterministic text normalization and fuzzy matching utilities
 * for restaurant, cuisine, and dish search.
 *
 * Key safety rule: numeric identifiers in names (e.g. "7" in "Spice House 7" vs "64")
 * must match exact numeric tokens so distinct numbered outlets are never conflated.
 */

export function normalizeSearchText(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenizeSearchText(input: string): string[] {
  const normalized = normalizeSearchText(input);
  return normalized ? normalized.split(" ") : [];
}

function isNumericToken(token: string): boolean {
  return /^\d+$/.test(token);
}

/**
 * Standard iterative Levenshtein edit distance with O(min(m, n)) memory.
 */
export function levenshteinDistance(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  if (a.length === 0) {
    return b.length;
  }
  if (b.length === 0) {
    return a.length;
  }

  const shorter = a.length <= b.length ? a : b;
  const longer = a.length <= b.length ? b : a;

  let prevRow = Array.from({ length: shorter.length + 1 }, (_, idx) => idx);

  for (let i = 1; i <= longer.length; i++) {
    const currentRow: number[] = [i];
    const longerChar = longer[i - 1];
    for (let j = 1; j <= shorter.length; j++) {
      const cost = shorter[j - 1] === longerChar ? 0 : 1;
      const insertion = (currentRow[j - 1] ?? i) + 1;
      const deletion = (prevRow[j] ?? j) + 1;
      const substitution = (prevRow[j - 1] ?? j) + cost;
      currentRow.push(Math.min(insertion, deletion, substitution));
    }
    prevRow = currentRow;
  }

  return prevRow[shorter.length] ?? longer.length;
}

export function tokenSimilarity(queryToken: string, candidateToken: string): number {
  if (queryToken === candidateToken) {
    return 1;
  }
  // Distinct numbers (e.g. "7" vs "64" or "1" vs "11") must never fuzzy-match
  if (isNumericToken(queryToken) || isNumericToken(candidateToken)) {
    return 0;
  }
  // Prefix match on words >= 3 chars (e.g. "bir" -> "biryani", "chaat" -> "chaats")
  if (queryToken.length >= 3 && candidateToken.startsWith(queryToken)) {
    return 0.9;
  }
  // Prevent noisy 1-2 letter typo collisions
  if (queryToken.length < 4 || candidateToken.length < 4) {
    return 0;
  }

  const maxLen = Math.max(queryToken.length, candidateToken.length);
  const dist = levenshteinDistance(queryToken, candidateToken);
  return Math.max(0, 1 - dist / maxLen);
}

/**
 * Scores how well `candidate` matches `query` in [0, 1].
 * - 1.0: exact normalized match
 * - 0.95: exact normalized substring match (with all numeric query tokens preserved)
 * - 0.80..0.92: strong token-level fuzzy match where every query token matches a candidate token
 * - < 0.80: weak or partial overlap
 */
export function scoreTextMatch(query: string, candidate: string): number {
  const normQuery = normalizeSearchText(query);
  const normCandidate = normalizeSearchText(candidate);

  if (!normQuery || !normCandidate) {
    return 0;
  }
  if (normQuery === normCandidate) {
    return 1;
  }

  const queryTokens = normQuery.split(" ");
  const candidateTokens = normCandidate.split(" ");
  const queryNumerics = queryTokens.filter(isNumericToken);

  // Every numeric identifier requested in the query must exist verbatim in candidate tokens
  for (const num of queryNumerics) {
    if (!candidateTokens.includes(num)) {
      return 0;
    }
  }

  if (normCandidate.includes(normQuery)) {
    const wordBoundaryMatch = queryTokens.every((qt) =>
      candidateTokens.some((ct) => ct === qt || (!isNumericToken(qt) && ct.startsWith(qt))),
    );
    if (wordBoundaryMatch) {
      return 0.95;
    }
  }

  let totalScore = 0;
  for (const qt of queryTokens) {
    let bestForToken = 0;
    for (const ct of candidateTokens) {
      const sim = tokenSimilarity(qt, ct);
      if (sim > bestForToken) {
        bestForToken = sim;
      }
    }
    if (bestForToken < 0.72) {
      return (totalScore / queryTokens.length) * 0.5;
    }
    totalScore += bestForToken;
  }

  return Math.min(0.93, totalScore / queryTokens.length);
}

export const FUZZY_DISH_THRESHOLD = 0.8;
export const CONFIDENT_RESTAURANT_NAME_THRESHOLD = 0.85;
export const WEAK_RESTAURANT_CANDIDATE_THRESHOLD = 0.45;
export const CONFIDENT_MARGIN = 0.08;
