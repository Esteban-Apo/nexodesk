# Estado de desarrollo

Última revisión: 12 de noviembre de 2026.

## Implementado

- Frontend React, TypeScript y Vite con pantalla de soporte para crear y consultar tickets, además del indicador de salud de la API.
- Frontend consulta `GET /api/health` y muestra los estados de comprobación, API disponible y error de conexión; al responder correctamente presenta el servicio y la hora de la última comprobación, con acción para reintentar.
- URL de la API configurable mediante `VITE_API_URL`, con valor predeterminado documentado `http://localhost:3000` en `frontend/.env.example` y `frontend/README.md`. No se incluyen secretos en variables `VITE_*`.
- Pantalla responsive de tickets: formulario validado con prioridades reales del backend, confirmación con código del servidor, listado ordenado por la API y estados de carga, error y lista vacía.
- Cliente HTTP y tipos de tickets separados en `frontend/src/services/` y `frontend/src/types/`; valida las respuestas, centraliza `VITE_API_URL` y cancela solicitudes al desmontar.
- Detalle accesible en `/tickets/:code`, con navegación mediante History API, carga directa desde la API, estados de carga/error/no encontrado, y resumen e información completa del ticket.
- Backend Express con TypeScript y configuración de módulos ES.
- Prisma ORM 7.10.1 configurado con PostgreSQL, URL `DATABASE_URL`, generación explícita de Prisma Client y adaptador `pg` reutilizable.
- Modelo `Ticket` con estados/prioridades enum. La migración inicial fue aplicada previamente según la confirmación del usuario.
- Rutas `POST /api/tickets` y `GET /api/tickets`: validación, persistencia Prisma, orden descendente, selección explícita de campos y máximo de 50 resultados.
- `GET /api/tickets/:code`: búsqueda por el campo único `code`, respuesta completa del ticket o HTTP 404 si no existe.
- `PATCH /api/tickets/:code/status`: valida transiciones y actualiza el ticket junto con su actividad en una transacción. Las transiciones son `OPEN → IN_PROGRESS`, `IN_PROGRESS → OPEN/RESOLVED` y `RESOLVED → IN_PROGRESS`; `CLOSED` no admite transiciones nuevas.
- Modelo `TicketActivity` para persistir los cambios de estado. La migración `20261020120000_ticket_status_activity` crea tabla, índice y relación con borrado en cascada, e inicializa el historial de tickets existentes.
- Los tickets nuevos registran su estado inicial `OPEN`. El detalle de la API incluye el historial cronológico; React ofrece acciones según el estado y muestra la actividad en español.
- Código público `NX-000001` asignado mediante secuencia PostgreSQL atómica y respaldado por la restricción única de `Ticket.code`.
- Las rutas de tickets registran en el servidor el nombre, mensaje saneado y códigos seguros de Prisma/PostgreSQL ante fallos; las respuestas HTTP mantienen mensajes genéricos.
- CORS usa la lista exacta `CORS_ORIGINS`, permite credenciales y rechaza comodines; `express.json()` limita los cuerpos a 32 KB.
- Endpoint `GET /api/health`, que responde con `status`, `service` y una marca de tiempo ISO.
- Autenticación local: modelos `User`, `Session` y `AuthIdentity`; Argon2id para contraseñas, tokens de sesión aleatorios y guardados como SHA-256, expiración de 14 días y revocación al cerrar sesión.
- Endpoints `POST /api/auth/login`, `POST /api/auth/logout` y `GET /api/auth/me`. Login limita fallos por IP y devuelve el mismo 401 para correo, contraseña o cuenta inactiva. No existe registro público.
- Middleware protege todas las rutas `/api/tickets`; los cambios requieren origen confiable y token CSRF aleatorio ligado a la sesión y almacenado como hash. `GET /api/health` sigue público.
- Cookies `HttpOnly`, `SameSite=Lax`, `Secure` en producción y prefijo `__Host-` cuando corresponde. CORS en producción exige orígenes HTTPS explícitos. El frontend conserva el token CSRF solo en memoria y nunca persiste credenciales o tokens en `localStorage`.
- Relaciones opcionales `Ticket.createdById` y `TicketActivity.actorUserId`, con `ON DELETE SET NULL`; filas anteriores siguen sin atribución ficticia. Las operaciones de tickets usan el usuario autenticado y no aceptan actor desde el cliente.
- `backend/src/auth/federated-identity.ts` define el contrato futuro de identidad externa, basado únicamente en proveedor y subject; el correo no se usa para vincular cuentas y no hay proveedor OIDC simulado.
- `npm run auth:create-admin` crea únicamente el primer usuario, después de comprobar que no haya usuarios, con bloqueo transaccional y contraseña oculta al escribir.
- Autorización de tickets centralizada por rol: `REQUESTER` crea y consulta solo sus tickets; `TECHNICIAN` consulta sus tickets asignados y la cola compartida sin asignar que tiene creador, además de cambiar estados válidos; `ADMIN` consulta todo y dispone de gestión administrativa. La API siempre toma rol e identidad de la sesión.
- Gestión administrativa de usuarios en `/admin/users`: listado, creación, cambio de rol, activación y desactivación. La última cuenta administradora activa no puede desactivarse ni cambiar a otro rol. La desactivación revoca sesiones; no hay borrado de usuarios.
- Historial administrativo de creación, cambios de rol y activación de usuarios, con actor derivado de la sesión. Las respuestas omiten hashes de contraseña y tokens.
- Asignación y retiro de técnicos desde el detalle. Solo admite usuarios activos con rol `TECHNICIAN`; los cambios registran actor y técnico anterior/nuevo. Al desactivar o degradar un técnico, sus tickets se desasignan y conservan las actividades anteriores.
- La migración de autorización renombra `AGENT` a `TECHNICIAN` preservando las cuentas y agrega `REQUESTER`; una segunda migración cambia el rol predeterminado a `REQUESTER`. No modifica asignaciones ni reatribuye tickets históricos.
- Edición de nombre y correo de usuarios. El cambio administrativo de contraseñas está deshabilitado; recuperación de administrador disponible solo mediante la CLI `auth:recover-admin`.
- `npm run auth:recover-admin` restablece desde la terminal la contraseña de una cuenta `ADMIN` olvidada y registra el evento sin actor.
- Scripts del backend: `dev` (`tsx watch`), `build` (`tsc`), `start` (`node dist/server.js`), `prisma:generate`, `prisma:migrate`, `auth:create-admin` y `auth:recover-admin`.
- Dependencias instaladas en ambas carpetas y archivos de lock npm presentes.

