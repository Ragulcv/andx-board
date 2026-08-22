-- Claim state makes capture confirmation single-writer across processes.
ALTER TYPE "IngestStatus" ADD VALUE IF NOT EXISTS 'CONFIRMING' BEFORE 'CONFIRMED';

ALTER TABLE "IngestMessage"
  ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Completion-time snapshots keep historical sprint reviews immutable.
ALTER TABLE "Sprint"
  ADD COLUMN "completedAt" TIMESTAMP(3),
  ADD COLUMN "completedTotal" INTEGER,
  ADD COLUMN "completedDone" INTEGER,
  ADD COLUMN "completedOverdue" INTEGER,
  ADD COLUMN "completedUnassigned" INTEGER,
  ADD COLUMN "completedBlocked" INTEGER;

UPDATE "Sprint"
SET "completedAt" = "endDate"
WHERE "status" = 'COMPLETED' AND "completedAt" IS NULL;

CREATE INDEX "TestRun_projectId_completedAt_idx"
ON "TestRun"("projectId", "completedAt" DESC);

CREATE INDEX "Notification_userId_createdAt_idx"
ON "Notification"("userId", "createdAt" DESC);

CREATE INDEX "IngestMessage_authorId_createdAt_idx"
ON "IngestMessage"("authorId", "createdAt" DESC);

-- Invite tokens created before this release were stored as plaintext. Pending
-- links are revoked explicitly (admins must reissue them); accepted rows retain
-- their audit history but no bearer value.
DELETE FROM "Invite" WHERE "acceptedAt" IS NULL;
UPDATE "Invite" SET "token" = 'retired:' || "id" WHERE "acceptedAt" IS NOT NULL;

CREATE TABLE "UsageWindow" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "windowStart" TIMESTAMP(3) NOT NULL,
  "count" INTEGER NOT NULL DEFAULT 1,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "UsageWindow_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "UsageWindow_key_windowStart_key"
ON "UsageWindow"("key", "windowStart");
CREATE INDEX "UsageWindow_expiresAt_idx" ON "UsageWindow"("expiresAt");
