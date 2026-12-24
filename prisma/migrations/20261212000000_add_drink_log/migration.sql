-- CreateTable
CREATE TABLE "DrinkLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "time" DATETIME NOT NULL,
    "drinkType" TEXT NOT NULL,
    "drinkAmount" REAL,
    "unitAbbr" TEXT,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "deletedAt" DATETIME,
    "familyId" TEXT,
    "babyId" TEXT NOT NULL,
    "caretakerId" TEXT,
    CONSTRAINT "DrinkLog_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "DrinkLog_babyId_fkey" FOREIGN KEY ("babyId") REFERENCES "Baby" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DrinkLog_caretakerId_fkey" FOREIGN KEY ("caretakerId") REFERENCES "Caretaker" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "DrinkLog_time_idx" ON "DrinkLog"("time");

-- CreateIndex
CREATE INDEX "DrinkLog_babyId_idx" ON "DrinkLog"("babyId");

-- CreateIndex
CREATE INDEX "DrinkLog_caretakerId_idx" ON "DrinkLog"("caretakerId");

-- CreateIndex
CREATE INDEX "DrinkLog_deletedAt_idx" ON "DrinkLog"("deletedAt");

-- CreateIndex
CREATE INDEX "DrinkLog_familyId_idx" ON "DrinkLog"("familyId");

