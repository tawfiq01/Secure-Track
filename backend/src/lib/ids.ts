import { Errors } from "./errors.js";

// req.params.id is always a string; a malformed one (non-numeric) should read
// as "no such record" (ST-2002), not crash into the generic ST-9000 handler
// via BigInt()'s SyntaxError.
export function parseId(raw: string): bigint {
  if (!/^\d+$/.test(raw)) throw Errors.notFound();
  return BigInt(raw);
}
