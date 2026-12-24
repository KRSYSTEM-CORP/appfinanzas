#!/usr/bin/env bash
# Despliegue independiente de Invex. No despliega ni recrea KR POS.
# Uso:
#   INVEX_SOURCE_DIR=/ruta/al/repo-krpos INVEX_DEPLOY_TARGET=usuario@servidor \
#     INVEX_REF=main ./invex-deploy.sh
set -euo pipefail

source_dir="${INVEX_SOURCE_DIR:?Define INVEX_SOURCE_DIR con el repositorio de Invex}"
target="${INVEX_DEPLOY_TARGET:?Define INVEX_DEPLOY_TARGET como usuario@servidor}"
ref="${INVEX_REF:-origin/main}"
context_path="apps/invex"
ssh_key="${INVEX_SSH_KEY:-$HOME/.ssh/kr_servidor}"
ssh_args=()
if [[ -f "$ssh_key" ]]; then
  ssh_args=(-i "$ssh_key" -o IdentitiesOnly=yes)
fi

if [[ ! -d "$source_dir" ]]; then
  echo "No existe INVEX_SOURCE_DIR: $source_dir" >&2
  exit 2
fi
if ! git -C "$source_dir" cat-file -e "${ref}:${context_path}/Dockerfile" 2>/dev/null; then
  echo "La revisión de KR System debe incluir ${context_path}/Dockerfile." >&2
  exit 2
fi
if ! git -C "$source_dir" cat-file -e "${ref}:infra/contabo/invex/compose.yml" 2>/dev/null; then
  echo "La revisión de KR System no contiene el Compose project de Invex." >&2
  exit 2
fi

commit="$(git -C "$source_dir" rev-parse --verify "${ref}^{commit}")"
tag="${commit:0:12}"
if [[ ! "$tag" =~ ^[a-f0-9]{12}$ ]]; then
  echo "No se pudo derivar una etiqueta segura de la revisión." >&2
  exit 2
fi
rollback_env_file="${INVEX_ROLLBACK_ENV_FILE:-}"

bundle="$(mktemp "${TMPDIR:-/tmp}/kr-invex-deploy.XXXXXX")"
compose_bundle="$(mktemp "${TMPDIR:-/tmp}/kr-invex-compose.XXXXXX")"
trap 'rm -f "$bundle" "$compose_bundle"' EXIT
git -C "$source_dir" archive --format=tar "$commit" "$context_path" | gzip > "$bundle"
git -C "$source_dir" show "${commit}:infra/contabo/invex/compose.yml" > "$compose_bundle"

scp "${ssh_args[@]}" "$bundle" "$target:/tmp/kr-invex-${tag}.tar.gz"
scp "${ssh_args[@]}" "$compose_bundle" "$target:/tmp/kr-invex-compose-${tag}.yml"

printf -v remote_command 'TAG=%q ROLLBACK_ENV_FILE=%q bash -s' "$tag" "$rollback_env_file"
ssh "${ssh_args[@]}" "$target" "$remote_command" <<'REMOTE'
set -euo pipefail
tag="$TAG"
rollback_env_file="$ROLLBACK_ENV_FILE"
compose_dir=/opt/kr/invex
compose_file="$compose_dir/compose.yml"
source_dir="/tmp/kr-invex-source-${tag}"

docker_run() {
  local command
  printf -v command '%q ' docker "$@"
  sg docker -c "$command"
}

if [[ ! -r "$compose_dir/invex.env" ]]; then
  echo "Falta el archivo privado /opt/kr/invex/invex.env." >&2
  exit 2
fi
if [[ "$(stat -c '%a' "$compose_dir/invex.env")" != "600" ]]; then
  echo "El archivo /opt/kr/invex/invex.env debe tener permisos 600." >&2
  exit 2
fi
if [[ ! -r "$compose_dir/migration.env" || "$(stat -c '%a' "$compose_dir/migration.env")" != "600" ]]; then
  echo "Falta /opt/kr/invex/migration.env o sus permisos no son 600." >&2
  exit 2
fi
if ! grep -Eq '^MIGRATION_DATABASE_URL=.+$' "$compose_dir/migration.env"; then
  echo "Falta MIGRATION_DATABASE_URL en el archivo privado migration.env." >&2
  exit 2
fi
if [[ -n "$rollback_env_file" ]]; then
  if [[ ! -r "$rollback_env_file" || "$(stat -c '%a' "$rollback_env_file")" != "600" ]]; then
    echo "El archivo de entorno de rollback debe existir, ser legible y tener permisos 600." >&2
    exit 2
  fi
fi
required_env=(DATABASE_URL AUTH_DATABASE_URL SIGNUP_DATABASE_URL PLATFORM_ADMIN_DATABASE_URL INVEX_AUTH_SECRET INVEX_PLATFORM_ADMIN_AUTH_SECRET INVEX_TURNSTILE_SECRET_KEY NEXT_PUBLIC_INVEX_TURNSTILE_SITE_KEY RESEND_API_KEY INVEX_RESEND_FROM_EMAIL R2_ACCOUNT_ID R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY R2_BUCKET)
for name in "${required_env[@]}"; do
  if ! grep -Eq "^${name}=.+$" "$compose_dir/invex.env"; then
    echo "Falta configurar ${name} en /opt/kr/invex/invex.env." >&2
    exit 2
  fi
