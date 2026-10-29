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

Configura `CORS_ORIGINS` con el origen exacto del frontend (por defecto local, `http://localhost:5173`). Las rutas de tickets y usuarios exigen sesión; las operaciones administrativas requieren el rol `ADMIN`. `GET /api/health` permanece público. Las cookies de sesión son HttpOnly, y las escrituras usan un token CSRF de sesión. En producción define orígenes HTTPS explícitos; configura `AUTH_COOKIE_SAME_SITE=none` solo cuando frontend y API estén en sitios distintos y ambos usen HTTPS.

La API almacena únicamente hashes de las contraseñas Argon2id, los tokens de sesión y los tokens CSRF. No uses contraseñas reales en pruebas ni en variables `VITE_*`.

### Roles y acceso a tickets

Los roles vigentes son `REQUESTER`, `TECHNICIAN` y `ADMIN`. Los solicitantes crean y consultan sus propios tickets; los técnicos ven los tickets asignados a ellos y la cola compartida de tickets sin asignar que tienen creador, y pueden cambiar estados válidos; los administradores consultan todos los tickets, gestionan usuarios y asignan tickets. La API obtiene rol e identidad de la sesión autenticada y aplica las reglas en cada solicitud.

La pantalla de administración está disponible en `/admin/users` para cuentas `ADMIN`. Desde ella se pueden listar, crear, activar, desactivar y cambiar el rol de usuarios. La API administrativa requiere sesión `ADMIN`; sus escrituras también requieren CSRF. Las cuentas no se eliminan y la última cuenta administradora activa no puede desactivarse ni perder el rol `ADMIN`. La desactivación revoca sus sesiones y retira las asignaciones activas.

La asignación se registra en el historial del ticket junto con el administrador que la realizó. Los cambios de creación, rol y activación de usuarios se registran en un historial administrativo. Una desactivación o cambio de rol que retire el acceso técnico deja los tickets sin asignar y conserva sus actividades anteriores.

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
