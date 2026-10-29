CREATE TYPE "public"."TicketActivityType" AS ENUM (
    'CREATED',
    'STATUS_CHANGED',
    'ASSIGNED',
    'UNASSIGNED'
);

CREATE TYPE "public"."UserActivityType" AS ENUM (
    'CREATED',
    'ROLE_CHANGED',
    'ACTIVATED',
    'DEACTIVATED'
);

ALTER TABLE "public"."Ticket"
    ADD COLUMN "assignedTechnicianId" UUID;

CREATE INDEX "Ticket_assignedTechnicianId_createdAt_idx"
    ON "public"."Ticket"("assignedTechnicianId", "createdAt");

ALTER TABLE "public"."Ticket"
    ADD CONSTRAINT "Ticket_assignedTechnicianId_fkey"
    FOREIGN KEY ("assignedTechnicianId") REFERENCES "public"."User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "public"."TicketActivity"
    ALTER COLUMN "toStatus" DROP NOT NULL,
    ADD COLUMN "type" "public"."TicketActivityType" NOT NULL DEFAULT 'STATUS_CHANGED',
    ADD COLUMN "fromAssigneeId" UUID,
    ADD COLUMN "toAssigneeId" UUID;

UPDATE "public"."TicketActivity"
SET "type" = 'CREATED'
WHERE "fromStatus" IS NULL;

CREATE INDEX "TicketActivity_fromAssigneeId_idx"
    ON "public"."TicketActivity"("fromAssigneeId");
CREATE INDEX "TicketActivity_toAssigneeId_idx"
    ON "public"."TicketActivity"("toAssigneeId");

ALTER TABLE "public"."TicketActivity"
    ADD CONSTRAINT "TicketActivity_fromAssigneeId_fkey"
    FOREIGN KEY ("fromAssigneeId") REFERENCES "public"."User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE,
    ADD CONSTRAINT "TicketActivity_toAssigneeId_fkey"
    FOREIGN KEY ("toAssigneeId") REFERENCES "public"."User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "public"."UserActivity" (
    "id" UUID NOT NULL,
    "type" "public"."UserActivityType" NOT NULL,
    "actorUserId" UUID,
    "subjectUserId" UUID,
    "fromRole" "public"."UserRole",
    "toRole" "public"."UserRole",
    "fromIsActive" BOOLEAN,
    "toIsActive" BOOLEAN,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserActivity_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "UserActivity_subjectUserId_createdAt_idx"
    ON "public"."UserActivity"("subjectUserId", "createdAt");
CREATE INDEX "UserActivity_actorUserId_createdAt_idx"
    ON "public"."UserActivity"("actorUserId", "createdAt");

ALTER TABLE "public"."UserActivity"
    ADD CONSTRAINT "UserActivity_actorUserId_fkey"
    FOREIGN KEY ("actorUserId") REFERENCES "public"."User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE,
    ADD CONSTRAINT "UserActivity_subjectUserId_fkey"
    FOREIGN KEY ("subjectUserId") REFERENCES "public"."User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
