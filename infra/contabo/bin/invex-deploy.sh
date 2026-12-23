#!/usr/bin/env bash
# Despliegue independiente de Invex. No despliega ni recrea KR POS.
# Uso:
#   INVEX_SOURCE_DIR=/ruta/al/repo-invex INVEX_DEPLOY_TARGET=usuario@servidor \
#     INVEX_REF=main ./invex-deploy.sh
set -euo pipefail

source_dir="${INVEX_SOURCE_DIR:?Define INVEX_SOURCE_DIR con el repositorio de Invex}"
target="${INVEX_DEPLOY_TARGET:?Define INVEX_DEPLOY_TARGET como usuario@servidor}"
ref="${INVEX_REF:-main}"
script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
compose_source="${script_dir}/../invex/compose.yml"

if [[ ! -d "$source_dir" ]]; then
  echo "No existe INVEX_SOURCE_DIR: $source_dir" >&2
  exit 2
fi
if [[ ! -f "${source_dir}/Dockerfile" ]]; then
  echo "El repositorio de Invex debe tener Dockerfile en su raíz." >&2
  exit 2
fi

commit="$(git -C "$source_dir" rev-parse --verify "${ref}^{commit}")"
tag="${commit:0:12}"
if [[ ! "$tag" =~ ^[a-f0-9]{12}$ ]]; then
  echo "No se pudo derivar una etiqueta segura de la revisión." >&2
  exit 2
fi

bundle="$(mktemp "${TMPDIR:-/tmp}/kr-invex-deploy.XXXXXX")"
trap 'rm -f "$bundle"' EXIT
git -C "$source_dir" archive --format=tar "$commit" | gzip > "$bundle"

scp "$bundle" "$target:/tmp/kr-invex-${tag}.tar.gz"
scp "$compose_source" "$target:/tmp/kr-invex-compose-${tag}.yml"

ssh "$target" "TAG='${tag}' bash -s" <<'REMOTE'
set -euo pipefail
tag="$TAG"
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

mkdir -p "$compose_dir"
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
trap 'rm -rf "$source_dir" "/tmp/kr-invex-${tag}.tar.gz" "/tmp/kr-invex-compose-${tag}.yml"' EXIT
tar -xzf "/tmp/kr-invex-${tag}.tar.gz" -C "$source_dir"
docker_run build -t "kr-invex:${tag}" "$source_dir"

if ! TAG="$tag" docker_run compose -f "$compose_file" up -d --no-deps invex; then
  echo "No inició Invex con la etiqueta ${tag}." >&2
  if [[ -n "$previous_tag" ]]; then
    echo "Restaurando kr-invex:${previous_tag}." >&2
    TAG="$previous_tag" docker_run compose -f "$compose_file" up -d --no-deps invex
  fi
  exit 1
fi

healthy=0
for attempt in $(seq 1 18); do
  container_id="$(TAG="$tag" docker_run compose -f "$compose_file" ps -q invex)"
  if [[ -n "$container_id" ]] && docker_run exec "$container_id" node -e 'fetch("http://127.0.0.1:3000/login", { redirect: "manual" }).then((r) => process.exit(r.status >= 200 && r.status < 400 ? 0 : 1)).catch(() => process.exit(1))'; then
    healthy=1
    break
  fi
  sleep 5
done

if [[ "$healthy" -eq 1 ]]; then
  echo "Invex quedó activo con kr-invex:${tag}."
  exit 0
fi

echo "Falló el health check de Invex con kr-invex:${tag}." >&2
if [[ -n "$previous_tag" ]]; then
  echo "Restaurando kr-invex:${previous_tag}." >&2
  TAG="$previous_tag" docker_run compose -f "$compose_file" up -d --no-deps invex
  echo "Rollback etiquetado completado; verifica /login y los logs del servicio." >&2
else
  echo "No hay una etiqueta anterior en ejecución para rollback." >&2
fi
exit 1
REMOTE
