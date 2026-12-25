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
| Archivos | Configuración de ciclo de vida de R2 | No verificable con las credenciales limitadas de la aplicación |

La revisión de datos consultó únicamente metadatos de permisos. De las 27 tablas públicas observadas, 25 tienen RLS forzada. Las otras dos son tablas de control de migraciones y los cuatro roles de ejecución carecen de permisos de lectura y escritura sobre ellas.

## Límites de la verificación

- La validación del icono incluye los archivos publicados y sus tamaños. La apariencia final depende del sistema operativo y su caché. No se ha comprobado físicamente un teléfono.
- Los servicios externos de correo, Turnstile y R2 requieren comprobaciones específicas con sus entornos y credenciales autorizados.
- La política de caducidad de `incoming/` debe comprobarla un administrador del bucket. La credencial de Invex recibió una respuesta de acceso denegado al consultar esa configuración.
- Una revisión técnica no garantiza ausencia total de vulnerabilidades. Mantén actualizadas las dependencias, los respaldos y la supervisión.
