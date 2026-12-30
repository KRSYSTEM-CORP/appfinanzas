# Arquitectura y datos

## Separación

Invex es una aplicación Next.js independiente, ubicada en `apps/invex`. Comparte el servidor de KR System, pero utiliza su propio contenedor, sesiones, cuentas, catálogo y base PostgreSQL. No comparte cuentas, empresas, sucursales, productos ni existencias con otras aplicaciones. No dispone de inicio de sesión compartido ni sincronización de datos.

| Componente | Responsabilidad |
| --- | --- |
| Aplicación web | Interfaz adaptable, acceso, almacén y administración. |
| PostgreSQL de Invex | Empresas, usuarios, roles, solicitudes, productos, documentos, existencias y auditoría. |
| Cloudflare R2 | Archivos privados de facturas. PostgreSQL conserva los metadatos y la referencia al objeto. |
| Cloudflare Turnstile | Verificación del formulario de registro. |
| Servicio de correo | Envío de códigos y avisos de decisiones. |

## Flujo de datos

1. El registro valida el formulario y envía un código al correo.
2. Al confirmar el código se crea una empresa propia de Invex y su responsable en estado pendiente. Un correo usado en otra aplicación puede registrarse aquí con una contraseña independiente.
3. El administrador de plataforma revisa la solicitud. La decisión y el registro de auditoría se guardan en una transacción.
4. Los usuarios aprobados trabajan en su empresa y sucursal. Las órdenes forman el historial de compras. Las entradas y salidas confirmadas modifican las existencias.
5. Los adjuntos se transfieren a R2 mediante enlaces de duración limitada y verificaciones de permisos.
6. Cada salida recibe un número consecutivo por empresa al crear el borrador. La confirmación guarda el nombre de quien retira, su firma, el operador, la fecha y las líneas del producto. Los movimientos de existencias se guardan en la misma transacción.
7. La administración de plataforma puede suspender o dar de baja una empresa. La baja bloquea el acceso y conserva sus documentos y auditorías.

## Aislamiento y seguridad

- Las operaciones de empresa establecen el contexto de empresa y PostgreSQL aplica políticas de aislamiento por fila.
- La autenticación, el registro, las operaciones y la aprobación usan roles de base de datos distintos.
- Las cuentas de plataforma y empresa se administran en Invex y tienen sesiones independientes de otras aplicaciones. El acceso a módulos se valida en el servidor.
- Las operaciones autenticadas y las decisiones de suspensión o baja se coordinan mediante bloqueos de empresa en PostgreSQL. La sesión se comprueba de nuevo dentro de la operación.
- Los registros de salidas confirmadas, sus líneas y sus movimientos quedan protegidos contra cambios y eliminaciones mediante controles de base de datos.
- Las contraseñas y los códigos de verificación no deben guardarse en texto plano. Las credenciales de servicios se mantienen fuera del código y del navegador.
- Las facturas permanecen en un espacio privado de R2. Las imágenes se comprimen antes de cargarse. Los PDF se conservan sin esa compresión.

## Referencias de implementación

- [Esquema de datos](../../apps/invex/prisma/schema.prisma)
- [Migraciones](../../apps/invex/prisma/migrations/)
- [Acciones de almacén](../../apps/invex/lib/warehouse-actions.ts)
- [Contexto por empresa](../../apps/invex/lib/tenant.ts)
- [Mapa de capacidades](../INVEX-SAAS-CAPABILITY-MAP.md)

## Datos anteriores

Los registros históricos importados antes de esta separación se conservan sin habilitar su reclamo para nuevos registros. Su procedencia y cualquier actividad asociada deben revisarse antes de decidir su archivo o eliminación. No se modifican bases de otras aplicaciones.

## Apelaciones

Las solicitudes de recuperación se guardan en `InvexAccessAppeal`. El inicio de sesión verifica la contraseña antes de ofrecer la opción. Una apelación de empresa requiere una cuenta gerente. Una apelación individual requiere una empresa activa y un usuario suspendido.

La revisión utiliza el rol de administración de plataforma y el mismo bloqueo de empresa que las operaciones de acceso. Las decisiones conservan la solicitud y el historial de auditoría. Al restaurar una empresa se invalidan las sesiones anteriores y se conservan los estados individuales.

## Lotes y reservas en salidas

El borrador guarda un plazo único en `InvexDispatch.reservedUntil` (UTC). `InvexDispatchLot` enlaza cada línea con uno o varios niveles y conserva lote, ubicación, fecha y cantidad. La consulta agrupa las reservas vigentes por nivel, empresa y sucursal. Un nivel vencido o inactivo se contabiliza como bloqueado una sola vez. El reloj de PostgreSQL determina la vigencia. La fecha de Caracas determina el último día de uso.

Las operaciones bloquean el documento y los productos antes de asignar existencias. Se ordena por fecha, creación e identificador, con los lotes sin fecha al final. Cada confirmación comprueba la versión de líneas y lotes, la disponibilidad tras descontar otras reservas y la coincidencia exacta del desglose. La deducción, los movimientos y la firma pertenecen a la misma transacción. Las restricciones de base de datos protegen el detalle firmado. Los documentos anteriores mantienen su historial sin reconstruir asignaciones.

## Perfiles y lectura de facturas

El acceso compartido se activa por empresa mediante `sharedLoginUserId`. Una sesión de selección firmada dura cinco minutos. Los PIN se verifican en el servidor con clave derivada y hash, y los intentos se limitan en la base. La sesión final identifica al usuario real y consulta sus permisos actuales. La activación invalida sesiones individuales anteriores.

La lectura procesa el documento en el servidor de INVEX con extracción de texto PDF y reconocimiento local en español para imágenes y páginas escaneadas. El operador revisa los datos antes de crear la orden. Se conservan fecha y número de control de factura y la descripción revisada por producto. La asociación al catálogo es manual.