## Verificaciones realizadas

- `prisma validate` con una URL local de ejemplo: esquema válido.
- `npm run prisma:generate` con URL de ejemplo: Prisma Client 7.10.1 generado en `backend/src/generated/prisma`.
- 18 de octubre, antes de habilitar acceso a los puertos locales: `npm test` compiló y pasó 3 pruebas de validación; omitió 6 pruebas HTTP/de persistencia porque ese entorno no permitía enlazar `127.0.0.1` (`EPERM`). El 19 de octubre pasaron 7 pruebas HTTP/de persistencia con acceso local.
- La migración `20261018120000_ticket_code_sequence` crea la secuencia PostgreSQL utilizada para asignar códigos públicos.
- 18 de octubre, bajo restricciones de sandbox, `pg_isready` no obtuvo respuesta en `localhost:5433`; el 19 de octubre se consultó la base y se aplicó la migración de secuencia pendiente.
- `npm run build` en `backend/` y `git diff --check`: completaron sin errores.
- npm reportó cero vulnerabilidades durante la instalación de Prisma 7.10.1. Un `npm audit` posterior no pudo contactar el registro npm por un fallo DNS del entorno.
- 20 de octubre: `npm run prisma:generate` y `npx prisma validate --config prisma7.config.ts` finalizaron correctamente.
- 20 de octubre: `npm run build` del backend y frontend, `npm run lint` del frontend y `git diff --check` finalizaron sin errores.
- 20 de octubre: `npx prisma migrate deploy --config prisma7.config.ts` aplicó `20261020120000_ticket_status_activity` en PostgreSQL (`nexodesk`, `localhost:5433`).
- 20 de octubre: `npm test` pasó 3 pruebas de validación y 7 de integración, sin fallos ni omisiones. Se probaron transiciones permitidas y rechazadas, historial persistido, estado inválido y ticket inexistente.

