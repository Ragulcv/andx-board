-- Prisma manages @updatedAt in application code, so the database column must
-- not independently assign a timestamp on insert.
ALTER TABLE "IngestMessage" ALTER COLUMN "updatedAt" DROP DEFAULT;
