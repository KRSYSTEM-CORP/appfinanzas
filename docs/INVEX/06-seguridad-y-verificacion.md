# Seguridad y verificación

Invex protege cada empresa mediante sesiones propias, permisos comprobados en el servidor y políticas de acceso por empresa en PostgreSQL. Las funciones de administración de la plataforma usan una sesión y un acceso a datos separados de los de las empresas.

## Controles implementados

- Las contraseñas se verifican con scrypt y límites de trabajo. El inicio de sesión y la verificación de códigos tienen límites de intentos compartidos entre instancias.
- La verificación de Cloudflare comprueba el dominio y la acción esperados. El servidor valida el origen y limita el tamaño de las solicitudes de carga de facturas.
- Las facturas se cargan primero a una ubicación temporal de R2. Se comprueban tamaño, tipo y firma básica del archivo antes de copiarlo a una ubicación que el navegador no puede sobrescribir con la URL de carga.
- Las operaciones de almacén utilizan transacciones y controles de reintento para evitar duplicaciones. Las cantidades y los permisos se validan en el servidor.
- La aplicación envía cabeceras de seguridad, limita los orígenes permitidos y se ejecuta con restricciones de privilegios y recursos en la configuración de contenedor del repositorio.
- Los eventos de aprobación quedan registrados y el historial de empresas está disponible únicamente para administradores de la plataforma.

## Operación y límites

- Mantener privados el bucket y las credenciales de R2. Las direcciones firmadas son temporales y deben tratarse como información sensible.
- Configurar en R2 una regla de ciclo de vida para eliminar objetos del prefijo `incoming/` después de un día. La regla requiere permisos de configuración del bucket. Conservar el prefijo `companies/`, que contiene facturas vinculadas.
- Revisar periódicamente los intentos de acceso y los eventos de escaneo. Definir una política de retención con el responsable de la base de datos para evitar crecimiento indefinido.
- Verificar respaldos y restauraciones de PostgreSQL y revisar los objetos huérfanos de R2 antes de eliminarlos. Una copia en R2 puede quedar sin referencia si falla una transacción posterior.
- La validación básica de formato no sustituye un análisis antivirus. Conviene incorporar análisis de archivos si se requiere esa protección adicional.
- Ningún control garantiza seguridad absoluta. Programar revisión independiente y pruebas de penetración autorizadas, además de actualizaciones y monitoreo.

Las pruebas locales se ejecutan con datos sintéticos. Las pruebas de R2 que no usan el servicio real no verifican la configuración efectiva del bucket de producción.