- `npm run build` en `backend/`: completó TypeScript sin errores.
- `npm run build` en `frontend/`: completó TypeScript y Vite sin errores.
- 20 de octubre: `npm run prisma:generate` generó Prisma Client 7.10.1 con los modelos de identidad y `npx prisma validate --config prisma7.config.ts` confirmó el esquema válido.
- 20 de octubre: se verificó que `DATABASE_URL` apunta a `nexodesk` en `localhost:5433`; `pg_isready` confirmó que acepta conexiones. `npx prisma migrate deploy --config prisma7.config.ts` aplicó `20261020180000_corporate_auth_phase1` en esa base de desarrollo. La migración solo crea tablas/índices y agrega relaciones nullable con `SET NULL` para datos de tickets e historial.
- 20 de octubre: `npm test` pasó 3 pruebas de validación y 12 de integración (15 en total), sin fallos ni omisiones. Se comprobaron credenciales válidas e inválidas, sesión y token guardado como hash, cuenta inactiva, sesión revocada, acceso sin sesión, token CSRF ausente/inválido y origen no confiable, logout, salud pública y CRUD/historial de tickets persistidos.
- 20 de octubre: `npm run build` del frontend y `npm run lint` pasaron; la suite de backend volvió a compilar correctamente como parte de `npm test`.
- Las pruebas de autenticación crean cuentas temporales con hash Argon2id y las eliminan al terminar. No se creó un administrador real durante esta etapa; el entorno queda listo para `npm run auth:create-admin` en una terminal local.
- 19 de octubre: tras implementar la interfaz funcional, `npm run build` y `npm run lint` de `frontend/` finalizaron sin errores; `npm run build` del backend y `git diff --check` también pasaron.
- En la etapa anterior, el navegador devolvió `ERR_CONNECTION_REFUSED` al intentar acceder a Vite; en esta etapa, el 19 de octubre, sí se comprobó la vista de detalle en el navegador.
- Prueba visual/HTTP del 19 de octubre: se abrió `NX-000004`, se verificaron los campos del detalle y la salud verde; después de recargar la URL directa volvió a cargar el ticket, el código inexistente mostró el estado 404 y el botón de regreso abrió el listado.
- `npm test` del backend, 19 de octubre: pasaron las 3 pruebas de validación y las 7 pruebas HTTP/de PostgreSQL (10 en total), sin fallos ni omisiones. Incluyó detalle existente, detalle inexistente, creación, listado y salud; las pruebas limpiaron sus tickets temporales.
- 16 de octubre: `npm run build` en ambos proyectos completó correctamente tras implementar el indicador de salud.
- La llamada frontend valida el estado HTTP y la estructura del JSON. La cancelación con `AbortController` evita actualizar React después de desmontar el componente.
- No se pudo verificar el flujo entre frontend y backend desde el navegador en este entorno: `npm run dev` del frontend recibió `EPERM` al enlazar `127.0.0.1:5173`, y el modo `tsx watch` del backend recibió `EPERM` al crear su socket IPC en `/tmp/tsx-1000`.
- Por tanto, el resultado `HTTP 200` de `/api/health` registrado abajo prueba la ruta del backend de forma independiente; no prueba la integración desde el navegador.
- `npm run dev` en `backend/`, ejecutado con permisos elevados: inició y mostró el mensaje de que la API se ejecuta en el puerto 3000.
- `curl --max-time 5 -i http://localhost:3000/api/health`, ejecutado con permisos elevados: respondió `HTTP/1.1 200 OK` y el JSON esperado (`status: ok`, `service: nexodesk-api`, `timestamp` ISO).
- Sin permisos elevados, `npm run dev` del backend recibió `EPERM` al crear su socket IPC bajo `/tmp/tsx-1000`, y la petición HTTP no pudo abrir el socket local. Esto corresponde a las restricciones de aislamiento del entorno, no a un error observado de Express ni de la ruta.
- No hay pruebas automatizadas configuradas para el frontend.

## Pendiente

