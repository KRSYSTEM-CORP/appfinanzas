# Base de datos independiente de Invex

## Configuración

Invex usa la base dedicada `kr_invex` con su propio esquema y migraciones. No debe consultar bases de otras aplicaciones ni importar sus empresas, usuarios o productos.

| Variable | Rol de grupo | Uso |
| --- | --- | --- |
| `DATABASE_URL` | `invex_runtime` | Operaciones por empresa |
| `AUTH_DATABASE_URL` | `invex_auth` | Acceso y límites de intentos |
| `SIGNUP_DATABASE_URL` | `invex_signup` | Registro y creación de empresa |
| `PLATFORM_ADMIN_DATABASE_URL` | `invex_platform_admin` | Aprobación y administración |
| `MIGRATION_DATABASE_URL` | `invex_owner` | Migraciones autorizadas, fuera del contenedor web |

Crea un usuario de conexión diferente para cada rol. Los roles se definen en [roles.sql](../apps/invex/prisma/bootstrap/roles.sql). Ningún usuario de ejecución debe ser propietario, superusuario ni tener `BYPASSRLS`. Las variables de migración e importación no se incluyen en el servicio web.

El servidor actual usa una red privada de Docker y PostgreSQL tiene TLS desactivado. La conexión configurada como `postgres:5432` con `sslmode=disable` solo se admite para ese entorno. Para otros servidores se exige una configuración SSL explícita. El cifrado efectivo requiere configurar TLS en PostgreSQL y verificarlo desde la conexión.

## Restricción de acceso a otras bases

PostgreSQL puede conceder conexión a otras bases mediante permisos generales. El archivo [pg-hba-invex.conf](../infra/contabo/invex/pg-hba-invex.conf) contiene reglas limitadas a los cuatro usuarios de ejecución de Invex. Las reglas permiten `kr_invex` desde la red privada indicada y rechazan las demás conexiones de esos usuarios.

Las reglas se aplicaron en producción el 26 de diciembre de 2026. El archivo es una referencia operativa y no se aplica automáticamente. Antes de incorporarlo, verifica la subred actual, el orden de las reglas y los nombres de los usuarios. Un administrador debe respaldar la configuración del servidor, validar `pg_hba_file_rules`, recargarla con autorización y comprobar conexiones nuevas. Las reglas deben quedar antes de las generales. Mantén el acceso administrativo de recuperación y no modifiques permisos ni tablas de otras aplicaciones.

## Actualización del registro

La migración `20261225170000_invex_independent_registration` sustituye índices únicos por índices parciales y retira el permiso antiguo de reclamo. Conserva todas las filas. Las cuentas históricas sin contraseña no reservan el correo para una nueva cuenta Invex. Los registros históricos con credenciales propias mantienen su acceso hasta una revisión autorizada.

Antes de aplicar la migración en producción se necesita autorización expresa. Respalda únicamente `kr_invex`, verifica el respaldo, prepara la imagen nueva y detén las escrituras de Invex. Aplica la migración con el rol de migración y publica la imagen compatible antes de reabrir el servicio. Comprueba la salud, el acceso y las solicitudes nuevas. Si hay altas después del cambio, detén las escrituras y reconcilia los datos antes de cualquier reversión. Los índices antiguos no se pueden restaurar directamente si ya existen correos duplicados sin credenciales.

Los registros históricos de procedencia incierta se conservan para su revisión. No se importan ni eliminan datos de otras aplicaciones.

## Administrador inicial

El script `prisma/bootstrap/create-platform-admin.mjs` crea una cuenta administradora propia. Configura temporalmente `MIGRATION_DATABASE_URL`, `INVEX_BOOTSTRAP_ADMIN_EMAIL` y una contraseña nueva de al menos 16 caracteres en `INVEX_BOOTSTRAP_ADMIN_PASSWORD`. No reutilices contraseñas ni sesiones. El script no sobrescribe cuentas existentes ni imprime credenciales. Retira las variables temporales después de usarlo.
