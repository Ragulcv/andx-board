-- AlterTable
ALTER TABLE "User" ADD COLUMN     "tokenVersion" INTEGER NOT NULL DEFAULT 0;

-- PasswordResetToken.token keeps its type but changes meaning: it now holds the
-- SHA-256 hex digest of the token that was emailed, not the token itself. Rows
-- written before this migration hold raw tokens, so they neither match the new
-- lookup (which hashes the incoming value) nor deserve to survive — they are
-- exactly the plaintext secrets this change exists to stop storing.
DELETE FROM "PasswordResetToken";
