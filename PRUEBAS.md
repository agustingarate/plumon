# Verificación del MVP

Pruebas realizadas el 24 de noviembre de 2026 con Google Chrome 158.0.8127.37 en macOS 27.0.1. La instancia local de Way respondió en `http://localhost:3000/` y redirigió el perfil de prueba sin sesión a `/login`. Se usó esa pantalla para las pruebas web.

## Marcas de reportes en la versión 0.5.0

La prueba abre una pantalla local en un perfil temporal de Chrome. Guarda reportes de elemento, texto y área en dos sesiones, comprueba el detalle al pasar el cursor y al hacer clic, agrupa dos comentarios en un círculo y verifica el aviso con las marcas ocultas. También recarga la pantalla, cambia de ruta y elimina un elemento para verificar que su captura siga disponible en el panel.

Ambas ejecuciones pasaron. La primera usa una carpeta privada del perfil mediante File System Access. La segunda usa el proceso nativo y una carpeta temporal en disco.

```sh
node tests/chrome-history.mjs
node tests/chrome-history.mjs --native
```

## Actualización 0.4.1

- En Chrome se reprodujo `Extension context invalidated` al escribir en el editor anterior después de recargar la extensión. Con la corrección, el panel se retiró sin excepciones tanto al interactuar como al dejarlo abierto.
- Configuración recuperó el borrador y el selector volvió a abrirse en la misma pestaña de Way.

## Actualización 0.4.0

- Chrome cargó Geist y Geist Mono desde recursos locales en Configuración y Geist en el panel y en el proceso que genera el PNG.
- Se revisó la interfaz de Configuración a 1250 y 390 píxeles de ancho y se comprobó en Way el selector oficial `ToggleGroup`, su selección de modo y el regreso al selector después de descartar.
- Los índices general y por sesión cargaron por `file://` con Geist incrustada y controles del registro oficial. El guardado con Native Messaging y la detección de una versión anterior siguieron funcionando.

## Actualización 0.3.0

- En un perfil temporal de Chrome, se verificaron **Activar sesión** y **Finalizar sesión**, junto con el verde del indicador activo y el rojo del finalizado.
- Se revisó Configuración a 1250 px y 390 px. Los componentes de shadcn/ui cargaron desde el CSS empaquetado.
- La prueba nativa borró y reconstruyó ambos índices, verificó los enlaces relativos entre ellos y abrió los dos vía `file://`. El índice individual mostró solo los reportes de su sesión, y el general agrupó dos sesiones.
- La reconstrucción también conservó el índice de los reportes anteriores almacenados directamente en la raíz del destino.

## Actualización 0.2.1

- En el Chrome de uso, la página de extensiones mostró la versión 0.1.0 cargada mientras Configuración ya servía archivos nuevos del mismo directorio. Se recargó la extensión a 0.2.1, se actualizó la pestaña autenticada de Way y el panel mostró **Iniciar sesión**.
- Un perfil de prueba con un worker antiguo y los archivos actuales mostró el aviso de actualización tanto en el panel como en Configuración. Los controles de captura y guardado quedaron bloqueados.
- En los perfiles temporales de Chrome se verificó el inicio desde Configuración y el cierre e inicio desde el panel. El guardado informó la ruta `carpeta/sesion-…/comentario--id` y el PNG exportado incluyó el comentario.

## Actualización 0.2.0

| Caso | Resultado observado |
| --- | --- |
| Arrastre y configuración | El panel se movió en ambos ejes al arrastrar el encabezado. El engranaje abrió Configuración con `http://localhost:3000` seleccionado, incluso con una query y un fragmento en Way. |
| Área libre en Way | Se arrastró en sentido inverso a zoom del 125 %. El JSON guardó un rectángulo de 165 × 105 píxeles CSS. Se midió el contorno en el PNG y se comprobó la actualización de la miniatura al escribir el comentario. |
| Comentario en el PNG | La captura final pasó de 1250 × 813 a 1250 × 937. La comparación del área original devolvió cero píxeles modificados y el texto del comentario quedó visible en el pie. |
| Destinos | Dos orígenes configurados en el mismo proyecto resolvieron al mismo destino y otro proyecto resolvió a una carpeta diferente. Al guardar desde Configuración con otro proyecto seleccionado, el borrador de Way se escribió en su propio destino. Way fue la única web abierta durante las pruebas. |
| Migración | En Chrome se guardó una referencia a una carpeta privada del perfil mediante IndexedDB. Se asignó con **Asignar carpeta anterior** y su índice reconstruido incluyó un reporte anterior en la raíz y uno nuevo en una sesión. Esta verificación no usó el selector nativo. |
| Reintento | Se bloqueó `reporte.md`, se cambió de destino y se corrigió el comentario. El reintento completó el mismo nombre, ID, sesión y carpeta del primer intento. |
| Ciclo de sesión | Después de reiniciar Chrome, Native Messaging guardó otro reporte en la misma sesión sin pedir permiso adicional. Cerrar la sesión desde el panel hizo que el siguiente guardado creara otra carpeta. |
| Índice local | Se reconstruyó a partir de las carpetas de sesión. Chrome cargó las miniaturas por `file://` y filtró por comentario e ID. |

