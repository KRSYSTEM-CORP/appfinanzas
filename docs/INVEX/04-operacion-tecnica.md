# Operación técnica

## Preparación local

Se requiere Node.js compatible con la imagen del proyecto y una base PostgreSQL de pruebas aislada. La configuración de ejemplo está en [apps/invex/.env.example](../../apps/invex/.env.example). Usa credenciales propias del entorno de pruebas y mantén los archivos de configuración fuera del control de versiones.

Desde `apps/invex`:

```sh
npm ci
npm run db:generate
npm run typecheck
npm run lint
npm run dev
```

El servidor de desarrollo escucha en el puerto 3011. Para comprobar la compilación ejecuta `npm run build`. La cámara requiere HTTPS o localhost.

## Servicios y configuración

- Configura por separado las conexiones de operación, autenticación, registro y administración de plataforma, según [la guía de base de datos](../INVEX-DATABASE-BOOTSTRAP.md).
- Usa secretos de sesión independientes para Invex. Configura Turnstile, correo y R2 con credenciales específicas de Invex.
- El bucket de facturas debe permanecer privado. Su configuración CORS debe permitir únicamente los orígenes necesarios.
- El contenedor de Invex es independiente. La configuración de referencia está en [infra/contabo/invex](../../infra/contabo/invex/).
- La configuración de ejecución del servidor se conserva en un archivo privado administrado por el responsable de infraestructura. No copies valores reales a esta carpeta.

## Verificación y recuperación

1. Comprueba `/api/health`, el acceso público y el estado del contenedor. El endpoint devuelve 200 si la consulta de base de datos funciona.
2. Verifica registro, aprobación, acceso y movimientos únicamente con una base de pruebas aislada. Comprueba también que una empresa no pueda consultar otra.
3. Antes de publicar, conserva la etiqueta de la imagen anterior y verifica los respaldos disponibles. Ante una falla del servicio, el responsable puede restaurar esa imagen y volver a comprobar la salud.
4. Las migraciones y los cambios de permisos de producción requieren autorización expresa. No ejecutes pruebas, importaciones ni datos de ejemplo en producción.

## Respaldo

Define una política de respaldo y restauración para PostgreSQL y para los objetos privados de R2. Conserva los metadatos y las referencias de los archivos junto con el respaldo correspondiente. Verifica la restauración en un entorno aislado y restringe el acceso a los respaldos. Los secretos se recuperan mediante el mecanismo seguro de infraestructura.

## Documentos relacionados

- [Guía de base de datos](../INVEX-DATABASE-BOOTSTRAP.md)
- [Especificación de registro y aprobación](../INVEX-REGISTRATION-APPROVAL-SPEC.md)
- [README de la aplicación](../../apps/invex/README.md)