- Implementar comentarios e historial conversacional de tickets.
- Crear o confirmar una cuenta administradora local y comprobar el inicio de sesión desde el navegador.
- Implementar el flujo OIDC real solo después de elegir el proveedor corporativo, revisar su configuración y establecer el proceso administrativo para vincular `provider + subject`.
- Permitir que cada usuario cambie su propia contraseña; actualmente solo existe la recuperación local de administradores mediante `auth:recover-admin`.
- Implementar rotación de sesiones y limpieza periódica de sesiones expiradas.
- Comprobar en navegador el panel `/admin/users` con una sesión `ADMIN` (edición, confirmación simulada de reseteo e historial).
- Revisar el aviso de `pg` durante las pruebas (`client.query()` concurrente), que dejará de funcionar en pg@9.

## Autenticación corporativa — Fase 1 — 20 de octubre de 2026

- Migración aplicada: `backend/prisma/migrations/20261020180000_corporate_auth_phase1/migration.sql`. No elimina ni reasigna los datos existentes; los campos de creador/actor quedan `NULL` para registros anteriores.
- API: `POST /api/auth/login` acepta `{ "email": "...", "password": "..." }`; una autenticación correcta devuelve `{ "user": { "id", "name", "email", "role" }, "csrfToken": "..." }` y cookies de sesión. `GET /api/auth/me` devuelve el mismo usuario seguro y el token CSRF vigente. `POST /api/auth/logout` revoca la sesión y limpia cookies.
- La creación inicial de administrador es un comando CLI restringido a la base sin usuarios; no se creó cuenta ni contraseña durante esta implementación.
- El frontend inicia en una vista accesible de login cuando no hay sesión, consulta `/api/auth/me` al cargar, muestra errores y estado de envío, ofrece cierre de sesión, protege la pantalla de tickets y vuelve al login si una llamada obtiene 401.
- La verificación visual de login autenticado queda pendiente hasta que el administrador inicial se cree localmente. Los builds y las pruebas HTTP ejecutaron el código, pero no se completó un recorrido visual de navegador con credenciales.
- El login limita 8 fallos por IP durante 15 minutos usando memoria del proceso. En despliegues con varias instancias se debe mover ese límite a un almacén compartido antes de exponerlo públicamente.
- El 20 de octubre se abrió `http://localhost:5173/` en el navegador: se observó el formulario de login, la salud de API en estado disponible y el servicio `nexodesk-api`. No se autenticó desde el navegador porque aún no se creó una cuenta administrativa.

## Diagnóstico de POST /api/tickets — 19 de octubre de 2026

- La inspección de solo lectura a `localhost:5433` encontró la tabla `Ticket` (0 filas), pero no encontró `public.ticket_code_seq`; la migración `20261018120000_ticket_code_sequence` tampoco estaba registrada como aplicada.
- La causa del HTTP 500 era el `nextval` de esa secuencia inexistente, que ocurre antes de crear el ticket con Prisma. No se observaron indicios de incompatibilidad entre el modelo `Ticket` y la tabla en esta comprobación.
- Se aplicó con `prisma migrate deploy --config prisma7.config.ts` la migración existente, que solo crea y posiciona la secuencia. Prisma confirmó que se aplicó correctamente; no se cambió el esquema Prisma ni se creó otra migración.
- `POST` y `GET` ahora registran nombre y mensaje saneado de excepciones y códigos Prisma/PostgreSQL con formato reconocido. Las respuestas al cliente siguen siendo genéricas y no incluyen detalles internos.
- `npm test` se ejecutó con acceso a los puertos locales y PostgreSQL: pasaron las 3 pruebas de validación y las 6 pruebas HTTP/de base de datos, incluyendo POST, persistencia, GET, salud y dos solicitudes concurrentes; no hubo pruebas omitidas.
- Las pruebas eliminan los tickets temporales que crean. No quedó pendiente una comprobación de integración para esta etapa.

## Vista de detalle de tickets — 19 de octubre de 2026

- El backend expone `GET /api/tickets/:code`; reusa la instancia Prisma y la selección de todos los campos del ticket. Responde 404 con mensaje controlado si el código no existe.
- El frontend usa enlaces accesibles y `history.pushState`/`popstate`, sin dependencias de router. Las URL `/tickets/NX-000004` también cargan el detalle tras recargar porque la vista consulta la API por código.
- La pantalla presenta código, título, estado, prioridad, descripción completa, identificador y ambas fechas en español. Los estados y prioridades se traducen solo en la presentación.
- `npm run build` y `npm run lint` en `frontend/`, `npm run build` en `backend/` y `git diff --check` finalizaron sin errores.
- Se verificó en navegador un ticket existente, la carga directa tras recargar, el 404 visual para un código inexistente y el regreso al listado.

