# Arquitectura independiente de Invex

Invex se publica en https://invex.krsystem-corp.com como aplicación y contenedor propios. Puede compartir el VPS y el proxy de entrada con otros servicios. Su identidad, registro, sesiones, empresas, usuarios, catálogo y movimientos se administran exclusivamente en Invex.

## Límites

- La base dedicada es `kr_invex`. Los cuatro usuarios de ejecución tienen permisos distintos dentro de esa base.
- El registro siempre crea una empresa nueva tras verificar el correo. Usar el mismo correo en otra aplicación no vincula cuentas ni empresas.
- El acceso usa contraseña y sesión de Invex. No existe un inicio de sesión compartido ni una sincronización de datos con otras aplicaciones.
- Las facturas de Invex se guardan en su espacio privado de R2. PostgreSQL conserva los metadatos.
- La configuración de ejecución valida las conexiones a la base dedicada. Las reglas de acceso del servidor deben restringir también los usuarios de Invex a esa base.

## Registros históricos

El antiguo importador se retiró del código activo. No se eliminan registros históricos ni se reasignan empresas automáticamente. Los registros previos cuya procedencia sea incierta requieren revisión antes de archivarlos. Consulta la [guía operativa](INVEX-DATABASE-BOOTSTRAP.md) antes de cambiar producción.
