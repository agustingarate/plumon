# Plumon
**V0.9.6**

<img src="extension/assets/icons/plumon.svg" alt="Logo de Plumon" width="80" height="80">

**Marcá lo que querés cambiar en una web y guardá el contexto en un reporte.**

Plumon es una extensión para Google Chrome que te permite realizar QA visual y compartir tus observaciones y/o correcciones con tu equipo o con agentes de IA de forma mas sencilla. Mientras revisás una web, podés señalar aquello que necesita cambios o mejoras, desde un botón difícil de encontrar o un texto que necesita reformulación hasta un flujo completo que simplemente no funciona como se esperaba.

Si diseñás, desarrollás o probás sitios web, podés marcar un elemento, un texto o un área libre y explicar qué cambiarías. Plumon guarda la captura con la marca y el comentario, junto con otros metadatos importantes como la url de la página.

Los reportes se organizan por proyecto y sesión. Una sesión agrupa los reportes de una misma ronda de revisión. Por ejemplo, podés abrir una al revisar una nueva versión de un proyecto y luego cerrarla cuando finalices.

## Instalá Plumon

Necesitás **Google Chrome 122 o posterior** en una computadora. Plumon funciona en páginas web HTTP y HTTPS, incluidos sitios que corren en tu equipo. Para instalarlo alcanza con Chrome y los archivos de la extensión.

1. En GitHub, elegí **Code → Download ZIP** y descomprimí el archivo en una ubicación que vayas a conservar.
2. Abrí `chrome://extensions` y activá **Modo desarrollador**.
3. Hacé clic en **Cargar descomprimida** y elegí la carpeta `extension` dentro de lo que descargaste.
4. Abrí una página web y elegí **Plumon** en el menú de extensiones de Chrome. Si lo usás seguido, podés fijarlo a la barra.

También podés abrirlo con **Opción + Mayús + V** en Mac o **Alt + Mayús + V** en los demás sistemas. [Guía de Chrome para cargar una extensión](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)

### Actualizá la extensión

Descargá el ZIP más reciente del repositorio y reemplazá el contenido de la carpeta `extension` que ya cargaste, en la misma ubicación. Después, en `chrome://extensions`, hacé clic en **Recargar** en la tarjeta de Plumon y actualizá la página que estabas revisando. Podés consultar la versión cargada en **Configuración**.

## Creá tu primer reporte

### Iniciá una sesión y elegí una carpeta

1. Abrí la web que querés revisar y seleccioná **Plumon** en el menú de extensiones de Chrome. Se abre el panel **Marcar página** sobre la web.
2. Hacé clic en **Activar sesión**. Si es la primera revisión de ese sitio, Plumon crea un proyecto por defecto con el nombre del dominio de la web que estas revisando.
3. Hacé clic en el engranaje del panel para abrir **Configuración**. En **Carpeta de destino**, hacé clic en **Elegir carpeta** y seleccioná una carpeta para ese proyecto. Si Chrome te pide permiso de escritura, concedelo. Esta carpeta almacenara todos los reportes que realizaras para ese proyecto.

![Configuración de Plumon con el proyecto de Apple y el botón Elegir carpeta en la sección Carpeta de destino](docs/imagenes/apple-configuracion.png)

### Marcá, comentá y guardá

1. Volvé a la pestaña del proyecto que estás revisando. Con **Modo reporte** activado, elegí una herramienta según lo que querés señalar.
   - **Elemento.** Hacé clic en un botón, una imagen u otro elemento de la página.
   - **Texto.** Arrastrá desde el inicio hasta el final de la frase que querés citar.
   - **Área libre.** Arrastrá de una esquina a la otra para marcar una zona libre.
