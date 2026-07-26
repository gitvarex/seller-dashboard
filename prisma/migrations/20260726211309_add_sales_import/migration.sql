-- CreateTable
CREATE TABLE "SyncRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "marketplace" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "rangeStart" DATETIME,
    "rangeEnd" DATETIME,
    "ordersSeen" INTEGER NOT NULL DEFAULT 0,
    "imported" INTEGER NOT NULL DEFAULT 0,
    "updated" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "warnings" JSONB,
    "error" TEXT,
    "filename" TEXT,
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" DATETIME
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Item" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sku" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "brand" TEXT,
    "category" TEXT,
    "condition" TEXT NOT NULL DEFAULT 'USED_GOOD',
    "conditionNotes" TEXT,
    "costBasis" REAL NOT NULL DEFAULT 0,
    "purchaseDate" DATETIME,
    "sourceName" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "quantitySold" INTEGER NOT NULL DEFAULT 0,
    "location" TEXT,
    "listPrice" REAL,
    "weightOz" REAL,
    "lengthIn" REAL,
    "widthIn" REAL,
    "heightIn" REAL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "keywords" JSONB,
    "itemSpecifics" JSONB,
    "aiModel" TEXT,
    "aiGeneratedAt" DATETIME,
    "compsQuery" TEXT,
    "compsMedianPrice" REAL,
    "compsLowPrice" REAL,
    "compsHighPrice" REAL,
    "compsSoldCount" INTEGER,
    "compsActiveCount" INTEGER,
    "compsSellThrough" REAL,
    "compsUpdatedAt" DATETIME,
    "notes" TEXT,
    "createdFromImport" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_Item" ("aiGeneratedAt", "aiModel", "brand", "category", "compsActiveCount", "compsHighPrice", "compsLowPrice", "compsMedianPrice", "compsQuery", "compsSellThrough", "compsSoldCount", "compsUpdatedAt", "condition", "conditionNotes", "costBasis", "createdAt", "description", "heightIn", "id", "itemSpecifics", "keywords", "lengthIn", "listPrice", "location", "notes", "purchaseDate", "quantity", "quantitySold", "sku", "sourceName", "status", "title", "updatedAt", "weightOz", "widthIn") SELECT "aiGeneratedAt", "aiModel", "brand", "category", "compsActiveCount", "compsHighPrice", "compsLowPrice", "compsMedianPrice", "compsQuery", "compsSellThrough", "compsSoldCount", "compsUpdatedAt", "condition", "conditionNotes", "costBasis", "createdAt", "description", "heightIn", "id", "itemSpecifics", "keywords", "lengthIn", "listPrice", "location", "notes", "purchaseDate", "quantity", "quantitySold", "sku", "sourceName", "status", "title", "updatedAt", "weightOz", "widthIn" FROM "Item";
DROP TABLE "Item";
ALTER TABLE "new_Item" RENAME TO "Item";
CREATE UNIQUE INDEX "Item_sku_key" ON "Item"("sku");
CREATE INDEX "Item_status_idx" ON "Item"("status");
CREATE INDEX "Item_createdAt_idx" ON "Item"("createdAt");
CREATE TABLE "new_Sale" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "itemId" TEXT NOT NULL,
    "listingId" TEXT,
    "marketplace" TEXT NOT NULL,
    "orderNumber" TEXT,
    "externalOrderId" TEXT,
    "importedFrom" TEXT NOT NULL DEFAULT 'MANUAL',
    "importedAt" DATETIME,
    "rawPayload" JSONB,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "salePrice" REAL NOT NULL,
    "shippingCharged" REAL NOT NULL DEFAULT 0,
    "taxCollected" REAL NOT NULL DEFAULT 0,
    "marketplaceFees" REAL NOT NULL DEFAULT 0,
    "paymentFees" REAL NOT NULL DEFAULT 0,
    "shippingCost" REAL NOT NULL DEFAULT 0,
    "otherCosts" REAL NOT NULL DEFAULT 0,
    "costBasis" REAL NOT NULL DEFAULT 0,
    "soldAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "buyerName" TEXT,
    "buyerLocation" TEXT,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Sale_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Sale_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "Listing" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Sale" ("buyerLocation", "buyerName", "costBasis", "createdAt", "id", "itemId", "listingId", "marketplace", "marketplaceFees", "notes", "orderNumber", "otherCosts", "paymentFees", "quantity", "salePrice", "shippingCharged", "shippingCost", "soldAt", "taxCollected", "updatedAt") SELECT "buyerLocation", "buyerName", "costBasis", "createdAt", "id", "itemId", "listingId", "marketplace", "marketplaceFees", "notes", "orderNumber", "otherCosts", "paymentFees", "quantity", "salePrice", "shippingCharged", "shippingCost", "soldAt", "taxCollected", "updatedAt" FROM "Sale";
DROP TABLE "Sale";
ALTER TABLE "new_Sale" RENAME TO "Sale";
CREATE INDEX "Sale_soldAt_idx" ON "Sale"("soldAt");
CREATE INDEX "Sale_marketplace_idx" ON "Sale"("marketplace");
CREATE UNIQUE INDEX "Sale_marketplace_externalOrderId_key" ON "Sale"("marketplace", "externalOrderId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "SyncRun_marketplace_startedAt_idx" ON "SyncRun"("marketplace", "startedAt");