## Ciclo de vida e historial de tickets — 20 de octubre de 2026

- El backend responde HTTP 400 para estados inválidos, HTTP 404 para tickets inexistentes y HTTP 409 para transiciones no permitidas o conflictos concurrentes.
- Cada cambio y su registro se guardan juntos. El historial conserva estado anterior, estado nuevo y fecha; hay un evento inicial para tickets existentes y nuevos.
- El detalle React muestra las acciones válidas, errores de actualización y una línea cronológica en español, manteniendo la interfaz existente.
- La migración aditiva se aplicó a la base configurada. Conserva el enum existente, incluida la compatibilidad con `CLOSED`.
- Builds, lint, pruebas y validación Prisma de esta etapa están registrados en «Verificaciones realizadas».

## Autorización por roles — Fase 2 — 21 de octubre de 2026

- La inspección encontró `ADMIN` y `AGENT`, sin `REQUESTER` ni `TECHNICIAN`. La migración aditiva convierte `AGENT` en `TECHNICIAN`, agrega `REQUESTER` y establece `REQUESTER` como nuevo valor predeterminado. No borra cuentas ni tickets.
- `backend/src/auth/authorization.ts` define las operaciones por rol y el filtro de visibilidad. Solicitantes ven solo tickets cuyo `createdById` coincide con su sesión. Técnicos ven la cola compartida con `createdById` no nulo porque el esquema no modela asignaciones; los históricos con creador nulo quedan solo para administración. Administradores ven todos los tickets.
- POST permite creación a solicitantes y administradores. PATCH de estado permite técnicos y administradores; el control CSRF se mantiene antes de autorizar escrituras. Detalle e historial filtran por la misma política y responden 404 a tickets fuera del alcance.
- La interfaz muestra el formulario a solicitantes y administradores, las acciones de estado a técnicos y administradores, y traduce el rol en la cuenta. No se añadió gestión de usuarios ni se simularon herramientas administrativas.
- `20261021120000_requester_technician_roles` y `20261021120100_requester_default_role` se aplicaron a `nexodesk` en `localhost:5433`; `prisma migrate status` confirmó que el esquema quedó actualizado. La inspección de solo lectura confirmó `ADMIN`, `REQUESTER`, `TECHNICIAN` y default `REQUESTER`.
- `npm test` pasó 3 pruebas de validación y 15 pruebas de integración HTTP/PostgreSQL, sin fallos ni omisiones (18 en total). Incluyó límites entre roles, propiedad, cola técnica, historiales nulos, manipulación del rol, sesión, CSRF, salud y flujos anteriores. Las pruebas limpiaron sus datos temporales.
- `npm run build` en backend y frontend, `npm run lint` en frontend, `npx prisma validate --config prisma7.config.ts`, `npm run prisma:generate` y `git diff --check` finalizaron correctamente.
- El chequeo de `pg_isready` dentro del sandbox no veía el servicio; al ejecutarlo con acceso local permitido para estas verificaciones respondió `accepting connections`. No se realizó una prueba visual del frontend en navegador durante esta fase.

## Gestión administrativa de usuarios y asignación — Fase 3 — 21 de octubre de 2026

