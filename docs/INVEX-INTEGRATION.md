# Invex en KR System

## Decisiones

- Dirección pública: `https://invex.krsystem-corp.com`.
- Despliegue: mismo VPS, contenedor Next.js y Caddy que KR POS; Caddy enruta el host Invex al mismo servicio `app:3000`.
- Datos: misma base PostgreSQL y Prisma de KR. Se reutilizan `Company`, `Branch`, `User` y `Product`; no se importan copias ni se usa Supabase Auth.
- Acceso: la sesión KR existente se crea en el host Invex. La empresa habilita el módulo y asigna el permiso independiente `invex` a los usuarios de almacén. No se requiere correo para los perfiles de empleados que usan PIN.
- Sucursales: cada sucursal obtiene un almacén y una ubicación predeterminados. Se pueden añadir más ubicaciones sin mover inicialmente el saldo existente.
- Existencias: los saldos por ubicación/lote y el agregado `Product.stock` se mantienen en la misma transacción. Todas las ventas, compras existentes, traspasos, ajustes, recepciones y salidas deben conservar esa igualdad.
- Compras: las órdenes operativas de Invex quedan en modelos propios, separados de `Purchase` y sus cuentas por pagar. Las compras antiguas se pueden mostrar como historial ya recibido; nunca se vuelven a aplicar al stock.
- Facturas: solo metadatos en PostgreSQL; objetos privados en Cloudflare R2 bajo una ruta con empresa y orden. No se incorpora OCR/IA ni generación de PDF de órdenes.

## Fases de integración

1. Resolver host, shell Invex, permiso y marca sin cambiar el comportamiento de KR POS.
2. Añadir modelos y migración aditiva; probar primero en la base de pruebas. La carga inicial toma cada saldo de `Product.stock` una sola vez.
3. Sincronizar los movimientos actuales de KR POS con saldos por ubicación y lote.
4. Implementar códigos, recepción escaneada, salidas escaneadas e historial/exportación.
5. Integrar adjuntos R2 y revisar límites de tamaño.
6. Ejecutar `tsc`, ESLint, build y pruebas de integración; después preparar PR, copia de seguridad y pasos de despliegue.

## Operación segura

- Todas las lecturas y escrituras de empresa pasan por `withTenant(companyId)` y validan la sucursal de la sesión.
- No se aplican migraciones a producción ni se modifica DNS hasta obtener la confirmación expresa indicada por el manual operativo.
- El despliegue conserva una etiqueta anterior de la imagen para poder volver atrás. El primer ensayo usa una empresa de pruebas, no datos de clientes.
