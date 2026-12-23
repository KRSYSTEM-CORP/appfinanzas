# Servidor propio (Contabo): configuración real en producción

Copia de lo que corre en el VPS (un solo servidor: app + Postgres 18 + Caddy + adminapi). **Sin secretos**: los secretos viven en el servidor (`/opt/kr/app.env`, `/opt/kr-db/db.env`, `/opt/kr/admin-api/.env`, `/etc/kr/*`, permiso 600).

| Carpeta | Va en el servidor en |
|---|---|
| `bin/kr-backup`, `kr-vigia`, `kr-notify`, `kr-grants`, `kr-cron.sh`, `kr-set-mail`, `kr-set-r2b2` | `/usr/local/bin/` (755) |
| `cron/kr-ops`, `cron/kr-pos` | `/etc/cron.d/` (644) |
| `app/docker-compose.yml`, `Caddyfile`, `b.sh` | `/opt/kr/` |
| `invex/compose.yml` | `/opt/kr/invex/compose.yml` (proyecto de propuesta, imagen y `invex.env` separados) |
| `db/*` | `/opt/kr-db/` (más `grants.sql` e `init/` de `infra/db/`) |
| `adminapi/*` | `/opt/kr/admin-api/` |
| `ssh/00-kr.conf` | `/etc/ssh/sshd_config.d/` (debe cargarse antes que `50-cloud-init.conf`) |
| `bin/kr-deploy.sh`, `bin/invex-deploy.sh` | se ejecutan desde el checkout local con SSH; Invex requiere `INVEX_SOURCE_DIR` y `INVEX_DEPLOY_TARGET` |

Imagen de la app: se construye en el servidor desde `main` (`b.sh`) con `NEXT_PUBLIC_*` leídas de `app.env`. Alertas: `kr-notify` (Resend por SMTP). Respaldos cifrados con `age` a R2 y B2. Procedimiento completo, restauración y reversa: manual de operación del dueño (`00 ADMINISTRACION/MANUAL-OPERACION-KR-SYSTEM.md`, fuera del repositorio).

## Invex separado

Invex es un servicio y release separados de KR POS. La propuesta en `invex/compose.yml` usa la red externa `kr-net`, no publica puertos del host y limita memoria a 768 MiB. El bloque `invex.krsystem-corp.com` del `Caddyfile` enruta a `invex:3000`; Caddy y el contenedor deben estar conectados a `kr-net`.

El build de la imagen `kr-invex:<tag>` y el archivo privado `/opt/kr/invex/invex.env` se gestionan aparte del source y despliegue de KR POS. `bin/invex-deploy.sh` arma la imagen desde `INVEX_SOURCE_DIR` en la revisión `INVEX_REF` (por defecto `main`), la etiqueta con el commit y levanta solo el servicio Invex. Comprueba `/api/health` desde el contenedor; ese endpoint valida acceso a PostgreSQL. Si falla, restaura la etiqueta que estaba ejecutándose. Usa la configuración/agent SSH existente; no lleva credenciales de acceso en el repositorio.

Publicar el hostname requiere que sus registros A/AAAA apunten al VPS y que los puertos 80/443 estén accesibles para los certificados automáticos de Caddy. Al cambiar el Caddyfile, recargar Caddy sin recrear el contenedor `app`. Estos archivos son una propuesta versionada: este cambio no modifica el VPS, DNS ni el flujo de despliegue actual.
