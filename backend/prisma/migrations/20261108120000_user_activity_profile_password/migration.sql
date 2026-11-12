-- Auditoría de cambios de nombre/correo y restablecimientos de contraseña.
-- Migración aditiva: no modifica ni elimina actividades existentes.
ALTER TYPE "public"."UserActivityType" ADD VALUE 'PROFILE_UPDATED';
ALTER TYPE "public"."UserActivityType" ADD VALUE 'PASSWORD_RESET';

ALTER TABLE "public"."UserActivity"
    ADD COLUMN "fromName" VARCHAR(120),
    ADD COLUMN "toName" VARCHAR(120),
    ADD COLUMN "fromEmail" VARCHAR(320),
    ADD COLUMN "toEmail" VARCHAR(320);
