# Seguridad y verificación

Invex protege cada empresa mediante sesiones propias, permisos comprobados en el servidor y políticas de acceso por empresa en PostgreSQL. Las funciones de administración de la plataforma usan una sesión y un acceso a datos separados de los de las empresas.

## Controles implementados

- Las contraseñas se verifican con scrypt y límites de trabajo. El inicio de sesión y la verificación de códigos tienen límites de intentos compartidos entre instancias.
- El código de registro queda vinculado al navegador que inició la solicitud mediante una cookie segura y un desafío firmado. Un código anterior o una solicitud reemplazada requieren reiniciar el registro.
- Las sesiones de empresa y plataforma usan cookies exclusivas del host en producción, con atributos Secure y HttpOnly. Al introducir este cambio, las sesiones anteriores deben iniciar sesión de nuevo.
- La verificación de Cloudflare comprueba el dominio y la acción esperados. El servidor valida el origen y limita el tamaño de las solicitudes de carga de facturas.
- Las facturas se cargan primero a una ubicación temporal de R2. Se comprueban tamaño, tipo y firma básica del archivo antes de copiarlo a una ubicación que el navegador no puede sobrescribir con la URL de carga.
- Las operaciones de almacén utilizan transacciones y controles de reintento para evitar duplicaciones. Las cantidades y los permisos se validan en el servidor.
- La aplicación envía cabeceras de seguridad, limita los orígenes permitidos y se ejecuta con restricciones de privilegios y recursos en la configuración de contenedor del repositorio.
- Los eventos de aprobación, suspensión, reactivación, baja y actualización de contacto quedan registrados. Las fichas de empresas están disponibles únicamente para administradores de plataforma.
- La baja de una empresa bloquea el acceso y conserva los movimientos y auditorías. Solo una apelación aprobada por la plataforma permite restaurarla. Las sesiones previas se invalidan. Los cambios de permisos y asignaciones también invalidan las sesiones afectadas. Las operaciones autenticadas se coordinan con las decisiones de acceso mediante bloqueos en la base.
- Las salidas confirmadas conservan sus líneas, el nombre de quien retiró, la firma y la fecha. PostgreSQL impide editar o borrar el registro confirmado y sus movimientos. Los registros anteriores sin firma mantienen ese dato vacío.

## Operación y límites

- Mantener privados el bucket y las credenciales de R2. Las direcciones firmadas son temporales y deben tratarse como información sensible.
- Configurar en R2 una regla de ciclo de vida para eliminar objetos del prefijo `incoming/` después de un día. La regla requiere permisos de configuración del bucket. Conservar el prefijo `companies/`, que contiene facturas vinculadas.
- Revisar periódicamente los intentos de acceso y los eventos de escaneo. Definir una política de retención con el responsable de la base de datos para evitar crecimiento indefinido.
- Verificar respaldos y restauraciones de PostgreSQL y revisar los objetos huérfanos de R2 antes de eliminarlos. Una copia en R2 puede quedar sin referencia si falla una transacción posterior.
- Las direcciones temporales de R2 ya emitidas pueden seguir funcionando hasta su vencimiento de 180 segundos después de suspender una empresa.
- La validación básica de formato no sustituye un análisis antivirus. Conviene incorporar análisis de archivos si se requiere esa protección adicional.
- Ningún control garantiza seguridad absoluta. Programar revisión independiente y pruebas de penetración autorizadas, además de actualizaciones y monitoreo.
- El cierre de sesión elimina la cookie del navegador. Un token firmado ya robado puede seguir siendo válido hasta su vencimiento si la cuenta y su versión de sesión continúan activas. La duración máxima es de 30 días para empresas y 12 horas para la plataforma. Evalúa revocación individual y autenticación multifactor para la administración de plataforma.
- La política de contenido permite estilos y scripts en línea por compatibilidad con la interfaz actual. Conviene evaluar una política basada en nonces en una revisión independiente.

Las pruebas locales se ejecutan con datos sintéticos. Las pruebas de R2 que no usan el servicio real no verifican la configuración efectiva del bucket de producción.

## Apelaciones

- La contraseña se verifica antes de mostrar o enviar una apelación. Se limitan los intentos por dirección y correo.
- Las solicitudes se aíslan por cuenta mediante políticas de base de datos. Solo la administración de plataforma puede resolverlas.
- Una solicitud pendiente no habilita funciones operativas. Las decisiones se serializan por empresa y las sesiones anteriores permanecen invalidadas.
- Restaurar una empresa no reactiva otras cuentas suspendidas individualmente.
