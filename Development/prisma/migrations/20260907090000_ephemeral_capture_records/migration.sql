-- Capture rows are confirmation locks, not a user-visible history. Clear the
-- legacy history before removing fields that belonged to voice/history storage.
DELETE FROM "IngestMessage";

DROP INDEX IF EXISTS "IngestMessage_authorId_createdAt_idx";

ALTER TABLE "IngestMessage"
  DROP CONSTRAINT IF EXISTS "IngestMessage_ticketId_fkey",
  DROP COLUMN IF EXISTS "audioUrl",
  DROP COLUMN IF EXISTS "transcript",
  DROP COLUMN IF EXISTS "ticketId";

ALTER TYPE "IngestSource" RENAME TO "IngestSource_old";
CREATE TYPE "IngestSource" AS ENUM ('WEB', 'MOM');
ALTER TABLE "IngestMessage" ALTER COLUMN "source" DROP DEFAULT;
ALTER TABLE "IngestMessage"
  ALTER COLUMN "source" TYPE "IngestSource"
  USING ("source"::text::"IngestSource");
ALTER TABLE "IngestMessage" ALTER COLUMN "source" SET DEFAULT 'WEB';
DROP TYPE "IngestSource_old";

-- The unused inbound-WhatsApp identity field is removed with the retired
-- external capture path. MCP access remains token-based through ApiToken.
DROP INDEX IF EXISTS "User_phone_key";
ALTER TABLE "User" DROP COLUMN IF EXISTS "phone";
