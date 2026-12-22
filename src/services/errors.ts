export type CommerceErrorCode =
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "RESTAURANT_CLOSED"
  | "ALLERGEN_VIOLATION"
  | "DIET_VIOLATION"
  | "RESTAURANT_CONFLICT"
  | "EMPTY_CART"
  | "INVALID_CONFIRMATION"
  | "CONFIRMATION_EXPIRED"
  | "CONFIRMATION_ALREADY_USED"
  | "CART_CHANGED_SINCE_PREVIEW"
  | "HIGH_VALUE_CONFIRMATION_REQUIRED"
  | "CANNOT_CANCEL_STAGE"
  | "CROSS_USER_ACCESS_DENIED";

export class CommerceError extends Error {
  readonly code: CommerceErrorCode;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(
    code: CommerceErrorCode,
    status: number,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "CommerceError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}
