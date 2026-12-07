# Feedback visual

Extensión local de Chrome Manifest V3 para guardar capturas comentadas por web o proyecto.

## Instalación y uso

1. Abrí `chrome://extensions`, activá **Modo desarrollador** y elegí **Cargar descomprimida**. Seleccioná [extension](./extension). Si ya la tenías cargada, presioná **Recargar** en la extensión y actualizá Way.
2. Activá **Feedback visual** desde el menú de extensiones o con **Opción + Mayús + V** en Mac y **Alt + Mayús + V** en los demás sistemas.
3. Usá **Activar sesión** para empezar. En una web nueva, esto también crea su proyecto. Abrí **Configuración** desde el engranaje del panel y elegí dónde guardar los reportes. Si querés compartir el destino entre varias webs, ingresá sus URLs en el mismo proyecto, una por línea. Se agrupan por protocolo, host y puerto.
4. Arrastrá el panel por el encabezado. Elegí **Elemento** para marcar con un clic, **Texto** para citar o **Área libre** para dibujar un rectángulo. Los cinco colores de **Próxima marca** se aplican desde la siguiente selección. Cada reporte conserva el color con el que se creó.
5. Escribí el comentario y hacé clic en la miniatura para ampliar la captura con el comentario actual. Alterná **Ajustar** y **100 %** para leer los detalles; **Esc** vuelve al editor sin perder el texto. Después elegí **Guardar reporte**. El PNG muestra el área visible completa, la marca y el comentario debajo de la página.

Configuración muestra la versión cargada en Chrome. Si aparece un aviso de actualización, recargá la extensión en `chrome://extensions` y actualizá Way.

Si ya habías elegido una carpeta en una versión anterior, usá **Asignar carpeta anterior** para vincularla al proyecto abierto. Los reportes anteriores siguen disponibles desde el índice de esa carpeta.

**Abrir carpeta** muestra el destino guardado en el selector de carpetas del sistema. Podés explorar la carpeta y cerrar el selector sin cambiar el destino. Para elegir otro destino, usá **Cambiar carpeta**.

## Reportes en la pantalla

Al abrir Feedback visual, cada círculo indica cuántos reportes tiene esa selección en la pantalla actual. Incluye las sesiones anteriores de la carpeta del proyecto. Pasá el cursor sobre el círculo para resaltar la selección y leer sus comentarios en el panel. Hacé clic para mantener el detalle abierto. **Cerrar detalle** o **Escape** vuelve a los círculos.

El botón del ojo permite ocultar y mostrar las marcas. Si volvés a seleccionar una zona reportada, el panel muestra los comentarios antes de tomar la captura. Elegí **Volver** o **Crear otro reporte**. Las marcas anteriores quedan fuera del PNG.

Desactivá **Modo reporte** para hacer clic, escribir y navegar por la web con el panel a la vista. El panel sigue pausado al cambiar de página dentro del mismo origen y pestaña. Volvé a activar el interruptor para marcar otra selección.

Los reportes se buscan por origen y ruta, sin query ni fragmento. Cuando cambia el contenido o un área anterior solo tiene coordenadas, **Reportes sin ubicación** permite leer el comentario y ver la captura original. El historial está pensado para una persona, una PC y un perfil de Chrome. Los proyectos creados en otros perfiles tienen identidades diferentes: compartir una carpeta no garantiza ver sus reportes en el panel ni en Reportes. El índice en disco recorre los reportes de la carpeta.

## Sesiones y archivos

Usá **Activar sesión** en el panel de marcado. Si la web todavía no tiene proyecto, se crea uno con su dominio como nombre. Podés elegir luego la primera carpeta desde Configuración y seguir usando la sesión activa. El primer guardado también puede iniciar una sesión cuando ya hay carpeta. La sesión sigue activa al recargar la web o reiniciar Chrome. Usá **Finalizar sesión** en el panel o en Configuración para cerrarla. Cambiar una carpeta ya asignada también la cierra. La carpeta de sesión se crea al guardar su primer reporte. El indicador es verde con una sesión activa, rojo después de finalizarla y gris antes de la primera activación.

```text
carpeta-del-proyecto/
├── index.html
└── sesion-2026-11-24-171530--a1b2c3d4e5f6/
    ├── index.html
    └── este-boton-deberia-ser-gra--0ad9b0f91cdd/
        ├── captura.png
        ├── reporte.md
        └── reporte.json
```

