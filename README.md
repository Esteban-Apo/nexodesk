# NexoDesk

NexoDesk es una aplicación Full Stack para gestionar incidentes y solicitudes de soporte técnico. El repositorio separa la aplicación web (`frontend/`), la API (`backend/`) y la documentación (`docs/`).

## Requisitos

- Node.js 22 o posterior y npm (Argon2 requiere una versión compatible de Node).

## Ejecutar el frontend

```bash
cd frontend
npm run dev
```

Vite sirve la aplicación de desarrollo (por defecto en `http://localhost:5173`).

## Ejecutar el backend

En otra terminal:

```bash
cd backend
npm run dev
```

El servidor Express usa el puerto definido por `PORT` o `3000` si no se define. La ruta implementada para comprobar el servicio es `GET /api/health`.

## PostgreSQL y Prisma (backend)

El backend usa Prisma ORM 7 con PostgreSQL. Para preparar una base de datos local llamada `nexodesk`:

1. Inicia el servicio local de PostgreSQL.
2. Crea la base con `createdb -p 5433 nexodesk`, o desde `psql -p 5433`/pgAdmin ejecuta `CREATE DATABASE nexodesk;` con un usuario que tenga permiso.
3. Desde `backend/`, copia `.env.example` a `.env` y reemplaza `USER` y `PASSWORD` por las credenciales locales. La URL local de este proyecto usa el puerto `5433`: `postgresql://USUARIO:CONTRASEÑA@localhost:5433/nexodesk?schema=public`. `.env` está excluido de Git.
4. Ejecuta `npm run prisma:generate` para generar Prisma Client y `npm run prisma:migrate` para aplicar las migraciones pendientes en desarrollo.

### Autenticación local

La primera cuenta se crea desde `backend/` con `npm run auth:create-admin`. El comando solo funciona cuando no existe ningún usuario, solicita nombre y correo, y pide la contraseña sin mostrarla ni guardarla en el repositorio. No hay registro público.

Si se olvida el correo o la contraseña de una cuenta administradora local, ejecuta `npm run auth:recover-admin` desde `backend/` en una terminal interactiva. El comando lista las cuentas `ADMIN` mostrando nombre, correo y estado; pide el correo a recuperar y solicita dos veces la nueva contraseña sin mostrarla. Solo restablece cuentas que aún tienen rol `ADMIN`, guarda el hash con Argon2id y revoca sus sesiones activas. No cambia el resto de los datos de la cuenta. La contraseña debe tener al menos 12 caracteres y no superar 1024 bytes. Verifica el acceso iniciando sesión con el correo listado y la nueva contraseña.

Configura `CORS_ORIGINS` con el origen exacto del frontend (por defecto local, `http://localhost:5173`). Las rutas de tickets y usuarios exigen sesión; las operaciones administrativas requieren el rol `ADMIN`. `GET /api/health` permanece público. Las cookies de sesión son HttpOnly, y las escrituras usan un token CSRF de sesión. En producción define orígenes HTTPS explícitos; configura `AUTH_COOKIE_SAME_SITE=none` solo cuando frontend y API estén en sitios distintos y ambos usen HTTPS.

La API almacena únicamente hashes de las contraseñas Argon2id, los tokens de sesión y los tokens CSRF. No uses contraseñas reales en pruebas ni en variables `VITE_*`.

### Roles y acceso a tickets

Los roles vigentes son `REQUESTER`, `TECHNICIAN` y `ADMIN`. Los solicitantes crean tickets y consultan solo los propios, incluido su responsable, estado, actividad y solución. Los técnicos consultan únicamente los tickets asignados a su cuenta y pueden actualizar prioridad, aplicar transiciones permitidas y registrar soluciones. Los administradores consultan todos los tickets y su historial, asignan o reasignan técnicos y consultan su carga de trabajo (`GET /api/tickets/workload`). La bandeja sin asignar (`GET /api/tickets/unassigned`) y la carga de trabajo son exclusivas de `ADMIN`. La relación nullable `Ticket.assignedToId` permite mantener tickets pendientes de asignación. Cada cambio de asignación, prioridad, solución o estado queda en el historial. La API obtiene rol e identidad de la sesión autenticada y aplica las reglas en cada solicitud.

La pantalla de administración está disponible en `/admin/users` para cuentas `ADMIN`. Desde ella se pueden listar, crear y editar nombre/correo, cambiar el rol y activar/desactivar cuentas. Las rutas disponibles son `GET /api/users`, `POST /api/users`, `PATCH /api/users/:id` y `GET /api/users/:id/activity`; requieren una sesión `ADMIN` y las escrituras requieren CSRF. No hay una operación para eliminar usuarios ni un endpoint administrativo para cambiar contraseñas. La opción «Forzar reseteo de contraseña» de la interfaz es solo una confirmación simulada y no cambia credenciales ni sesiones. Un administrador no puede desactivar su propia cuenta; la última cuenta administradora activa no puede desactivarse ni perder el rol `ADMIN`.

La asignación se registra en el historial del ticket junto con el administrador que la realizó. La creación, los cambios de nombre/correo, rol y activación, y las recuperaciones de contraseña ejecutadas por `auth:recover-admin` se registran en un historial administrativo que nunca incluye contraseñas ni hashes. La confirmación simulada de reseteo no crea actividad. Una desactivación o cambio de rol que retire el acceso técnico deja los tickets sin asignar y conserva sus actividades anteriores.

Aplica cambios de esquema pendientes desde `backend/` con `npx prisma migrate deploy --config prisma7.config.ts` (o `npm run prisma:migrate` en desarrollo). No se aplican migraciones automáticamente al iniciar el backend.

La migración inicial se encuentra en `backend/prisma/migrations/`. La configuración no aplica migraciones automáticamente al arrancar el backend.

Para compilar y ejecutar la salida compilada:

```bash
cd backend
npm run build
npm start
```

## Compilar

```bash
cd frontend
npm run build

cd ../backend
npm run build
```

## Estado y documentación

Consulta [docs/development-status.md](docs/development-status.md) para las funcionalidades implementadas, las verificaciones realizadas y el trabajo pendiente.

Para trabajar con ramas de funcionalidades y promover cambios validados a producción, sigue el [flujo de ramas](docs/flujo-de-ramas.md).
