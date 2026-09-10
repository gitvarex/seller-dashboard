-- Records when the seller answered what an item cost them.
--
-- Distinct from `costBasis` because zero is a legitimate answer (gifts, bundle
-- freebies, found stock) and a bare `costBasis = 0` cannot tell that apart from
-- "nobody has said yet".
ALTER TABLE "Item" ADD COLUMN "costConfirmedAt" DATETIME;

-- Backfill existing rows so the queue only asks about genuine unknowns:
-- anything that already carries a cost, and anything the seller entered by
-- hand, is treated as already answered.
UPDATE "Item"
SET "costConfirmedAt" = COALESCE("updatedAt", CURRENT_TIMESTAMP)
WHERE "createdFromImport" = false OR "costBasis" > 0;
