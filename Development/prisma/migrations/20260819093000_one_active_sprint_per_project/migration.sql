-- A project has one delivery clock. The action checks this for a useful error,
-- and the partial index keeps two leads starting sprints at the same instant
-- from racing past that check.
CREATE UNIQUE INDEX "Sprint_one_active_per_project"
ON "Sprint"("projectId")
WHERE "status" = 'ACTIVE';
