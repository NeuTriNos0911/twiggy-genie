export type CommerceErrorCode =
  | "VALIDATION_ERROR"
  | "INVALID_QUANTITY"
  | "NOT_FOUND"
  | "RESTAURANT_CLOSED"
  | "ALLERGEN_VIOLATION"
  | "DIET_VIOLATION"
  | "ORDER_BUDGET_EXCEEDED"
  | "DEFAULT_BUDGET_CONFIRMATION_REQUIRED"
  | "HIGH_VALUE_CONFIRMATION_REQUIRED"
  | "RESTAURANT_CONFLICT"
  | "EMPTY_CART"
  | "INVALID_CONFIRMATION"
  | "CONFIRMATION_EXPIRED"
  | "CONFIRMATION_ALREADY_USED"
  | "CART_CHANGED_SINCE_PREVIEW"
  | "CONFIRMATION_INVALIDATED"
  | "CANNOT_CANCEL_STAGE"
  | "CROSS_USER_ACCESS_DENIED"
  | "GROUP_EXPIRED"
  | "GROUP_LOCKED"
  | "HOST_ONLY_ACTION"
  | "PARTICIPANT_NOT_APPROVED"
  | "ITEM_OWNERSHIP_REQUIRED"
  | "VERSION_CONFLICT";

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
