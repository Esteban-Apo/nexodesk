-- Renombra la FK conservando sus asignaciones y agrega solución e historial de prioridad.
ALTER TYPE "public"."TicketActivityType" ADD VALUE 'PRIORITY_CHANGED';
ALTER TYPE "public"."TicketActivityType" ADD VALUE 'SOLUTION_UPDATED';

ALTER TABLE "public"."Ticket" RENAME COLUMN "assignedTechnicianId" TO "assignedToId";
ALTER INDEX "public"."Ticket_assignedTechnicianId_createdAt_idx" RENAME TO "Ticket_assignedToId_createdAt_idx";
ALTER TABLE "public"."Ticket"
    RENAME CONSTRAINT "Ticket_assignedTechnicianId_fkey" TO "Ticket_assignedToId_fkey";

ALTER TABLE "public"."Ticket"
    ADD COLUMN "solution" TEXT;

ALTER TABLE "public"."TicketActivity"
    ADD COLUMN "fromPriority" "public"."TicketPriority",
    ADD COLUMN "toPriority" "public"."TicketPriority",
    ADD COLUMN "fromSolution" TEXT,
    ADD COLUMN "toSolution" TEXT;