- Se añadió la migración aditiva `20261021130000_user_management_ticket_assignment`. Prisma la aplicó a `nexodesk` en `localhost:5433`; agrega la relación nullable de técnico asignado, clasifica actividades previas de creación, incorpora eventos de asignación y crea `UserActivity`. No borra tickets, usuarios ni actividades.
- `GET /api/users` y `GET /api/users/:id/activity` requieren sesión y rol `ADMIN`. `POST /api/users` crea cuentas con hash Argon2id y roles existentes; `PATCH /api/users/:id` cambia rol y activa/desactiva. No existe borrado de usuarios. Las escrituras mantienen CSRF.
- El bloqueo advisory compartido con `auth:create-admin` serializa cambios administrativos. El servidor rechaza la desactivación o degradación del último administrador activo; desactivar una cuenta revoca sus sesiones.
- `PATCH /api/tickets/:code/assignment` requiere `ADMIN` y CSRF. Solo admite técnicos activos. Las transacciones bloquean el técnico y el ticket; cambios registran actor y relación anterior/nueva en `TicketActivity`. Al desactivar o degradar un técnico, los tickets se desasignan con un evento administrativo sin borrar el ticket ni el historial.
- El filtro central permite a `TECHNICIAN` consultar tickets asignados a su cuenta y la cola compartida sin asignar con creador. Tickets asignados a otro técnico e históricos sin creador siguen ocultos; `REQUESTER` conserva el acceso a sus tickets y `ADMIN` a todos.
- React incorpora `/admin/users` para listar, crear, cambiar roles y activar/desactivar cuentas, con consulta de historial. El detalle del ticket permite asignar y retirar técnicos activos y presenta actividad con actor en español. Se reutilizaron History API, cliente HTTP, CSRF y estilos existentes; no se agregaron dependencias.
- `npx prisma migrate deploy --config prisma7.config.ts` aplicó la migración correctamente. `npm test` pasó 3 pruebas de validación de tickets, 19 pruebas adicionales y de integración HTTP/PostgreSQL (22 en total), sin fallos ni pruebas omitidas. Se verificaron permisos, creación/hash seguro, rol, activación/desactivación, revocación de sesión, actor de auditoría, asignación válida/inválida, visibilidad y persistencia de datos e historial.
- `npm run build` en backend y frontend, `npm run lint` en frontend, `npx prisma validate --config prisma7.config.ts` y `git diff --check` finalizaron correctamente. El backend no define un script `lint`; TypeScript se comprobó con `npm run build`.
- No se hizo una comprobación visual del panel autenticado en navegador. Las pruebas de HTTP ejecutaron los endpoints reales contra PostgreSQL; para revisar las pantallas, iniciar ambos servicios e ingresar con una cuenta `ADMIN` existente.

## Edición de cuentas, recuperación y auditoría — Fase 4 — 8 de noviembre de 2026

- `PATCH /api/users/:id` acepta además `name` y `email` (normalizado en minúsculas); un correo duplicado responde 409. `POST /api/users/:id/password` exige `ADMIN` y CSRF, guarda el hash Argon2id y revoca las sesiones activas del usuario.
- La configuración de Argon2id y la validación de contraseñas se centralizaron en `backend/src/auth/password.ts`, compartido por la API y los scripts de CLI.
- `npm run auth:recover-admin` lista las cuentas `ADMIN`, pide el correo y la nueva contraseña oculta, solo actualiza cuentas que siguen siendo `ADMIN` (condición incluida en la escritura) y revoca sus sesiones.
- La migración aditiva `20261108120000_user_activity_profile_password` agrega `PROFILE_UPDATED` y `PASSWORD_RESET` a `UserActivityType` y las columnas nullable `fromName`, `toName`, `fromEmail` y `toEmail` a `UserActivity`. No modifica actividades existentes. Se aplicó a `nexodesk` en `localhost:5433` y `prisma migrate diff` confirmó que la base coincide con el esquema.
- Los cambios de nombre/correo registran valores anteriores y nuevos solo de los campos que cambiaron; una edición sin cambios no genera evento. Los restablecimientos registran `PASSWORD_RESET` con el administrador como actor, o actor nulo si provienen de la CLI. El historial nunca incluye contraseñas ni hashes.
- El panel `/admin/users` muestra estos eventos en español e invalida el historial en caché del usuario después de editar, cambiar rol, activar/desactivar o restablecer la contraseña.
- `npm test` pasó 5 pruebas de validación, 5 de recuperación de administrador y 19 de integración HTTP/PostgreSQL (29 en total), sin fallos ni omisiones. `npm run build` y `npm run lint` del frontend y `git diff --check` finalizaron correctamente.
- No se hizo una comprobación visual del panel en navegador durante esta fase.

## Ciclo de vida y asignación de tickets — Fase 2 — 8 de noviembre de 2026

