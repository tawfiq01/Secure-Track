import { Errors } from "./errors.js";

// BR-033: no secrets (passwords, API keys, access tokens, private keys)
// are ever stored, anywhere — only a vault/ticket reference. FR-INT-003 and
// FR-DB-011 both call this on every free-text field that could tempt a user
// into pasting a real credential instead of a reference. This is a
// heuristic, not a scanner: it catches the obvious shapes (a long
// high-entropy token, a PEM block, an embedded "password=") without
// pretending to catch everything.
const SECRET_PATTERNS: RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/i,
  /\b(password|passwd|pwd|secret|api[_-]?key|access[_-]?token|private[_-]?key)\s*[:=]\s*\S+/i,
  /\bBearer\s+[A-Za-z0-9._-]{20,}/,
  /\bey[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/, // JWT shape
  /\b[A-Za-z0-9+/]{40,}={0,2}\b/, // long base64-ish blob, a plausible token/key
];

export function assertNoSecret(value: string | undefined | null, field: string): void {
  if (!value) return;
  for (const pattern of SECRET_PATTERNS) {
    if (pattern.test(value)) throw Errors.secretLikeText(field);
  }
}
