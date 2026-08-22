-- CreateTable
CREATE TABLE "feedback" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "installId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "area" TEXT,
    "message" TEXT NOT NULL,
    "contact" TEXT,
    "source" TEXT NOT NULL DEFAULT 'command',
    "version" TEXT NOT NULL,
    "build" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "writtenAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "feedback_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
-- The app resends anything it never saw acknowledged, so this is what turns a
-- duplicate delivery into the same row rather than a second copy of someone's
-- message.
CREATE UNIQUE INDEX "feedback_clientId_key" ON "feedback"("clientId");

-- CreateIndex
CREATE INDEX "feedback_createdAt_idx" ON "feedback"("createdAt");

-- CreateIndex
CREATE INDEX "feedback_installId_createdAt_idx" ON "feedback"("installId", "createdAt");

-- CreateIndex
CREATE INDEX "feedback_resolvedAt_idx" ON "feedback"("resolvedAt");

-- AddForeignKey
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_installId_fkey" FOREIGN KEY ("installId") REFERENCES "installs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
