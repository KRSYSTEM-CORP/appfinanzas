# Arquitectura y datos

## Separación

Invex es una aplicación Next.js independiente, ubicada en `apps/invex`. Comparte el servidor de KR System, pero utiliza su propio contenedor, sesiones, cuentas, catálogo y base PostgreSQL. No sincroniza automáticamente sus productos ni existencias con KR POS.

| Componente | Responsabilidad |
| --- | --- |
| Aplicación web | Interfaz adaptable, acceso, almacén y administración. |
| PostgreSQL de Invex | Empresas, usuarios, roles, solicitudes, productos, documentos, existencias y auditoría. |
| Cloudflare R2 | Archivos privados de facturas. PostgreSQL conserva los metadatos y la referencia al objeto. |
| Cloudflare Turnstile | Verificación del formulario de registro. |
| Servicio de correo | Envío de códigos y avisos de decisiones. |

## Flujo de datos

1. El registro valida el formulario y envía un código al correo.
2. Al confirmar el código se crea la empresa y su responsable en estado pendiente, o se reclama una cuenta anterior elegible.
3. El administrador de plataforma revisa la solicitud. La decisión y el registro de auditoría se guardan en una transacción.
4. Los usuarios aprobados trabajan en su empresa y sucursal. Las órdenes forman el historial de compras. Las entradas y salidas confirmadas modifican las existencias.
5. Los adjuntos se transfieren a R2 mediante enlaces de duración limitada y verificaciones de permisos.

## Aislamiento y seguridad

- Las operaciones de empresa establecen el contexto de empresa y PostgreSQL aplica políticas de aislamiento por fila.
- La autenticación, el registro, las operaciones y la aprobación usan roles de base de datos distintos.
- Las cuentas de plataforma y empresa tienen sesiones independientes. El acceso a módulos se valida en el servidor.
- Las contraseñas y los códigos de verificación no deben guardarse en texto plano. Las credenciales de servicios se mantienen fuera del código y del navegador.
- Las facturas permanecen en un espacio privado de R2. Las imágenes se comprimen antes de cargarse. Los PDF se conservan sin esa compresión.

## Referencias de implementación

- [Esquema de datos](../../apps/invex/prisma/schema.prisma)
- [Migraciones](../../apps/invex/prisma/migrations/)
- [Acciones de almacén](../../apps/invex/lib/warehouse-actions.ts)
- [Contexto por empresa](../../apps/invex/lib/tenant.ts)
- [Mapa de capacidades](../INVEX-SAAS-CAPABILITY-MAP.md)
