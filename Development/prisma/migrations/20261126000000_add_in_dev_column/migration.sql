BEGIN;

UPDATE "Column" AS lane
SET "order" = lane."order" + 1
WHERE lane."order" >= 2
  AND NOT EXISTS (
    SELECT 1
    FROM "Column" AS existing
    WHERE existing."projectId" = lane."projectId" AND lower(existing."name") = 'in dev'
  );

INSERT INTO "Column" ("id", "projectId", "name", "category", "order")
SELECT md5(project."id" || ':andx:in-dev'), project."id", 'In Dev', 'IN_PROGRESS', 2
FROM "Project" AS project
WHERE NOT EXISTS (
  SELECT 1
  FROM "Column" AS existing
  WHERE existing."projectId" = project."id" AND lower(existing."name") = 'in dev'
);

COMMIT;
