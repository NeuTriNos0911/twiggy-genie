/**
 * Monetary conversion helpers.
 *
 * All monetary amounts in PostgreSQL are stored as integer minor units (paise: 1 INR = 100 paise)
 * to eliminate IEEE-754 floating-point rounding bugs. External API / MCP contracts accept and
 * display Indian Rupees (INR).
 */
export const PAISE_PER_RUPEE = 100;

export function rupeesToPaise(rupees: number): number {
  if (!Number.isFinite(rupees) || rupees < 0) {
    throw new RangeError("Monetary rupee amount must be a finite non-negative number.");
  }
  const scaled = Math.round(rupees * PAISE_PER_RUPEE);
  if (Math.abs(rupees * PAISE_PER_RUPEE - scaled) > 1e-6) {
    throw new RangeError("Monetary rupee amount cannot have more than 2 decimal places.");
  }
  if (!Number.isSafeInteger(scaled)) {
    throw new RangeError("Monetary amount exceeds safe integer paise range.");
  }
  return scaled;
}

export function paiseToRupees(paise: number): number {
  if (!Number.isSafeInteger(paise) || paise < 0) {
    throw new RangeError("Monetary paise amount must be a non-negative safe integer.");
  }
  return paise / PAISE_PER_RUPEE;
}
