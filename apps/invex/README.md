# Invex

Invex es una aplicación Next.js independiente del contenedor de KR POS. La primera fase ofrece acceso por perfil y consulta de productos, sucursales y existencias; no modifica el inventario.

## Variables de entorno

- `DATABASE_URL`: conexión PostgreSQL de KR POS. Debe usar las credenciales y políticas RLS que permitan las consultas de la empresa activa.
- `AUTH_SECRET`: el mismo valor de `AUTH_SECRET` configurado en KR POS. Se usa para validar y emitir la cookie firmada `session` en el formato de KR POS.
- `DIRECT_URL`: opcional; solo se usa por Prisma CLI para generar el cliente si está configurada. Invex no ejecuta migraciones.
- `PORT`: opcional; el contenedor usa `3000` y `npm run dev` usa `3011`.
- `PG_POOL_MAX`, `PG_CONNECT_TIMEOUT_MS`, `PG_STATEMENT_TIMEOUT_MS`: opcionales para ajustar el pool y los tiempos de PostgreSQL.
- `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` y `R2_BUCKET`: reservadas para la fase de adjuntos; la fase inicial no requiere R2.

`AUTH_SECRET` debe coincidir exactamente con el configurado en KR POS; no se comparte ni se copia el valor al repositorio. Invex emite su propia cookie `session` en su host. No requiere ni intenta compartir la cookie del navegador con el subdominio de KR POS. El usuario inicia sesión con su cuenta de KR POS y luego elige un perfil e ingresa su PIN.

## Acceso a empresa y perfil

La empresa debe incluir `invex` en `Company.enabledFeatures`. Además, el perfil seleccionado debe tener el permiso `invex` en `CompanyRole.permissions`; los perfiles GERENTE sin rol personalizado conservan el acceso implícito que KR POS les da. Las consultas a `Company`, `Branch`, `Product`, perfiles y roles se ejecutan dentro de `withTenant(companyId, ...)`.

El schema Prisma local es una proyección versionada de los modelos existentes de KR POS. No contiene migraciones ni modifica la estructura de la base compartida. Cuando se cambien estos modelos, hay que sincronizar esta proyección antes del despliegue de Invex.

## Desarrollo y contenedor

```sh
npm install
npm run db:generate
npm run dev
```

`npm run build` genera el cliente Prisma y compila el servidor standalone. El `Dockerfile` de esta carpeta construye una imagen separada que escucha en el puerto 3000 y corre como usuario no-root; el proxy del VPS puede asignarle su propio hostname. `npm run dev` usa el puerto local 3011.