done
turnstile_site_key="$(sed -n 's/^NEXT_PUBLIC_INVEX_TURNSTILE_SITE_KEY=//p' "$compose_dir/invex.env" | head -n 1)"

mkdir -p "$compose_dir"
had_compose=0
restore_needed=1
previous_compose="/tmp/kr-invex-compose-before-${tag}.yml"
if [[ -f "$compose_file" ]]; then
  cp -p "$compose_file" "$previous_compose"
  had_compose=1
fi
restore_compose() {
  if [[ "$had_compose" -eq 1 ]]; then
    cp -p "$previous_compose" "$compose_file"
  else
    rm -f "$compose_file"
  fi
  if [[ -n "$rollback_env_file" && -r "$rollback_env_file" ]]; then
    cp -p "$rollback_env_file" "$compose_dir/invex.env"
  fi
  restore_needed=0
}
cleanup() {
  if [[ "$restore_needed" -eq 1 ]]; then restore_compose; fi
  rm -rf "$source_dir" "/tmp/kr-invex-${tag}.tar.gz" "/tmp/kr-invex-compose-${tag}.yml" "$previous_compose"
}
trap cleanup EXIT
install -m 0644 "/tmp/kr-invex-compose-${tag}.yml" "$compose_file"

previous_image=""
container_id="$(docker_run compose -f "$compose_file" ps -q invex 2>/dev/null || true)"
if [[ -n "$container_id" ]]; then
  previous_image="$(docker_run inspect --format '{{.Config.Image}}' "$container_id" 2>/dev/null || true)"
fi
previous_tag=""
if [[ "$previous_image" == kr-invex:* ]]; then
  previous_tag="${previous_image#kr-invex:}"
fi

rm -rf "$source_dir"
mkdir -p "$source_dir"
tar -xzf "/tmp/kr-invex-${tag}.tar.gz" -C "$source_dir"
docker_run build --target migrator -f "$source_dir/apps/invex/Dockerfile" -t "kr-invex-migrator:${tag}" "$source_dir/apps/invex"
docker_run build --build-arg "NEXT_PUBLIC_INVEX_TURNSTILE_SITE_KEY=${turnstile_site_key}" -f "$source_dir/apps/invex/Dockerfile" -t "kr-invex:${tag}" "$source_dir/apps/invex"
if [[ -f "$compose_dir/legacy-import.env" ]]; then
  if [[ "$(stat -c '%a' "$compose_dir/legacy-import.env")" != "600" ]] || ! grep -Eq '^SOURCE_DATABASE_URL=.+$' "$compose_dir/legacy-import.env"; then
    echo "legacy-import.env debe tener modo 600 y SOURCE_DATABASE_URL configurado." >&2
    exit 2
  fi
  if [[ ! -f "$source_dir/apps/invex/prisma/bootstrap/migrate-legacy-invex.mjs" ]]; then
    echo "La revisión no contiene el importador Invex configurado en legacy-import.env." >&2
    exit 2
  fi
fi
docker_run run --rm --network kr-net --env-file "$compose_dir/migration.env" "kr-invex-migrator:${tag}"
if [[ -f "$compose_dir/legacy-import.env" ]]; then
  docker_run run --rm --network kr-net --env-file "$compose_dir/migration.env" --env-file "$compose_dir/legacy-import.env" "kr-invex-migrator:${tag}" node prisma/bootstrap/migrate-legacy-invex.mjs
  rm -f "$compose_dir/legacy-import.env"
fi

if ! TAG="$tag" docker_run compose -f "$compose_file" up -d --no-deps invex; then
  echo "No inició Invex con la etiqueta ${tag}." >&2
  restore_compose
  if [[ -n "$previous_tag" ]]; then
    echo "Restaurando kr-invex:${previous_tag}." >&2
    TAG="$previous_tag" docker_run compose -f "$compose_file" up -d --no-deps invex
  fi
  exit 1
fi

healthy=0
for attempt in $(seq 1 18); do
  container_id="$(TAG="$tag" docker_run compose -f "$compose_file" ps -q invex)"
  if [[ -n "$container_id" ]] && docker_run exec "$container_id" node -e 'fetch("http://127.0.0.1:3000/api/health", { redirect: "manual" }).then((r) => process.exit(r.status === 200 ? 0 : 1)).catch(() => process.exit(1))'; then
    healthy=1
    break
  fi
  sleep 5
done

if [[ "$healthy" -eq 1 ]]; then
  restore_needed=0
  echo "Invex quedó activo con kr-invex:${tag}."
  exit 0
fi

echo "Falló el health check de Invex con kr-invex:${tag}." >&2
restore_compose
if [[ -n "$previous_tag" ]]; then
  echo "Restaurando kr-invex:${previous_tag}." >&2
  TAG="$previous_tag" docker_run compose -f "$compose_file" up -d --no-deps invex
  echo "Rollback etiquetado completado; verifica /login y los logs del servicio." >&2
else
  echo "No hay una etiqueta anterior en ejecución para rollback." >&2
fi
exit 1
REMOTE