El nombre de cada reporte usa hasta 26 caracteres del comentario normalizado y un ID corto. Usa el UUID completo si el comentario queda sin caracteres aptos para el nombre. Al guardar, el panel muestra la ruta del reporte desde la carpeta de destino. El índice general agrupa por sesión y enlaza a su índice individual. Ambos permiten buscar por texto, web o ID. **Actualizar lista de reportes** vuelve a generar el índice general y los de cada sesión desde los reportes ya guardados. Para compartir todo sin conexión, copiá la carpeta del proyecto. También podés copiar solo la carpeta de una sesión y abrir su índice.

Al crear un reporte podés asignarle **Área de resolución** (Diseño en Figma o Desarrollo), **Prioridad** (Alta, Media o Baja) y **Tipo de issue** (Quality review o Change request). Para cambiar los valores disponibles, abrí **Configuración → Clasificación de reportes**, escribí el nombre, elegí un color y pulsá **+**. Podés cambiar el color desde la muestra junto a cada estado y eliminarlo con **×**. En proyectos existentes, los cambios se guardan al instante. Los chips aparecen en el listado y al abrir un marcador en la página. En **Reportes → Clasificar** podés actualizar reportes anteriores. Quitar una opción del proyecto conserva ese valor en los reportes que ya lo usan.

Si falla la escritura, recuperá la captura y el comentario en **Borradores**. La lista y el borrado general se limitan al proyecto seleccionado. Elegí **Todos los proyectos** para ver todos los borradores. Cuando ya se inició la escritura, el reintento usa la carpeta, la sesión y el nombre de reporte originales. Antes de confirmar el JSON podés corregir el comentario y la clasificación al reintentar. Una vez confirmado el reporte, esos campos quedan fijos y el reintento solo completa la recuperación y el índice. Para reclasificarlo después, usá **Reportes → Clasificar**. En Borradores también podés ampliar la miniatura.

Cada carpeta nueva contiene también `pendiente.json`, un registro auxiliar de recuperación. Conservá ese archivo al copiar una operación pendiente. Los reportes v1/v2 anteriores sin ese archivo siguen siendo compatibles. Si una operación quedó interrumpida, **Actualizar lista de reportes** completa las escrituras que ya tienen PNG estable; si todavía falta el PNG, reintentá desde Borradores. Los archivos pendientes o inválidos se identifican por su ruta en Reportes y en el índice, sin ocultar los demás reportes. La reclasificación conserva las notas agregadas a Markdown y se recupera con el mismo mecanismo.

## Exportar reportes a un agente

Abrí **Reportes** desde el menú lateral y elegí el proyecto en el encabezado. La miniatura y el botón del ojo abren la captura original en otra pestaña. Podés combinar los filtros de área de resolución, prioridad y tipo de issue con la búsqueda. La exportación comienza con los resultados visibles y permite ajustar los filtros y la selección por reporte o sesión. Los índices en disco ofrecen los mismos controles. Para actualizar un índice anterior, usá **Actualizar lista de reportes** en Configuración.

La exportación abre un chat para toda la selección. **Una tarea** agrupa todos los reportes. Con **Una tarea por reporte**, el prompt le pide al agente proponer una tarea independiente por reporte y esperar que confirmes la creación y el inicio de las tareas y elijas el modelo. En esa opción, el selector junto a **Copiar** permite copiar todos los reportes o uno individual. Chrome y el sistema operativo pueden pedir confirmación antes de abrir una aplicación.

| Agente de escritorio | Capturas y proyecto |
| --- | --- |
| Claude Cowork | Adjunta los PNG al borrador cuando las rutas caben en el enlace. Podés elegir la carpeta del proyecto. |
| Claude Code y ChatGPT | Reciben el prompt con las rutas a las capturas. Podés elegir la carpeta del proyecto. |
| Cursor | Recibe el prompt con las rutas a las capturas y usa la ventana activa. Si elegís una carpeta, su ruta se incluye en el prompt. |

En **Importar proyectos**, copiá la ruta sugerida y elegí desde Chrome el archivo de ChatGPT o Claude Code, o la carpeta `workspaceStorage` de Cursor. Cowork usa la misma fuente que Claude Code. Feedback visual recuerda la fuente y vuelve a leerla al abrir la exportación. Si Chrome necesita permiso de nuevo, usá **Actualizar proyectos**. **Quitar importación** limpia el selector y vuelve a mostrar las instrucciones. En **Proyecto en el agente**, elegí una carpeta por su nombre o abrí el chat **Sin proyecto asignado**. Para enviar a Figma, elegí su página y conectá el MCP de Figma en el agente.

