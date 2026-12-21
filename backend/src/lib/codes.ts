import { AppError } from "./errors.js";

// BR-052: product and client codes are 2 to 12 characters of A-Z, 0-9 and
// hyphen. VR-03 in Section 34.2: stored upper case.
const CODE_PATTERN = /^[A-Z0-9-]{2,12}$/;

export function normalizeCode(raw: string): string {
  const code = raw.trim().toUpperCase();
  if (!CODE_PATTERN.test(code)) {
    throw new AppError(
      422,
      "ST-2203",
      "Code must be 2 to 12 characters: letters, digits and hyphen only",
      { field: "code" },
    );
  }
  return code;
}
