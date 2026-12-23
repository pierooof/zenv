# Zenv: dirección visual

## Concepto

- **Idea:** toda variable es `NOMBRE = valor`. La interfaz se construye con el signo igual, y la Z de Zenv son sus dos barras unidas por una diagonal.
- **Ancla:** el `=` es el objeto central del producto. Con una diagonal es una Z; con una barra que lo cruza, un `≠`.
- **Momento distintivo:** un secreto cerrado es un `=` alargado que ocupa el sitio del valor. Al mostrarlo, las barras se recogen y aparece sobre amarillo, con una línea que se consume durante los 30 segundos que estará a la vista.
- **Verbo de movimiento:** las barras se cierran y se abren.
- **Descartadas:** el papel tramado de los sobres de seguridad (encajaba con el cifrado, pero ensuciaba la tabla) y un panel de vías de tren para los entornos (serviría para cualquier herramienta de despliegue).

## Reglas

| Tema | Regla |
|---|---|
| Amarillo | Significa «a la vista» o «esto está activo»: valores mostrados, fila abierta, relleno al señalar un botón principal. La entrada lo usa como campo completo. Nunca decora |
| Tinta | Significa «cerrado»: barras de los secretos, etiqueta de protegido, botón principal en reposo |
| Rojo y ámbar | Solo errores, acciones destructivas y avisos, siempre con texto |
| Títulos | Archivo ancha, 800, con interletrado negativo |
| Interfaz | Archivo normal, 15 px. Mínimo 13 px |
| Nombres y valores | Martian Mono estrecha |
| Superficies | Sin tarjetas ni sombras: una regla de tinta de 2 px arriba y filas separadas por una línea suave. Los diálogos y el detalle quedan entre dos barras gruesas |
| Radio | 2 px en controles, 0 en el resto |
| Botones | Al señalar, dos bandas se cierran desde arriba y abajo hasta llenar el botón |
| Desplegables | Selector nativo con lista propia entre dos barras; la opción actual lleva un `=` y la señalada, amarillo. Los navegadores que aún no lo admiten usan su lista con nuestros colores |
| Tema | Sigue al sistema hasta que se elige con el sol o la luna. El tema nuevo se abre en círculo desde el botón, en 550 ms; con movimiento reducido, cambia al instante |
| Navegación | Al señalar se dibuja un `=` bajo el texto; la página actual lo conserva |
| Tiempos | 160 a 260 ms, `cubic-bezier(.2, .8, .2, 1)`. Con movimiento reducido, los cambios son inmediatos |

## Decisiones

- **Quieta en reposo.** Es una herramienta de uso diario. Solo se mueve sola la línea que indica cuánto queda a la vista un secreto, porque informa.
- **Sin pantalla de carga, WebGL, scroll suavizado ni bibliotecas de animación.** Todo es CSS.
- **Fuentes propias.** La CSP solo admite recursos de la aplicación. Licencias en `apps/web/src/fonts/`.
- **Las barras son decorativas para un lector de pantalla:** cada estado lleva también texto.
