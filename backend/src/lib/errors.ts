// Error codes follow SRS Section 34.3 (Error Code Catalogue): stable ST-nnnn
// code, plain-language message for the user, HTTP status. EH-04: messages
// never reveal internals, stack traces, SQL, file paths, or whether a
// username exists.

export class AppError extends Error {
  readonly httpStatus: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(httpStatus: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.httpStatus = httpStatus;
    this.code = code;
    this.details = details;
  }
}

// 1xxx Authentication and session (Section 34.3)
export const Errors = {
  invalidCredentials: () =>
    new AppError(401, "ST-1001", "Username or password is incorrect"),
  accountLocked: () =>
    new AppError(423, "ST-1002", "This account is locked. Try again later or contact the administrator"),
  accountNotActive: () =>
    new AppError(403, "ST-1003", "This account is not active"),
  mfaCodeInvalid: () =>
    new AppError(401, "ST-1004", "The code is incorrect or has expired"),
  mfaRequired: () =>
    new AppError(403, "ST-1005", "Set up two-factor authentication to continue"),
  sessionExpired: () =>
    new AppError(401, "ST-1006", "Your session has ended. Sign in again"),
  passwordPolicy: () =>
    new AppError(422, "ST-1007", "The password does not meet the rules"),
  csrfInvalid: () =>
    new AppError(403, "ST-1009", "The request could not be verified. Reload the page"),

  // 2xxx Authorization and master data
  forbidden: () =>
    new AppError(403, "ST-2001", "You do not have permission for this action"),
  notFound: () =>
    new AppError(404, "ST-2002", "The record was not found"),
  duplicate: (field = "This code or name") =>
    new AppError(409, "ST-2101", `${field} already exists`),
  possibleDuplicate: (candidates: unknown) =>
    new AppError(409, "ST-2105", "This looks like a duplicate of an existing record", { candidates }),
  requiredField: (field: string) =>
    new AppError(422, "ST-2201", "This field is required", { field }),
  invalidValue: (message: string) =>
    new AppError(422, "ST-2203", message),
  archiveBlocked: (reason: string) =>
    new AppError(409, "ST-2204", `This record cannot be archived because ${reason}`),
  overrideReasonRequired: () =>
    new AppError(422, "ST-2301", "Give a reason for overriding the baseline", { field: "overrideReason" }),

  // 3xxx VAPT and client-reported vulnerability management (Section 14.8/14.9)
  testCompletionRequiresEvidence: () =>
    new AppError(422, "ST-3016", "Give the end date and a report reference to complete a test", {
      fields: ["endDate", "reportReference"],
    }),
  findingDisputeReasonRequired: () =>
    new AppError(422, "ST-3017", "Give a reason for disputing this finding", { field: "disputeReason" }),
  closureEvidenceRequired: () =>
    new AppError(422, "ST-3018", "Give a closure evidence reference to close this", { field: "closureEvidenceReference" }),
  clientConfirmationRequired: () =>
    new AppError(422, "ST-3019", "This client requires confirmation before this can be closed", {
      field: "clientConfirmedOn",
    }),

  // 4xxx Third-party integrations, database permissions, actions (Step 8/9)
  secretLikeText: (field: string) =>
    new AppError(422, "ST-4201", "This field looks like it contains a credential or secret. Store only a vault or ticket reference", { field }),
  prohibitedPrivilegeBlocked: () =>
    new AppError(422, "ST-4202", "An application runtime account cannot hold an object-creation privilege", {
      field: "privilegeType",
    }),
  roleGrantCycle: () =>
    new AppError(422, "ST-4203", "This grant would create a cycle in the role hierarchy"),
  actionCompletionRequiresEvidence: () =>
    new AppError(422, "ST-4204", "Give completion evidence to close a P1 action", { field: "completionEvidence" }),
  duplicateOpenAction: () =>
    new AppError(409, "ST-4205", "An open automatic action for this rule and record already exists"),

  // 5xxx Bulk import (FR-IMP)
  importFileInvalid: (message: string) =>
    new AppError(422, "ST-5001", message),
  importJobNotFound: () =>
    new AppError(404, "ST-5002", "Import job not found"),
  importJobNotCommittable: (message: string) =>
    new AppError(409, "ST-5003", message),

  // 6xxx System and concurrency
  concurrentModification: () =>
    new AppError(409, "ST-6001", "Someone else changed this record. Review their changes"),

  // 9xxx internal
  unexpected: (correlationId: string) =>
    new AppError(500, "ST-9000", "Something went wrong. Quote the reference number to support", {
      correlationId,
    }),
} as const;