La exportación funciona desde Chrome sin instalar un proceso local. Cuando Chrome oculta la ruta de la carpeta seleccionada, la extensión pide permiso de descargas para preparar copias de los PNG en **Descargas/Feedback visual**. Si el prompt supera el límite del enlace, guarda la selección en Markdown y abre el chat con una referencia a ese archivo.

## Privacidad y metadatos

El PNG oculta valores detectados en controles de formulario del documento principal. Los metadatos registran la URL sin query ni fragmento, la selección y el entorno. **Área libre** guarda sus coordenadas en el área visible y una referencia al elemento bajo el centro de la marca. Los reportes nuevos de elemento y área incluyen una huella para comprobar esa referencia al volver a la pantalla. Las selecciones de elemento y texto operan en el documento principal, donde el marco de un iframe se puede marcar como elemento. Se registra el build cuando la página lo declara mediante una etiqueta identificable.

La máscara automática no cubre texto visible, rutas, iframes, Shadow DOM ni canvas. Revisá el PNG antes de compartir. Los borradores quedan en el almacenamiento del perfil hasta guardarlos o eliminarlos en Borradores. Eliminar un borrador no borra reportes publicados ni las copias de **Descargas/Feedback visual**; eliminá esas carpetas desde el sistema cuando corresponda.

Los destinos antiguos de Native Messaging siguen disponibles en macOS y Linux con Python 3. Si los usás, actualizá también los archivos de `native/` y repetí `python3 native/instalar.py ID_DE_LA_EXTENSION`; el instalador registra la ruta del host actualizado; conservá esa carpeta en disco. Las carpetas nuevas se eligen con Chrome y no requieren host. Podés migrar el destino eligiendo la carpeta desde Configuración. Chrome 122 es el mínimo declarado; esta entrega está comprobada en Chrome 158 sobre macOS, sin validar versiones anteriores, Linux ni Windows.

Consultá [PRUEBAS.md](./PRUEBAS.md) para ver los resultados y repetir las pruebas.

## Estilos de la interfaz

El panel y Configuración renderizan componentes de React instalados desde el registro oficial de shadcn/ui con el estilo New York y la paleta Neutral. Los índices usan HTML de los mismos componentes generado al compilar y lo incluyen junto con su CSS. La extensión empaqueta Geist y Geist Mono. Los índices incluyen Geist para poder abrirlos sin conexión.

Para editar la interfaz, ejecutá `npm ci` y `npm run build:ui` desde la raíz. La skill oficial de shadcn está instalada en `.agents/skills/shadcn`. [Componentes de shadcn/ui](https://ui.shadcn.com/docs/components) · [Licencia de shadcn/ui](./extension/SHADCN-LICENSE) · [Licencia de Geist](./extension/assets/GEIST-LICENSE)

El símbolo de ChatGPT pertenece a OpenAI. [Guía de marca de OpenAI](https://openai.com/brand/)

## Desarrollo y entrega

Requisitos comprobados: Node 24.19.0, npm con el lockfile del proyecto y Python 3.14. `ui/` contiene fuentes React y estilos. `extension/` contiene el runtime y nueve artefactos generados por `npm run build:ui` (seis JS/CSS y tres recursos de Geist). `extension/report.js` conserva el formato JSON v1/v2: v2 agrega sesión y geometría del comentario; la clasificación es opcional. El registro `pendiente.json` no cambia esa versión. JSON y Markdown tienen un presupuesto de lectura de 256 KiB por archivo en ambos destinos; el registro auxiliar admite 640 KiB. Un Markdown mayor puede conservarse y leerse fuera de la extensión, pero su reclasificación se rechaza sin truncar notas.

```sh
npm ci
npm run build:ui
npm test
npm run test:chrome
npm run test:way        # requiere Way en localhost:3000
npm run verify:build   # copia limpia, npm ci --offline, compara 9 generados y ZIP
npm run package
```

`verify:build` incluye los archivos locales nuevos de ui, extension, native, tests y scripts; no depende de que estén en Git. La caché de npm debe tener las dependencias del lockfile para la instalación offline. El ZIP determinista se crea en `dist/feedback-visual-0.9.6.zip` e incluye extension, native y las guías de uso y pruebas. Antes de entregar: regenerá la UI, ejecutá las pruebas, comprobá la copia limpia y revisá `git status` para incluir los archivos nuevos al versionar. Las suites de Chrome requieren un navegador que exponga las operaciones de extensiones de CDP; no equivalen a soporte verificado en Chrome 122.