2. Cuando se abra **Nuevo reporte**, escribí tu reporte: qué viste y qué cambiarías. Hacé clic en la miniatura para ampliar la captura. Si querés, asignale una prioridad y un area de resolucion (Desarrolladores, equipos de diseño, etc). Todos los valores de estados asociados a àrea de resolucion, prioridad y tipo de issue pueden cambiarse en configuración.
3. Hacé clic en **Guardar reporte**. Plumon confirma el guardado en el panel y muestra una marca numerada sobre la página. Al hacer click sobre una marca aparece el detalle del reporte asociado.

![Editor de Plumon con el botón Learn more marcado, el comentario escrito y la opción Guardar reporte](docs/imagenes/apple-marcar.png)

*En este ejemplo marcamos el botón «Learn more» para proponer un texto más claro. [Portada de Apple](https://www.apple.com/)*

Para seguir navegando de forma tradicional en la web, desactivá **Modo reporte** y volvé a activarlo cuando quieras marcar algo más. Al terminar la ronda, elegí **Finalizar sesión**.

Si el guardado falla, abrí **Borradores** desde el menú lateral para recuperar el comentario y la captura o volver a intentar.

## Revisá y compartí tus reportes

### Encontrá un reporte

1. Para releer un comentario en contexto, abrí Plumon en la página donde dejaste la marca y hacé clic en su círculo numerado.
2. Para ver todos los reportes del proyecto, hacé clic en el engranaje del panel y elegí **Reportes** en el menú lateral. Si tenés varios proyectos, utiliza el selector de arriba a la derecha para filtrar.
3. Escribí una palabra en **Buscar reportes** o usá los filtros **Área de resolución**, **Prioridad** y **Tipo de issue**. Hacé clic en la miniatura o en el ícono del ojo para abrir la captura en otra pestaña.

![Vista Reportes de Plumon con el proyecto seleccionado, la búsqueda, los filtros y el reporte guardado](docs/imagenes/apple-lista.png)

### Compartí los archivos con tu equipo

1. Abrí la carpeta de destino que elegiste al configurar el proyecto y hacé doble clic en `index.html`. El índice se puede consultar sin conexión.
2. Para compartir una observación puntual, buscá el reporte, abrí la captura y guardá el PNG desde el navegador. Para compartir una revisión completa, comprimí la carpeta del proyecto. Así el índice mantiene sus enlaces a las capturas.

![Índice local de Plumon con el reporte de ejemplo, su miniatura y los filtros](docs/imagenes/apple-reportes.png)

### Exportá reportes a un agente de IA o Figma

1. Usá **Guardar y compartir** al crear un reporte o el botón **Compartir reporte** desde su detalle. El modal se abre en la web que estás revisando. En **Reportes**, podés compartir uno o usar **Exportar todos** o **Exportar resultados** para incluir varios.
2. En la ventana de exportación, revisá qué reportes quedaron seleccionados y elegí el **Agente**. Podés usar ChatGPT, Claude Code, Claude Cowork o Cursor. Podes seleccionar todos los reportes de un proyecto, todos los reportes de una sesión en particular, o un reporte especifico.
3. Usá **Abrir chat en…** para llevar la selección a la aplicación, o **Copiar** para pegar el prompt en un chat. La exportación referencia las capturas originales de la carpeta del proyecto. Si Chrome solo comparte el nombre de la carpeta, el prompt incluye ese nombre y la ubicación de cada archivo dentro de ella para que el agente pueda encontrarlo entre los archivos a los que tiene acceso.

![Ventana de exportación con un reporte seleccionado, ChatGPT como agente y los botones Copiar y Abrir chat en ChatGPT](docs/imagenes/apple-exportar.png)

## Privacidad y datos

Plumon guarda las capturas y los reportes en la carpeta que elegís, y los borradores en tu perfil de Chrome. La exportación a un agente se inicia cuando la solicitás.

Plumon oculta en la captura los valores que detecta en los formularios de la página principal. Antes de compartir una captura o un reporte, revisá si contiene información sensible.

[Licencia de shadcn/ui](extension/SHADCN-LICENSE) · [Licencia de Geist](extension/assets/GEIST-LICENSE)
