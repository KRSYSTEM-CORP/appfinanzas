# Invex

Invex es una aplicación Next.js independiente del contenedor de KR POS. La primera fase ofrece acceso por perfil y consulta de productos, sucursales y existencias; no modifica el inventario.

## Variables de entorno

- `DATABASE_URL`: conexión PostgreSQL de KR POS. Debe usar las credenciales y políticas RLS que permitan las consultas de la empresa activa.
- `AUTH_SECRET`: el mismo valor de `AUTH_SECRET` configurado en KR POS. Se usa para validar y emitir la cookie firmada `session` en el formato de KR POS.
- `DIRECT_URL`: opcional; solo se usa por Prisma CLI para generar el cliente si está configurada. Invex no ejecuta migraciones.
- `PORT`: opcional; el contenedor usa `3000` y `npm run dev` usa `3011`.
- `PG_POOL_MAX`, `PG_CONNECT_TIMEOUT_MS`, `PG_STATEMENT_TIMEOUT_MS`: opcionales para ajustar el pool y los tiempos de PostgreSQL.
- `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` y `R2_BUCKET`: credenciales de servidor para adjuntos de facturas. Usa un bucket privado y permisos limitados a `PutObject`/`GetObject`.

`AUTH_SECRET` debe coincidir exactamente con el configurado en KR POS; no se comparte ni se copia el valor al repositorio. Invex emite su propia cookie `session` en su host. No requiere ni intenta compartir la cookie del navegador con el subdominio de KR POS. El usuario inicia sesión con su cuenta de KR POS y luego elige un perfil e ingresa su PIN.

## Acceso a empresa y perfil

La empresa debe incluir `invex` en `Company.enabledFeatures`. Además, el perfil seleccionado debe tener el permiso `invex` en `CompanyRole.permissions`; los perfiles GERENTE sin rol personalizado conservan el acceso implícito que KR POS les da. Las consultas a `Company`, `Branch`, `Product`, perfiles y roles se ejecutan dentro de `withTenant(companyId, ...)`.

El schema Prisma local es una proyección versionada de los modelos existentes de KR POS. No contiene migraciones ni modifica la estructura de la base compartida. Cuando se cambien estos modelos, hay que sincronizar esta proyección antes del despliegue de Invex.

## Facturas privadas en R2

Las facturas se guardan en Cloudflare R2; Postgres solo conserva la metadata y la clave del objeto. Configura las cuatro variables `R2_*` anteriores únicamente en el entorno del servidor. El bucket debe permanecer privado y no debe tener dominio público. Invex firma URLs de carga y lectura que duran 3 minutos; el endpoint de carga valida el tipo, el tamaño, la sesión, el permiso de gerente y que la orden pertenezca a la empresa y a la sucursal permitida por la sesión.

`InvoiceUpload` recibe un `purchaseOrderId` ya creado y acepta PDF, JPEG, PNG, WebP y formatos HEIC/AVIF que el navegador pueda decodificar. Convierte imágenes a JPEG/WebP y reduce el lado mayor a 2200 px; el objeto final puede pesar hasta 8 MB. Los PDF se suben sin conversión y pueden pesar hasta 16 MB. `POST /api/invoices/upload-url` devuelve una URL temporal para el PUT; después, el componente llama `onUploaded({ objectKey, contentType, sizeBytes })` para que el flujo registre esos datos en `InvexPurchaseOrderAttachment` con `attachInvoiceToPurchaseOrder`. `GET /api/invoices/attachments/{attachmentId}/download-url` devuelve una URL temporal de lectura; verifica la sesión y que la metadata y la orden coincidan en empresa y sucursal.

En la configuración CORS del bucket, permite `PUT` y `GET` desde el hostname de Invex y desde `http://localhost:3011` durante desarrollo; permite el encabezado `Content-Type`. No uses una URL pública para las facturas.

La carga a R2 ocurre antes de registrar la metadata en Postgres. Si falla `attachInvoiceToPurchaseOrder` o se cancela el flujo después del PUT, queda un objeto huérfano. Por ahora no se borra automáticamente; conviene eliminar periódicamente objetos antiguos bajo `companies/*/branches/*/purchase-orders/*/` que no aparezcan en `InvexPurchaseOrderAttachment`.

## Desarrollo y contenedor

```sh
npm install
npm run db:generate
npm run dev
```

`npm run build` genera el cliente Prisma y compila el servidor standalone. El `Dockerfile` de esta carpeta construye una imagen separada que escucha en el puerto 3000 y corre como usuario no-root; el proxy del VPS puede asignarle su propio hostname. `npm run dev` usa el puerto local 3011.
