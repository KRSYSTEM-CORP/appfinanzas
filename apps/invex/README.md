# Invex

Invex es una aplicación Next.js independiente del contenedor de KR POS que usa las cuentas, sucursales, productos y existencias existentes. La interfaz se adapta a escritorio y teléfono; el lector USB/Bluetooth funciona como teclado y el teléfono puede escanear con la cámara trasera por HTTPS.

## Módulos

- **Almacén:** existencias por producto, almacén y ubicación, con mínimos.
- **Órdenes de compra:** historial de proveedor, fecha, factura y productos. No registra cuentas, pagos ni montos.
- **Entradas:** recepción vinculada a una orden. El sistema registra productos escaneados y cantidades; las existencias solo cambian al confirmar.
- **Salidas:** los perfiles autorizados escanean los productos y cantidades que retiran; al confirmar se actualizan KR POS y los niveles por ubicación en la misma transacción.
- **Códigos:** búsqueda, historial de lecturas, generación interna Code128 y etiquetas adhesivas imprimibles de 50 × 30 mm.
- **Reportes:** órdenes de compra agrupadas por día, semana, mes, trimestre o año, con filtro de fechas.

Las confirmaciones guardan el perfil que las realizó en el historial de movimientos. Los borradores se pueden corregir quitando lecturas antes de confirmar. Las entradas excedentes sobre la cantidad de la orden se bloquean; las recepciones parciales se permiten.

## Variables de entorno

- `DATABASE_URL`: conexión PostgreSQL de KR POS. Debe usar las credenciales y políticas RLS que permitan las consultas de la empresa activa.
- `AUTH_SECRET`: el mismo valor de `AUTH_SECRET` configurado en KR POS. Se usa para validar y emitir la cookie firmada `session` en el formato de KR POS.
- `DIRECT_URL`: opcional; solo se usa por Prisma CLI para generar el cliente si está configurada. Invex no ejecuta migraciones.
- `PORT`: opcional; el contenedor usa `3000` y `npm run dev` usa `3011`.
- `PG_POOL_MAX`, `PG_CONNECT_TIMEOUT_MS`, `PG_STATEMENT_TIMEOUT_MS`: opcionales para ajustar el pool y los tiempos de PostgreSQL.
- `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` y `R2_BUCKET`: credenciales de servidor para adjuntos de facturas. Usa un bucket privado y permisos limitados a `PutObject`, `GetObject` y `HeadObject`.

`AUTH_SECRET` debe coincidir exactamente con el configurado en KR POS; no se comparte ni se copia el valor al repositorio. Invex emite su propia cookie `session` en su host. No requiere ni intenta compartir la cookie del navegador con el subdominio de KR POS. El usuario inicia sesión con su cuenta de KR POS y luego elige un perfil e ingresa su PIN.

## Acceso a empresa y perfil

La empresa debe incluir `invex` en `Company.enabledFeatures`. Las cuentas usan la misma contraseña de KR POS y el perfil activo conserva su sucursal asignada. En roles personalizados de KR POS, estos permisos controlan los módulos:

- `invex`: consulta de almacén y preparación/confirmación de salidas.
- `invex-purchases`: órdenes de compra, entradas y reportes.
- `invex-codes`: creación de códigos internos; la consulta de códigos está disponible para perfiles con `invex`.

El rol Almacenista predeterminado solo recibe `invex`. Gerentes sin rol personalizado mantienen el acceso implícito de gerencia; a los gerentes con rol personalizado se les pueden otorgar estos permisos desde Equipo en KR POS. Toda acción comprueba sesión y permiso en el servidor. Las consultas de empresa y sucursal se ejecutan dentro de `withTenant(companyId, ...)`.

El schema Prisma local es una proyección versionada de los modelos existentes de KR POS. No contiene migraciones ni modifica la estructura de la base compartida. Cuando se cambien estos modelos, hay que sincronizar esta proyección antes del despliegue de Invex.

## Facturas privadas en R2

Las facturas se guardan en Cloudflare R2; Postgres solo conserva la metadata y la clave del objeto. Configura las cuatro variables `R2_*` anteriores únicamente en el entorno del servidor. El bucket debe permanecer privado y no debe tener dominio público. Invex firma URLs de carga y lectura que duran 3 minutos; el endpoint de carga valida el tipo, el tamaño, la sesión, el permiso de gerente y que la orden pertenezca a la empresa y a la sucursal permitida por la sesión.

`InvoiceUpload` recibe un `purchaseOrderId` ya creado y acepta PDF, JPEG, PNG, WebP y formatos HEIC/AVIF que el navegador pueda decodificar. Convierte imágenes a JPEG/WebP y reduce el lado mayor a 2200 px; el objeto final puede pesar hasta 8 MB. Los PDF se suben sin conversión y pueden pesar hasta 16 MB. `POST /api/invoices/upload-url` devuelve una URL temporal para el PUT; después, el componente llama `onUploaded({ objectKey, contentType, sizeBytes })` para que `attachInvoiceToPurchaseOrder` compruebe el objeto en R2 y registre solo metadata en `InvexPurchaseOrderAttachment`. La subida, la asociación de metadata y la lectura temporal requieren `invex-purchases`. `GET /api/invoices/attachments/{attachmentId}/download-url` verifica la sesión y que la metadata y la orden coincidan en empresa y sucursal.

En la configuración CORS del bucket, permite `PUT` y `GET` desde el hostname de Invex y desde `http://localhost:3011` durante desarrollo; permite el encabezado `Content-Type`. No uses una URL pública para las facturas.

La carga a R2 ocurre antes de registrar la metadata en Postgres. Si falla `attachInvoiceToPurchaseOrder` o se cancela el flujo después del PUT, queda un objeto huérfano. Por ahora no se borra automáticamente; conviene eliminar periódicamente objetos antiguos bajo `companies/*/branches/*/purchase-orders/*/` que no aparezcan en `InvexPurchaseOrderAttachment`.

## Desarrollo y contenedor

```sh
npm install
npm run db:generate
npm run dev
```

`npm run build` genera el cliente Prisma y compila el servidor standalone. El `Dockerfile` de esta carpeta construye una imagen separada que escucha en el puerto 3000 y corre como usuario no-root; el proxy del VPS puede asignarle su propio hostname. `npm run dev` usa el puerto local 3011.

`GET /api/health` devuelve `200` cuando Invex puede consultar PostgreSQL y `503` si no puede; no expone detalles de conexión.
