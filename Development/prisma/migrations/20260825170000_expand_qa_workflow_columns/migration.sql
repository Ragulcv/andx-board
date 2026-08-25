-- Expand the visible delivery workflow while preserving the broad categories
-- used by reporting. Existing "In review" work becomes "Ready for QA".
UPDATE "Column"
SET "name" = 'Ready for QA', "order" = 2
WHERE "category" = 'IN_REVIEW' AND lower("name") = 'in review';

UPDATE "Column"
SET "order" = 5
WHERE "category" = 'DONE' AND lower("name") = 'done';

INSERT INTO "Column" ("id", "projectId", "name", "category", "order")
SELECT md5(project."id" || ':andx:in-qa'), project."id", 'In QA', 'IN_REVIEW', 3
FROM "Project" AS project
WHERE NOT EXISTS (
  SELECT 1
  FROM "Column" AS existing
  WHERE existing."projectId" = project."id" AND lower(existing."name") = 'in qa'
);

INSERT INTO "Column" ("id", "projectId", "name", "category", "order")
SELECT md5(project."id" || ':andx:ready-for-uat'), project."id", 'Ready for UAT', 'IN_REVIEW', 4
FROM "Project" AS project
WHERE NOT EXISTS (
  SELECT 1
  FROM "Column" AS existing
  WHERE existing."projectId" = project."id" AND lower(existing."name") = 'ready for uat'
);
