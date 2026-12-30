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

## Publicación del registro independiente

El 26 de diciembre de 2026 se respaldó `kr_invex` antes de aplicar la migración de registro y las reglas de conexión específicas de Invex. Se publicó la imagen `kr-invex:9b621d25bfbf` y se verificaron la salud pública y los cuatro accesos de base de datos. El respaldo y la configuración anterior se conservan en el directorio privado de respaldos de Invex. Para recuperar una versión anterior, revisa primero las altas posteriores y evita sobrescribir datos nuevos.

## Manuales y carpeta de referencia

En cada cambio, actualiza los manuales, la identidad y las instrucciones de operación que correspondan dentro de `docs/INVEX`. Registra qué se probó y qué requiere verificación con una cuenta autorizada.

Después de publicar y verificar Invex, usa el repositorio actualizado a `origin/main` para sincronizar la carpeta de referencia. Desde la raíz, sustituye la etiqueta por la imagen publicada.

```sh
node apps/invex/scripts/sync-reference.mjs "/ruta/a/09 INVEX" kr-invex:ETIQUETA --dry-run
node apps/invex/scripts/sync-reference.mjs "/ruta/a/09 INVEX" kr-invex:ETIQUETA
```

La sincronización comprueba la correspondencia entre la imagen y el código publicado, actualiza `VERSION.md` y conserva en `_archivo-anterior` las copias locales que difieran del repositorio y los archivos retirados. Solo copia archivos versionados de Invex y excluye secretos.

## Respaldo

Define una política de respaldo y restauración para PostgreSQL y para los objetos privados de R2. Conserva los metadatos y las referencias de los archivos junto con el respaldo correspondiente. Verifica la restauración en un entorno aislado y restringe el acceso a los respaldos. Los secretos se recuperan mediante el mecanismo seguro de infraestructura.

## Documentos relacionados

- [Guía de base de datos](../INVEX-DATABASE-BOOTSTRAP.md)
- [Especificación de registro y aprobación](../INVEX-REGISTRATION-APPROVAL-SPEC.md)
- [README de la aplicación](../../apps/invex/README.md)

## Protección y limpieza de R2

- Las cargas nuevas se firman para el prefijo temporal `incoming/`. Invex valida el tamaño, el tipo y los bytes iniciales antes de copiar el archivo a su clave definitiva.
- Configura en el bucket privado una regla de ciclo de vida que expire **solo** los objetos con prefijo `incoming/` después de un día. Comprueba el prefijo antes de habilitarla. La regla elimina cargas temporales abandonadas y evita acumular costes.
- Conserva los objetos bajo `companies/`. Las cargas anteriores pueden usar ese prefijo y siguen siendo legibles.
- Revisa periódicamente objetos definitivos sin referencia en PostgreSQL antes de eliminar cualquier archivo. Una interrupción durante la copia puede dejar un objeto sin vincular.
- La comprobación de firmas de formato no sustituye un antivirus. Si se requiere inspección completa de archivos, incorpora un servicio de análisis antes de permitir su descarga.

## Límites y mantenimiento de seguridad

- Los límites de intentos se coordinan en PostgreSQL mediante bloqueos por clave y se limpian las entradas vencidas cuando esa clave vuelve a utilizarse.
- Las claves que nunca vuelven a utilizarse requieren una tarea periódica de limpieza de `LoginAttempt` con un rol de mantenimiento autorizado. Define y revisa la retención antes de habilitarla. El rol de ejecución no dispone de acceso global a estas filas.
- Configura alertas de uso y errores en el proxy, PostgreSQL y R2. Una revisión del código no garantiza protección absoluta. Programa revisión periódica de dependencias y pruebas de restauración.

## Retención de escaneos

Los eventos de escaneo se almacenan por empresa y sucursal en `InvexBarcodeScanEvent`. La aplicación limita los escaneos a 240 por minuto por usuario y empresa. No existe borrado automático en esta versión. Define una política de retención y respaldo antes de configurar una tarea de eliminación. Los movimientos de stock y los documentos confirmados tienen su propio historial y deben conservarse conforme a la política de la empresa.

## Navegación contextual de escaneo

La navegación se deriva de los permisos de la sesión en `apps/invex/lib/invex-navigation.ts`. Compras habilita entradas con y sin orden, almacén habilita salidas y códigos ofrece consulta del catálogo. El acceso rápido requiere sucursal.

Los detalles editables de recepción, entrada sin orden y salida marcan el panel con `data-invex-camera-context`. El botón móvil emite `invex:open-camera` en `window` para solicitar la cámara sin navegar. El listener del panel activo gestiona la apertura y sus estados. Fuera del borrador se presenta el selector de operaciones autorizadas.

La prueba `tests/invex-navigation.test.mjs` comprueba la matriz de enlaces. Las pruebas de integración de registro requieren una base PostgreSQL local desechable cuyo nombre empiece por `invex_signup_test`. Nunca se deben ejecutar contra producción.

### Captura de movimientos y recuperación

La cola se mantiene por usuario y documento en la sesión de la pestaña. Cada lectura lleva un UUID distinto, incluido el caso de dos códigos iguales. Al guardar, la interfaz conserva la carga exacta y el UUID hasta conocer el resultado. Al recargar contrasta los identificadores de la cola con las líneas devueltas por el servidor. El único origen de existencias y líneas guardadas sigue siendo PostgreSQL. El cierre se bloquea en la pestaña que contiene las lecturas pendientes. No compartir simultáneamente la preparación de un mismo documento entre pestañas o equipos.

La captura no altera permisos, políticas de lotes, cálculos ni firmas. Este cambio no requiere migraciones. Los escenarios de aceptación se describen en [QA funcional](QA-FUNCIONAL.md).

## Reservas de salidas

La migración aditiva `20261230010000_invex_dispatch_lots` corresponde únicamente a `kr_invex`. Preparar las imágenes de aplicación y migración, verificar el respaldo en formato personalizado, comprobar que solo falta esta migración y aplicarla con el rol de migración de INVEX. Comprobar la política de aislamiento y activar la aplicación de inmediato. Verificar salud e inicio de sesión.

La versión anterior desconoce las reservas. Si se revierte solo la imagen, la base impedirá confirmar salidas con el cliente anterior. Mantener las confirmaciones en pausa hasta recuperar una versión compatible. Conservar el detalle de lotes y el respaldo. Los plazos se evalúan en cada consulta sin tarea programada.

## Perfiles y facturas

La migración aditiva `20261230020000_invex_profiles_invoices` añade la configuración de acceso compartido y los campos de factura. El acceso compartido permanece desactivado para empresas existentes hasta que un administrador lo active. Antes de publicar, respalda únicamente `kr_invex`, verifica el respaldo y aplica la migración con autorización del propietario.

La migración `20261231010000_invex_invoice_supplier_fiscal` añade los datos fiscales de la orden y los datos revisados de cada factura adjunta. Los campos son opcionales para conservar registros anteriores. Respalda y verifica únicamente `kr_invex` antes de aplicarla. Comprueba la salud de Invex y el acceso público después de publicar. Las recepciones existentes conservan sus líneas.

La imagen de aplicación incluye los recursos locales de reconocimiento en español. Comprueba la lectura de un PDF con texto, un PDF escaneado y una foto en un entorno de pruebas. La carga privada del archivo requiere la configuración R2 existente.
