# Flujo de ramas de NexoDesk

Este flujo mantiene `main` estable para producción y separa los cambios que aún están en desarrollo.

## Ramas

- `main`: versión estable. No se desarrolla directamente aquí.
- `develop`: integración de los cambios en curso. Es la rama de trabajo actual.
- `feature/<tema>`: rama temporal para una funcionalidad concreta. Se crea desde `develop`.

## Empezar una funcionalidad

```bash
git switch develop
git pull --ff-only origin develop
git switch -c feature/<tema>
```

Ejemplo: `git switch -c feature/filtros-de-tickets`.

Trabaja y crea commits en la rama `feature/*`. Cuando termines, valida la funcionalidad y fusiónala a `develop` mediante una solicitud de cambio o una revisión local.

```bash
git add <archivos>
git commit -m "Describe el cambio"
git push -u origin feature/<tema>
```

## Promover cambios validados

Primero integra `feature/*` en `develop` y valida el conjunto integrado. Cuando `develop` esté listo para producción, revisa sus cambios y crea una solicitud de cambio de `develop` a `main`.

En un flujo local sin plataforma de solicitudes de cambio:

```bash
git switch develop
git pull --ff-only origin develop
# Ejecuta las validaciones del proyecto y revisa git diff.
git switch main
git pull --ff-only origin main
git merge --no-ff develop
git push origin main
```

La protección más segura para el remoto es exigir revisión y validaciones antes de aceptar cambios a `main`, y deshabilitar los pushes directos cuando el proveedor lo permita.

## Estado inicial

La rama `develop` se creó desde el `main` sincronizado con `origin/main`. Los cambios que estaban en curso se conservaron en `develop` para separarlos de producción.
