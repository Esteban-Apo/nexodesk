# Criterios de diseño de NexoDesk

Guía de referencia basada en la interfaz implementada en `frontend/src/` (noviembre de 2026). Describe el sistema visual vigente para orientar nuevas pantallas y componentes. Los valores marcados como actuales reflejan el código; no constituyen una identidad corporativa formal aprobada.

La referencia fuente compartida por el usuario está en [Criterios de diseño de NexoDesk (PDF)](<design/Criterios de diseño de NexoDesk.pdf>). Consúltala junto con esta guía al crear páginas o componentes de frontend.

## Dirección visual

- Interfaz de soporte clara, sobria y de baja fricción. La información y las acciones principales deben leerse rápido.
- Fondo gris azulado muy claro, superficies blancas, bordes suaves y sombras discretas.
- Violeta como acento principal de marca e interacción. Azul acompaña algunos elementos informativos; verde, ámbar y rojo comunican estados.
- Usar espacio en blanco, jerarquía tipográfica y agrupación por paneles para ordenar pantallas densas.
- Mantener un tono visual consistente entre el centro de soporte, el detalle de ticket y administración.

## Colores actuales

| Uso | Valor actual | Aplicación |
| --- | --- | --- |
| Fondo de aplicación | `#f8f9fc` | Fondo general de la página |
| Superficie | `#ffffff` | Paneles, controles y tarjetas |
| Borde | `#e9eaf1` | Separadores y contornos suaves |
| Texto principal | `#24283a` | Títulos y contenido destacado |
| Texto base | `#252a3a` | Texto general |
| Acento principal | `#635bd6` | Acción primaria, marca e interacción |
| Acento violeta claro | `#f0efff` | Selección activa, fondos de icono y hover |
| Texto secundario | `#788092` | Descripciones y apoyo |
| Azul auxiliar | `#4674bc` / `#eaf3ff` | Iconografía informativa |
| Éxito | `#20a46b` y tonos `#eefaf3` | Salud disponible y confirmaciones |
| Advertencia | `#e0a32a` y tono `#fff4d9` | Estado de comprobación |
| Error | `#da4a4a` y tonos `#fff2f1` | Error de conexión y validación |

El violeta aparece con pequeñas variaciones (`#625bd0`, `#635bdb`, `#6f68cf`, entre otras) en los estilos actuales. Para código nuevo, usar primero las variables CSS existentes (`--bg`, `--surface`, `--border`, `--text-h`, `--accent`) y, si se amplía el sistema, consolidar esos tonos como tokens antes de agregar valores sueltos.

## Tipografía y forma

- Familia: `Inter`, con fallback a fuentes de sistema sans serif.
- Títulos: peso semibold o bold, color oscuro y espaciado ligeramente cerrado. El título principal usa tamaño fluido de `32–43px`.
- Texto de interfaz: normalmente `12–15px`; las etiquetas son pequeñas y semibold.
- Etiquetas de sección: mayúsculas, violeta o gris, tamaño pequeño y espaciado entre letras amplio.
- Radio habitual: controles `8–9px`, navegación `9px`, iconos de sección `12px`, paneles `17px`, indicadores tipo píldora `999px`.
- Sombras suaves y de baja opacidad. Evitar bordes oscuros o sombras fuertes que compitan con el contenido.

## Marca y logos

- Nombre visible: **NexoDesk**, con “Nexo” destacado y “Desk” más ligero.
- Marca que se muestra en la barra superior: una “N” blanca dentro de un cuadrado violeta degradado, con esquinas redondeadas asimétricas y sombra suave. Está construida con HTML/CSS (`.brand-mark`), no es un archivo de logo independiente.
- No se encontró un manual de marca ni un logotipo vectorial oficial en el repositorio. No redibujar ni inventar variantes como si fueran oficiales; reutilizar la marca CSS existente mientras no haya un recurso aprobado.
- El favicon enlazado desde `frontend/index.html` es `frontend/public/favicon.svg`, cuyo dibujo actual es el rayo violeta del starter de Vite. No coincide con la marca N de la aplicación y debería sustituirse por un favicon de NexoDesk cuando se defina el recurso.
- `frontend/public/icons.svg` contiene símbolos ajenos a la identidad de NexoDesk. No usarlo como fuente de iconografía de producto sin revisarlo.

