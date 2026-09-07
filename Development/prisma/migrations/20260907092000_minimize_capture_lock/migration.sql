-- IngestMessage is a temporary confirmation lock, so it only needs live states
-- and fields required to finish the in-progress capture.
ALTER TABLE "IngestMessage" DROP COLUMN IF EXISTS "error";

ALTER TYPE "IngestStatus" RENAME TO "IngestStatus_old";
CREATE TYPE "IngestStatus" AS ENUM ('PENDING', 'PARSED', 'CONFIRMING');
ALTER TABLE "IngestMessage" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "IngestMessage"
  ALTER COLUMN "status" TYPE "IngestStatus"
  USING ("status"::text::"IngestStatus");
ALTER TABLE "IngestMessage" ALTER COLUMN "status" SET DEFAULT 'PENDING';
DROP TYPE "IngestStatus_old";
