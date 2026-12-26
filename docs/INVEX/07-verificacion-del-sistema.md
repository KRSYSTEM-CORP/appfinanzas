# Verificación del sistema

## Alcance de la revisión del 25 de diciembre de 2026

La revisión de producción fue de solo lectura. No se crearon empresas, compras, entradas, salidas ni archivos de prueba en el servicio real. Las pruebas que modifican información se ejecutan en un entorno aislado con datos sintéticos.

## Producción

| Área | Comprobación | Resultado |
| --- | --- | --- |
| Disponibilidad | Página de inicio y `/api/health` | Respuesta correcta |
| Acceso público | Inicio de sesión, registro y pantalla de solicitud pendiente | Pantallas disponibles |
| Acceso privado | Rutas de empresa y administración sin sesión | Redirección al acceso |
| Navegador | Cabeceras de seguridad y manifiesto de instalación | Presentes |
| Datos | Privilegios de los cuatro roles de ejecución y políticas por fila | Roles sin superusuario ni omisión de RLS |
| Contenedor | Usuario, privilegios y límites | Usuario no privilegiado, capacidades retiradas, sin privilegios adicionales y con límites de memoria y procesos |
| Archivos | Configuración de ciclo de vida de R2 | No verificable con las credenciales limitadas de la aplicación |

La revisión de datos consultó únicamente metadatos de permisos. De las 27 tablas públicas observadas, 25 tienen RLS forzada. Las otras dos son tablas de control de migraciones y los cuatro roles de ejecución carecen de permisos de lectura y escritura sobre ellas.

## Entorno aislado

Las pruebas de escritura se realizaron con PostgreSQL 17 y empresas sintéticas. Se utilizaron sesiones independientes de empresa y plataforma.

| Módulo | Comprobación |
| --- | --- |
| Registro y acceso | Registro, confirmación, rechazo de un desafío reemplazado desde otro navegador e inicio de sesión |
| Administración | Aprobación de empresa y acceso con el perfil de plataforma |
| Inicio e inventario | Apertura de pantallas, búsqueda por código y navegación entre páginas |
| Compras y recepciones | Creación de orden, preparación, escaneo simulado y confirmación de recepción |
| Entradas sin orden | Registro y confirmación con datos sintéticos |
| Salidas | Creación, escaneo simulado, firma en pantalla y confirmación |
| Códigos y productos | Consulta del catálogo y búsqueda de productos fuera del primer grupo |
| Equipo y reportes | Apertura de pantallas y comprobación de permisos del perfil de almacén |
| Aislamiento | Dos empresas sintéticas consultadas con el rol de ejecución, sin acceso a las filas de la otra |

La cámara física, la pistola de códigos, la impresora, los correos reales y la carga real en R2 requieren comprobaciones con los dispositivos y servicios correspondientes.

Consulta el [detalle de las pruebas funcionales](QA-FUNCIONAL.md).

La versión integrada superó 36 pruebas unitarias, las cinco suites de integración, TypeScript, ESLint y la compilación de Invex. La auditoría de dependencias de npm no informó vulnerabilidades en la revisión.

## Límites de la verificación

- La validación del icono incluye los archivos publicados y sus tamaños. La apariencia final depende del sistema operativo y su caché. No se ha comprobado físicamente un teléfono.
- Los servicios externos de correo, Turnstile y R2 requieren comprobaciones específicas con sus entornos y credenciales autorizados.
- La política de caducidad de `incoming/` debe comprobarla un administrador del bucket. La credencial de Invex recibió una respuesta de acceso denegado al consultar esa configuración.
- Una revisión técnica no garantiza ausencia total de vulnerabilidades. Mantén actualizadas las dependencias, los respaldos y la supervisión.

## Registro independiente y catálogo · 26 de diciembre de 2026

- Pasaron 51 pruebas unitarias, TypeScript, ESLint y la compilación de Invex.
- En PostgreSQL local se verificaron el registro con un correo presente en una fila histórica sin contraseña, la creación de una empresa nueva y el rechazo de intentos concurrentes duplicados.
- Se probaron la edición de nombres, la búsqueda y los estados del catálogo, el aislamiento entre empresas y la conservación de registros históricos.
- Las reglas de acceso a PostgreSQL se probaron primero en una instancia local. Con autorización del propietario se respaldó la base de Invex, se aplicó la migración de registro y se habilitaron las restricciones de los cuatro usuarios de ejecución. Se comprobó en producción que cada usuario accede a su base y recibe un rechazo al intentar otra.
- Se publicó únicamente Invex con la imagen `kr-invex:9b621d25bfbf`. El acceso público, el registro, el manifiesto y la consulta de salud respondieron correctamente. La consulta del catálogo sin sesión redirige al inicio de sesión. No se crearon datos de prueba en producción.
- El servidor de PostgreSQL sigue siendo infraestructura compartida y tiene TLS desactivado en su red privada. Las tablas de KR POS no se modificaron.

Las filas históricas no se borraron ni se reasignaron. No existe una marca individual fiable que permita determinar automáticamente cuáles se importaron. Las cuentas antiguas que ya tienen contraseña requieren revisión individual si se desea sustituir su empresa por una nueva.

## Apelaciones de acceso

La migración y el flujo se probaron en PostgreSQL local con roles restringidos. Se verificaron la baja y restauración de una empresa, el rechazo de duplicados, la separación entre usuarios, la decisión de rechazo y la reactivación individual. Las pruebas de escritura se realizaron únicamente en una base local desechable.

## Segmentación del panel administrador

La revisión de producción fue de solo lectura. Se encontraron 16 empresas históricas con estado pendiente, sin registro verificado ni usuario con contraseña. Se separaron en la vista **Sin registro verificado**, sin borrar ni modificar filas.

Las pruebas locales comprobaron los cinco estados de empresas registradas, la separación de bajas y suspensiones, búsqueda, recuentos y paginación. También se revisaron las vistas de apelaciones, el historial de aprobaciones y las etiquetas de documentos cancelados.