Pasaron cuatro pruebas unitarias y las dos ejecuciones de Chrome. La prueba nativa concede previamente el permiso opcional en un perfil temporal. La configuración inicial en un perfil de uso requiere la aceptación de Chrome.

## Verificación del MVP 0.1.0

### Capturas en Way

| Caso | Resultado observado |
| --- | --- |
| Resaltado y clic | Se vio el contorno al mover el cursor. Al marcar el enlace de registro, Way siguió en `/login`. |
| Cita multilínea | El borrador guardó una cita de dos líneas y el PNG mostró un contorno en cada una. Se conservó el punto final como contexto posterior. |
| PNG sin editor | El PNG midió 1250 × 813. Los 31.000 píxeles comparados en la zona del panel coincidieron con la página de referencia sin editor. |
| Zoom y desplazamiento | A 125 %, con 60,8 píxeles CSS de desplazamiento vertical, se midió el color de la marca en las coordenadas de la selección. El PNG mantuvo sus 1250 × 813 píxeles. |
| Cambio de pestaña | Con la solicitud de captura pausada justo antes de llamar a Chrome, se activó otra pestaña. Al reanudar, la extensión pidió volver a marcar y mantuvo el mismo número de borradores. |
| Valores de formularios | Se comprobó la máscara opaca en el PNG sobre un correo ficticio ingresado en Way. El formulario quedó sin enviar. |

### File System Access e IndexedDB

- Con interacción en el selector nativo del Chrome temporal, se eligió una carpeta de prueba. La referencia persistió en IndexedDB y un service worker escribió un archivo físico en la carpeta.
- Tras un cierre completo y el reinicio del mismo perfil, Chrome recuperó la referencia con permiso `prompt`. La segunda intervención fue aceptar el permiso permanente. La escritura funcionó durante esa sesión y, tras otro reinicio, Chrome volvió a devolver `prompt`.
- La prueba de permisos usó una extensión mínima y el cargador de DevTools, que obligó a cargarla nuevamente tras cada reinicio. El perfil y el ID se mantuvieron. Este resultado motivó la alternativa con Native Messaging.

### Guardado, recuperación e índice

- En la extensión, **Guardar reporte** conservó el comentario y el PNG en IndexedDB cuando el destino todavía no estaba configurado.
- Chrome se comunicó con el proceso nativo registrado en un perfil temporal. Un bloqueo de `reporte.md` dejó el borrador disponible y el reporte incompleto fuera del índice. Después de cambiar el destino activo, el reintento completó el mismo identificador en la carpeta original. Un reporte nuevo se publicó en la segunda carpeta con su propio índice.
- Se borró el índice de prueba y **Reconstruir índice** lo regeneró. Chrome abrió el archivo por `file://`, cargó su miniatura por enlace relativo y filtró por comentario sin distinguir acentos.
- Después de cerrar completamente Chrome y reiniciar el mismo perfil, se guardó desde el editor de Way con un clic. El proceso nativo escribió el reporte en el destino ya configurado y se actualizó su índice.
- Tres pruebas unitarias pasaron. Cubren saneamiento de URL y zona horaria, fallo del índice posterior a la escritura del JSON con reintento sin duplicados, y preservación de un índice ajeno.

## Repetición

```sh
node --test tests/report.test.mjs
node tests/chrome-way.mjs
node tests/chrome-way.mjs --native
node tests/chrome-way.mjs --stale
node tests/chrome-way.mjs --reload
```

La suite de Chrome usa un perfil temporal, Way en el puerto 3000 y una versión de Chrome que exponga `Extensions.triggerAction` en DevTools. El perfil de prueba debe poder abrir el inicio de sesión de Way. El modo `--native` usa Python 3, registra el proceso solo en ese perfil y concede previamente el permiso opcional en una copia temporal del manifiesto. La suite imprime la carpeta temporal con los PNG y los reportes de prueba.

En una instalación propia, cargar la extensión, elegir el destino y aceptar el permiso de Chrome son acciones iniciales en el navegador. El permiso de Native Messaging se acepta al configurar esa modalidad.