- La relación nullable `Ticket.assignedTechnicianId` y sus relaciones con `User` y `TicketActivity` ya existían desde `20261021130000_user_management_ticket_assignment`; no se necesita otra migración. Los tickets históricos mantienen `NULL` cuando no tenían asignación.
- `PATCH /api/tickets/:code/assignment` (ADMIN + CSRF) asigna, reasigna o desasigna en una transacción que bloquea el técnico y el ticket. El destino debe ser un usuario activo con rol `TECHNICIAN`. Cada cambio registra actor y técnico anterior/nuevo en `TicketActivity`; desactivar un técnico conserva los eventos y desasigna sus tickets.
- `GET /api/tickets` usa el filtro central: ADMIN ve todos, TECHNICIAN solo tickets asignados a su identidad, y REQUESTER solo los propios. `GET /api/tickets/unassigned` expone la bandeja pendiente únicamente a ADMIN. Detalle, historial y cambios de estado respetan el mismo alcance.
- La interfaz muestra la bandeja de tickets sin asignar para ADMIN, el responsable en las filas y detalle, acciones de asignación/reasignación con técnicos activos, y la lista de asignados para TECHNICIAN.
- Se agregó `backend/test/preflight.mjs`: el script de pruebas y la suite HTTP rechazan cualquier `DATABASE_URL` cuyo nombre de base no sea exactamente `nexodesk_test`. `preflight.test.mjs` comprueba el rechazo de la base principal antes de iniciar las pruebas de integración.

## Reglas estrictas de administración — 12 de noviembre de 2026

- Se retiró `POST /api/users/:id/password`; no existe ruta administrativa para cambiar contraseñas de usuarios.
- En `/admin/users`, «Forzar reseteo de contraseña» abre una confirmación temporal y ejecuta solo un mock. No modifica contraseña, sesiones ni historial.
- `PATCH /api/users/:id` rechaza con HTTP 409 la autodesactivación de la cuenta autenticada. La interfaz marca la cuenta propia y deshabilita esa acción.
- Se mantiene el bloqueo transaccional que impide desactivar o degradar al último administrador activo. No hay endpoint para eliminar usuarios, incluida la eliminación propia.
- La suite de integración se actualizó para cubrir el rechazo de autodesactivación, la ausencia del endpoint de contraseña y la ausencia de eliminación. Esta revisión no ejecutó las pruebas de integración.

## Asignación y atención de tickets — fase actual — 19 de noviembre de 2026

- La validación del flujo existente encontró creación y lectura filtrada por rol, cola sin asignar para ADMIN, asignación/reasignación exclusiva de ADMIN y registro del historial. Faltaban la consulta de carga de técnicos, la prioridad editable durante la atención, la solución persistida y limitar los cambios de estado al técnico asignado.
- El campo nullable `Ticket.assignedToId` referencia al técnico responsable y conserva tickets sin asignación. La migración `20261119120000_ticket_solution_priority` renombra la columna anterior preservando la FK y los datos, y agrega solución e historial de prioridad y solución.
- REQUESTER crea y consulta solo sus tickets y puede ver responsable, estado, actualizaciones y solución; no puede modificar estado, prioridad ni asignación. ADMIN consulta todos los casos y el historial, asigna/reasigna técnicos activos, ve la bandeja pendiente y consulta carga total y activa por técnico. TECHNICIAN solo ve tickets asignados a su identidad y puede cambiar prioridad, aplicar transiciones válidas y registrar/actualizar soluciones; no puede cambiar asignaciones.
- Los cambios de estado, prioridad y solución se actualizan con comprobaciones de pertenencia al técnico asignado y se escriben junto al evento de auditoría en transacciones. El administrador conserva lectura global, pero ya no puede cambiar estados directamente.
- La interfaz de detalle permite gestionar estos campos al técnico asignado y presenta al solicitante/admin el estado actual, responsable, solución e historial cronológico. El dashboard de administración muestra conteos de carga para técnicos activos. Las listas y la bandeja pendiente devuelven todos los resultados, no se detienen en las primeras 50 filas.
- `npm test` pasó 2 pruebas de preflight, 6 de validación, 5 de recuperación administrativa y 20 de integración (33 en total, sin omisiones). Se probaron reglas de rol, asignación, solución, prioridad, carga y listas con más de 50 tickets. La migración se aplicó a `nexodesk_test` para las pruebas y a `nexodesk` en `localhost:5433` para corregir el desfase de esquema reportado; `prisma migrate status` confirma que está actualizada.
- `npm run build` en backend y frontend, `npm run lint` del frontend y `git diff --check` finalizaron correctamente.
