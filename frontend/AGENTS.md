# Referencia de diseño para frontend

Antes de crear una página o rediseñar una vista de NexoDesk:

1. Consulta el [PDF con los criterios de diseño](../docs/design/Criterios%20de%20dise%C3%B1o%20de%20NexoDesk.pdf) y el [resumen en Markdown](../docs/criterios-diseno-nexodesk.md).
2. Úsalos como referencia visual del producto: jerarquía de página, colores, tipografía, paneles, estados, accesibilidad y comportamiento responsive.
3. Reutiliza primero los tokens y patrones existentes en `src/index.css`, `src/App.css` y los componentes de `src/components/`.
4. Incluye los estados de carga, vacío, error y éxito que apliquen; conserva etiquetas, navegación por teclado, foco visible y adaptación a móvil.
5. Trata el PDF como referencia de diseño, no como especificación funcional independiente. Los requisitos directos del usuario para la página actual determinan su comportamiento y pueden pedir una variación visual concreta.

El documento describe la interfaz vigente; no representa un manual de marca formal ni autoriza cambios de producto por sí solo.