## Estructura de pantalla

1. **Barra superior** (`.topbar`): marca a la izquierda, navegación principal en el centro y utilidades a la derecha (estado de API, perfil y cierre de sesión). En pantallas estrechas, navegación y utilidades pasan a filas separadas.
2. **Introducción de página** (`.page-intro`): etiqueta breve, título principal y una frase que explica el propósito o contexto del usuario.
3. **Contenido principal** (`.workspace-grid`): paneles agrupados por tarea. En el centro de soporte, formulario y lista de tickets se presentan en dos columnas; vistas de detalle y administración usan secciones y subpaneles adecuados a su contenido.
4. **Paneles** (`.panel`): fondo blanco, borde fino, radio amplio, relleno generoso; encabezado con icono, kicker y título. Los contadores y acciones relacionadas permanecen junto al encabezado.
5. **Pie** (`.page-footer`), cuando aplique, para información secundaria.

Ancho de contenido habitual: máximo `1120px` para páginas y `1240px` para la barra superior. El diseño cambia a una columna hasta `800px`; en móviles (`480px`) reduce márgenes, ajusta la navegación y conserva controles legibles.

## Componentes y estados

- **Acción primaria:** relleno violeta, texto blanco, radio de `9px`; reservar para la acción principal de cada formulario o flujo.
- **Acción secundaria:** superficie blanca, borde violeta suave y texto violeta.
- **Campos:** etiqueta explícita, control blanco con borde tenue, ayuda debajo cuando aporte contexto; foco visible violeta con halo suave.
- **Listas y tablas:** priorizar escaneo rápido, metadatos agrupados y acciones cercanas al registro relacionado.
- **Estados de ticket:** las insignias deben combinar etiqueta textual y color. Prioridad, estado y asignación son conceptos distintos.
- **Estados de interfaz:** diseñar carga, vacío, error y éxito junto al estado normal; usar `role="status"` o `role="alert"` según corresponda.
- **Iconos:** actualmente se usan glifos de texto en varios puntos. Mantener tamaño, alineación y contraste consistentes; no depender del icono para transmitir el significado.

## Accesibilidad y adaptación

- Conservar el idioma español y nombres claros en etiquetas, acciones y navegación.
- Asociar cada campo con su etiqueta; no usar placeholder como reemplazo de una etiqueta.
- Mantener indicadores de foco visibles, texto alternativo o nombre accesible para controles solo con icono, y estados que no dependan únicamente del color.
- Respetar el orden semántico de encabezados y regiones, y conservar controles utilizables con teclado.
- Mantener el ancho mínimo de página actual (`320px`) y reorganizar columnas en móvil sin ocultar acciones necesarias.
- Respetar `prefers-reduced-motion` para animaciones y transiciones.

## Al implementar una vista nueva

- Reutilizar tokens y clases existentes antes de definir colores, radios o sombras nuevos.
- Seguir la jerarquía: barra superior → introducción de página → paneles por tarea → pie secundario.
- Mantener un único acento fuerte por pantalla y usar los colores de estado solo para comunicar significado.
- Añadir versiones responsive y estados de carga, vacío y error junto con el contenido principal.
- Si se incorpora un logo oficial, actualizar de forma coherente la marca del encabezado, el favicon y los metadatos de la aplicación.

## Referencias en el código

- Tokens globales y tipografía: `frontend/src/index.css`.
- Componentes y reglas visuales: `frontend/src/App.css`.
- Estructura de aplicación y marca del encabezado: `frontend/src/App.tsx`.
- Favicon: `frontend/public/favicon.svg` y referencia en `frontend/index.html`.
