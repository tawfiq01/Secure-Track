-- Widen users.grade from VARCHAR(20) to VARCHAR(100): real HR data includes
-- values like "Executive Vice President" (24 chars), which overflowed the
-- original column and crashed the entire employee-import commit transaction.
ALTER TABLE "users" ALTER COLUMN "grade" TYPE VARCHAR(100);
