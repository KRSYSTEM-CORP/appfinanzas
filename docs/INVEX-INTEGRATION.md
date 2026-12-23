# Invex en KR System

## Decisiones

- Dirección pública: `https://invex.krsystem-corp.com`.
- Despliegue: mismo VPS, **aplicación y contenedor Next.js propios**. Un Compose project `kr-invex` se conecta a la red privada `kr-net`; no publica puertos. Caddy mantiene HTTPS y enruta `invex.krsystem-corp.com` al servicio `invex:3000`. Invex se construye, reinicia y revierte por separado de KR POS.
- Datos: misma base PostgreSQL y Prisma de KR. Se reutilizan `Company`, `Branch`, `User` y `Product`; no se importan copias ni se usa Supabase Auth.
- Acceso: login propio en el host Invex contra las cuentas de KR System; la cookie se limita a Invex. No se comparte la cookie de KRPOS ni se altera su alcance de dominio. El login debe admitir el flujo actual de KR: cuenta gerente con correo/contraseña y selección de perfil/PIN para empleados sin contraseña propia. Para cada empresa, `Company.enabledFeatures` habilita el servicio y `CompanyRole.permissions` concede el permiso independiente `invex`; el servidor valida ambos en cada página y acción.
- Variables: Invex tendrá su propio env-file privado `/opt/kr/invex/invex.env`, con URL de Postgres interna, `AUTH_SECRET` compartido mediante gestión segura del dueño, y credenciales exclusivas de un bucket R2 privado para facturas. No se copian credenciales de KR al navegador ni se imprimen en los logs.
- Sucursales: cada sucursal obtiene un almacén y una ubicación predeterminados. Se pueden añadir más ubicaciones sin mover inicialmente el saldo existente.
- Existencias: los saldos por ubicación/lote y el agregado `Product.stock` se mantienen en la misma transacción. Todas las ventas, compras existentes, traspasos, ajustes, recepciones y salidas deben conservar esa igualdad.
- Compras: las órdenes operativas de Invex quedan en modelos propios, separados de `Purchase` y sus cuentas por pagar. Las compras antiguas se pueden mostrar como historial ya recibido; nunca se vuelven a aplicar al stock.
- Facturas: solo metadatos en PostgreSQL; objetos privados en Cloudflare R2 bajo una ruta con empresa y orden. No se incorpora OCR/IA ni generación de PDF de órdenes.

## Fases de integración

1. Crear la app standalone, shell Invex, permiso y marca sin cambiar el enrutamiento de KR POS.
2. Añadir modelos y migración aditiva; probar primero en la base de pruebas. La carga inicial toma cada saldo de `Product.stock` una sola vez.
3. Sincronizar los movimientos actuales de KR POS con saldos por ubicación y lote.
4. Implementar códigos, recepción escaneada, salidas escaneadas e historial/exportación.
5. Integrar adjuntos R2 y revisar límites de tamaño.
6. Ejecutar `tsc`, ESLint, build y pruebas de integración; después preparar PR, copia de seguridad y pasos de despliegue.

## Operación segura

- Todas las lecturas y escrituras de empresa pasan por `withTenant(companyId)` y validan la sucursal de la sesión.
- No se aplican migraciones a producción ni se modifica DNS hasta obtener la confirmación expresa indicada por el manual operativo.
- El despliegue conserva una etiqueta anterior de la imagen para poder volver atrás. El primer ensayo usa una empresa de pruebas, no datos de clientes.
- Caddy sigue siendo el único contenedor con puertos públicos. Invex escucha únicamente en la red interna; un límite de memoria propio impide que consuma el presupuesto del proceso KR POS.
