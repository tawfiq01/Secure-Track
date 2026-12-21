import type { Prisma, PrismaClient } from "@prisma/client";

type Executor = PrismaClient | Prisma.TransactionClient;

// BR-052: generates the next yearly-reset code for a given prefix, e.g.
// VUL-2026-0001. A single upsert-with-increment is atomic under concurrent
// callers (Postgres locks the conflicting row), unlike "read max, then add
// one" which races under concurrent inserts.
export async function nextCode(
  db: Executor,
  prefix: string,
  year: number = new Date().getUTCFullYear(),
): Promise<string> {
  const rows = await db.$queryRaw<{ last_number: number }[]>`
    INSERT INTO code_sequences (prefix, year, last_number)
    VALUES (${prefix}, ${year}, 1)
    ON CONFLICT (prefix, year)
    DO UPDATE SET last_number = code_sequences.last_number + 1
    RETURNING last_number
  `;
  const nextNumber = rows[0].last_number;
  return `${prefix}-${year}-${String(nextNumber).padStart(4, "0")}`;
}
