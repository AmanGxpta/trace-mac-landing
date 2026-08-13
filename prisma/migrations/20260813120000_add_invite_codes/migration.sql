-- CreateTable
CREATE TABLE "invite_codes" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT,
    "maxRedemptions" INTEGER,
    "expiresAt" TIMESTAMP(3),
    "trialDays" INTEGER,
    "note" TEXT,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "invite_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invite_redemptions" (
    "id" TEXT NOT NULL,
    "codeId" TEXT NOT NULL,
    "installId" TEXT NOT NULL,
    "redeemedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "trialDays" INTEGER,
    "expiresAt" TIMESTAMP(3),

    CONSTRAINT "invite_redemptions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "invite_codes_code_key" ON "invite_codes"("code");

-- CreateIndex
CREATE INDEX "invite_codes_closedAt_idx" ON "invite_codes"("closedAt");

-- CreateIndex
CREATE UNIQUE INDEX "invite_redemptions_installId_key" ON "invite_redemptions"("installId");

-- CreateIndex
CREATE INDEX "invite_redemptions_codeId_idx" ON "invite_redemptions"("codeId");

-- AddForeignKey
ALTER TABLE "invite_redemptions" ADD CONSTRAINT "invite_redemptions_codeId_fkey" FOREIGN KEY ("codeId") REFERENCES "invite_codes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invite_redemptions" ADD CONSTRAINT "invite_redemptions_installId_fkey" FOREIGN KEY ("installId") REFERENCES "installs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill: the one code that existed before this table did.
--
-- Every beta build shipped so far carried a single SHA-256 of WINHELPWIN and
-- checked it locally, so a beta install *is* a WINHELPWIN redemption — it is
-- the only string that could have unlocked it. Those apps never stored the
-- plaintext and so can never report it themselves; if this backfill doesn't
-- claim them here, the whole existing fleet reads as "no channel" forever and
-- the first real channel comparison starts from a hole.
--
-- Attributed at `firstSeenAt` rather than now, because that is when the code
-- was actually typed. `expiresAt` is left null: what those installs were
-- granted came from the build's own TraceBetaDays, and inventing a date here
-- would put a number in the admin panel that nothing on the device agrees with.
INSERT INTO "invite_codes" ("id", "code", "label", "note", "createdAt", "updatedAt")
VALUES (
    gen_random_uuid()::text,
    'WINHELPWIN',
    'early beta',
    'The original baked-in code, from before codes were dynamic. Every install that predates this table is attributed to it.',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
);

INSERT INTO "invite_redemptions" ("id", "codeId", "installId", "redeemedAt")
SELECT
    gen_random_uuid()::text,
    (SELECT "id" FROM "invite_codes" WHERE "code" = 'WINHELPWIN'),
    i."id",
    i."firstSeenAt"
FROM "installs" i
WHERE i."channel" = 'beta'
ON CONFLICT ("installId") DO NOTHING;
