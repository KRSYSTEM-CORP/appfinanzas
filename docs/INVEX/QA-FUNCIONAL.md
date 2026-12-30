# Verificación funcional de Invex

Revisión del 25 de diciembre de 2026. Las operaciones con datos se realizaron
en PostgreSQL 17 local y desechable, con roles de aplicación separados. En
producción se consultaron rutas públicas y se comprobó la redirección de rutas
privadas sin sesión. No se introdujeron datos de prueba en producción.

| Módulo | Verificación |
| --- | --- |
| Inicio y acceso | Inicio de sesión de gerente, almacenista y administrador de plataforma en navegador local. |
| Inventario | Consulta por código, filtros, paginación y conservación de parámetros. |
| Compras | Búsqueda de un producto fuera del primer lote, creación de orden y preparación de recepción. |
| Recepción | Escaneo y confirmación de entrada de una orden en navegador local. |
| Entrada sin orden | Creación, escaneo y confirmación local. |
| Salidas | Creación, escaneo, firma y confirmación local. |
| Códigos | Consulta de catálogo e historial paginado en navegador. Edición y archivado cubiertos por integración. |
| Reportes | Apertura con rango de fechas y agrupación semanal. Pruebas unitarias de periodos. |
| Equipo | Acceso a la pantalla local y rechazo del módulo de compras para el almacenista. |
| Administración | Acceso a empresas e historial desde la cuenta de plataforma. Ciclo de empresas cubierto por integración. |

También pasaron las cinco suites de integración existentes sobre bases locales
separadas y las pruebas unitarias. Se probaron parámetros repetidos y enlaces
de paginación con filtros. Los listados de órdenes, entradas, salidas, inventario
y códigos ahora permiten consultar registros posteriores al primer lote.

La cámara física, la entrega real de correos, Turnstile y el almacenamiento
R2 requieren verificación adicional con dispositivos o servicios autorizados.
El recorrido de producción sin sesión no demuestra el funcionamiento de cada
operación autenticada en producción.

## Módulo 1 · Captura segura

En un entorno aislado, preparar dos productos con códigos distintos, una orden que incluya ambos y borradores para salida, recepción con orden y entrada manual. Probar con empresa y sucursal de prueba.

- PC de 1366 px. Leer dos códigos con sufijo Enter durante la consulta, abrir el teclado de cantidad y leer un tercero. Verificar el orden y la cantidad inicial de una presentación. Repetir con foco en lote y comprobar su conservación. Probar F2, descartes y la recuperación al recargar.
- Móvil con cámara virtual o dispositivo real. En cada borrador, pulsar Escanear, mantener un código fijo, mostrar otro y volver al primero. Comprobar dos lecturas y que **Otra unidad** añada exactamente una más. Verificar liberación de cámara, permiso denegado y captura manual.
- Agregar dos presentaciones, descartar la lectura central y agregar una de la última. Confirmar dos líneas con las cantidades correctas, bloqueo de cierre mientras haya pendientes y ningún movimiento de stock antes de confirmar.
- Interrumpir la respuesta local de una línea después del guardado. Verificar que el reintento de una cantidad decimal con lote conserva el identificador y produce una sola línea. Confirmar una salida con firma y verificar un solo movimiento.
- Verificar la cola con 100 lecturas consecutivas y comprobar permisos por perfil. Ejecutar desde apps/invex `node --experimental-strip-types --test tests/*.test.mjs`, tipos, ESLint y compilación.

## Módulo 2 · Lotes, preparación y firma

- En PC y móvil, preparar 12 unidades físicas con 2 vencidas, 2 del lote ALFA, 4 del BETA y 4 sin fecha. Comprobar 10 libres, actualizar el saldo y rechazar 11. Reservar 3 y comprobar 7 libres, 3 reservadas y 12 físicas.
- Liberar, volver a preparar, renovar y simular el final del plazo en la base de pruebas. Exigir una nueva preparación. Firmar 2 de ALFA y 1 de BETA. Verificar 9 físicas y las 2 vencidas intactas.
- Comprobar la fecha de hoy en Caracas, los decimales y las reservas de 60 minutos con el servidor de datos en UTC y en Caracas. Probar dos puestos simultáneos, un cambio de lote con los mismos identificadores, reintentos, aislamiento por empresa y protección del historial.
- Preparar 200 líneas repartidas en varios lotes. Rechazar la 201 y verificar la suma al firmar. Repetir escaneo en salidas, recepciones y entradas sin orden con teclado y cámara virtual. Usar solo datos ficticios fuera de producción.

## Perfiles y facturas

En PC y móvil emulado, inicia sesión con la cuenta compartida, selecciona un perfil y verifica PIN incorrecto, PIN correcto y permisos. Comprueba el cambio de perfil y la suspensión de cuentas.

Carga un PDF con texto, un PDF escaneado y una imagen. Revisa proveedor, fecha, factura, control y descripciones. Selecciona productos del catálogo, guarda y verifica los campos. Comprueba el aviso si el almacenamiento privado no está disponible.
