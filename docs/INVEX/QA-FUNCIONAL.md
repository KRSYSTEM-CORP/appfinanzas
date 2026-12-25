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
