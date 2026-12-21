import argon2 from "argon2";

// NFR-AUT-001: minimum 12 characters, hashed with Argon2id or bcrypt (cost 12+).
// We use argon2id directly; Argon2's own `timeCost` plays the role bcrypt's
// cost factor would, and argon2id is the OWASP-recommended default today.
const MIN_PASSWORD_LENGTH = 12;

// A short, deliberately non-exhaustive list of common passwords. Replace with
// a real breached-password check (e.g. k-anonymity against HaveIBeenPwned)
// before Phase 1 exit (NFR-AUT-001 test gate); this is a placeholder so the
// rule exists in code from day one rather than being forgotten.
const COMMON_PASSWORDS = new Set([
  "password123456", "123456789012", "qwertyuiopas", "letmein12345",
]);

export function validatePasswordPolicy(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters`;
  }
  if (COMMON_PASSWORDS.has(password.toLowerCase())) {
    return "This password is too common; choose another";
  }
  return null;
}

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, { type: argon2.argon2id });
}

export function verifyPassword(hash: string, password: string): Promise<boolean> {
  return argon2.verify(hash, password);
}
