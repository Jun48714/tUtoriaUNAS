#!/usr/bin/env bash
# run-tests.sh — pruebas sintéticas de deploy/backups (tutoria-backup).
#
# No toca producción, ni Docker real, ni Google Drive, ni la base de datos:
# usa un directorio temporal por ejecución, repositorios restic locales desechables,
# un DOCKER_BIN falso y stubs de rclone/restic. Ver tests/README.md.
#
# Uso: bash deploy/backups/tests/run-tests.sh [-k PATRÓN]... [--list] [--keep] [--skip-shellcheck]
# Códigos: 0 todo OK; 1 alguna prueba falló; 2 error de entorno/requisitos.
set -uo pipefail
umask 077

TESTS_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
BACKUP_DIR=$(cd -- "$TESTS_DIR/.." && pwd -P)
REPO_ROOT=$(cd -- "$BACKUP_DIR/../.." && pwd -P)
FIXTURES_DIR="$TESTS_DIR/fixtures"
STUBS_DIR="$TESTS_DIR/stubs"

KEEP_TMP=${KEEP_TMP:-0}
LIST_ONLY=0
SKIP_SHELLCHECK=0
declare -a FILTERS=()

usage() {
  cat <<'EOF'
Uso: run-tests.sh [-k PATRÓN]... [--list] [--keep] [--skip-shellcheck]

  -k, --filter PATRÓN   ejecuta solo las pruebas cuyo nombre coincide (regex básica)
      --list            lista las pruebas y sale
      --keep            conserva el directorio temporal (o KEEP_TMP=1)
      --skip-shellcheck omite la prueba de shellcheck
  -h, --help            esta ayuda

Variables: RESTIC_BIN (restic 0.20.0 real), SHELLCHECK (binario shellcheck),
TMPDIR (directorio para el temp root), KEEP_TMP=1, REQUIRE_SHELLCHECK=1.
EOF
}

while (( $# > 0 )); do
  case $1 in
    -k|--filter)
      if (( $# < 2 )); then printf 'ERROR: %s requiere un patrón\n' "$1" >&2; exit 2; fi
      FILTERS+=("$2"); shift 2 ;;
    --filter=*) FILTERS+=("${1#--filter=}"); shift ;;
    --list) LIST_ONLY=1; shift ;;
    --keep) KEEP_TMP=1; shift ;;
    --skip-shellcheck) SKIP_SHELLCHECK=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) printf 'ERROR: opción desconocida: %s\n' "$1" >&2; usage >&2; exit 2 ;;
  esac
done

# ---------------------------------------------------------------------------
# Requisitos
# ---------------------------------------------------------------------------
declare -a MISSING=()
for _tool in bash jq flock stat sha256sum tar gzip df mktemp timeout setsid sed awk grep find date cp mv rm mkdir touch chmod sort head tail tr wc dd seq sleep kill; do
  if ! command -v "$_tool" >/dev/null 2>&1; then MISSING+=("$_tool"); fi
done
if (( ${#MISSING[@]} > 0 )); then
  printf 'ERROR: faltan requisitos para ejecutar las pruebas: %s\n' "${MISSING[*]}" >&2
  printf 'Instálelos o defina PATH/RESTIC_BIN según tests/README.md.\n' >&2
  exit 2
fi

resolve_restic() {
  local c
  for c in "${RESTIC_BIN:-}" "$(command -v restic 2>/dev/null || true)" "${HOME:-}/.local/bin/restic" "$REPO_ROOT/.tmp/restic-linux"; do
    if [[ -n $c && -x $c ]]; then printf '%s' "$c"; return 0; fi
  done
  return 1
}
RESTIC_REAL=$(resolve_restic) || {
  printf 'ERROR: no se encontró restic 0.20.0. Defina RESTIC_BIN=/ruta/a/restic (ver tests/README.md).\n' >&2
  exit 2
}
RESTIC_VERSION_LINE=$("$RESTIC_REAL" version 2>/dev/null | head -n 1 || true)
JQ_BIN=$(command -v jq)

resolve_shellcheck() {
  local c
  for c in "${SHELLCHECK:-}" "$(command -v shellcheck 2>/dev/null || true)" "${HOME:-}/backup-test-tools/shellcheck"; do
    if [[ -n $c && -x $c ]]; then printf '%s' "$c"; return 0; fi
  done
  return 1
}
SHELLCHECK_BIN=$(resolve_shellcheck || true)

APP_BIN="$BACKUP_DIR/bin"
for _f in tutoria-backup lib.sh counts.sql; do
  if [[ ! -f "$APP_BIN/$_f" ]]; then
    printf 'ERROR: falta deploy/backups/bin/%s; no se pueden ejecutar las pruebas.\n' "$_f" >&2
    exit 2
  fi
done
for _f in docker restic-wrapper rclone rclone-noop; do
  if [[ ! -f "$STUBS_DIR/$_f" ]]; then
    printf 'ERROR: falta el stub deploy/backups/tests/stubs/%s.\n' "$_f" >&2
    exit 2
  fi
done

# ---------------------------------------------------------------------------
# Temp root y limpieza
# ---------------------------------------------------------------------------
TMP_ROOT=$(mktemp -d "${TMPDIR:-/tmp}/tutoria-backup-tests.XXXXXX") || { printf 'ERROR: no se pudo crear el directorio temporal\n' >&2; exit 2; }
declare -a BG_PIDS=()
cleanup() {
  local p
  for p in "${BG_PIDS[@]}"; do
    [[ -n $p ]] || continue
    kill -TERM -- "-$p" 2>/dev/null || kill -TERM "$p" 2>/dev/null || true
  done
  if [[ $KEEP_TMP == 1 ]]; then
    printf '\nDirectorio temporal conservado: %s\n' "$TMP_ROOT"
  else
    rm -rf -- "$TMP_ROOT" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

# Copia congelada de los scripts bajo prueba (se ejecuta la copia, no el repo).
APP_FROZEN="$TMP_ROOT/app/bin"
mkdir -p -- "$APP_FROZEN"
cp -R -- "$APP_BIN/." "$APP_FROZEN/"
chmod 755 -- "$APP_FROZEN/tutoria-backup" 2>/dev/null || true
[[ -f $APP_FROZEN/tutoria-restore-test ]] && chmod 755 -- "$APP_FROZEN/tutoria-restore-test" 2>/dev/null || true

export TB_TEST_FIXTURES="$FIXTURES_DIR"
export TB_TEST_RESTIC_REAL="$RESTIC_REAL"
unset TB_TEST_RESTIC_FAIL_ON TB_TEST_RCLONE_MODE TB_TEST_DOCKER_SLEEP_ON TB_TEST_DOCKER_SLEEP_SECONDS TB_TEST_DOCKER_MARKER TB_TEST_DOCKER_PIDFILE TB_TEST_DOCKER_FAIL_ON TB_TEST_DOCKER_SLEEP_SECONDS 2>/dev/null || true
unset RESTIC_REPOSITORY RESTIC_PASSWORD RESTIC_PASSWORD_FILE RESTIC_FROM_PASSWORD_FILE RESTIC_FROM_REPOSITORY RESTIC_CACHE_DIR RCLONE_CONFIG RCLONE_BWLIMIT TUTORIA_BACKUP_CONFIG XDG_CONFIG_HOME 2>/dev/null || true

# ---------------------------------------------------------------------------
# Utilidades de prueba
# ---------------------------------------------------------------------------
CURRENT_TEST=""
CURRENT_FAILS=0
CURRENT_CHECKS=0
SANDBOX=""
RUN_RC=""
RUN_OUT=""
RUN_ERR=""
RUN_SEQ=0
declare -a PASSED_NAMES=() FAILED_NAMES=() SKIPPED_NAMES=()

_test_fail() {
  CURRENT_FAILS=$((CURRENT_FAILS + 1))
  printf '  ✗ [%s] %s\n' "$CURRENT_TEST" "$1"
}

assert_eq() {
  local actual=$1 expected=$2 msg=$3
  CURRENT_CHECKS=$((CURRENT_CHECKS + 1))
  if [[ $actual == "$expected" ]]; then return 0; fi
  _test_fail "$msg (esperado: '$expected'; obtenido: '$actual')"
  return 1
}

assert_ne() {
  local actual=$1 unexpected=$2 msg=$3
  CURRENT_CHECKS=$((CURRENT_CHECKS + 1))
  if [[ $actual != "$unexpected" ]]; then return 0; fi
  _test_fail "$msg (no debía ser '$unexpected')"
  return 1
}

assert_contains() {
  local haystack=$1 needle=$2 msg=$3
  CURRENT_CHECKS=$((CURRENT_CHECKS + 1))
  if [[ $haystack == *"$needle"* ]]; then return 0; fi
  _test_fail "$msg (no se encontró '$needle')"
  return 1
}

assert_not_contains() {
  local haystack=$1 needle=$2 msg=$3
  CURRENT_CHECKS=$((CURRENT_CHECKS + 1))
  if [[ $haystack != *"$needle"* ]]; then return 0; fi
  _test_fail "$msg (no debía contener '$needle')"
  return 1
}

assert_file_exists() {
  local path=$1 msg=$2
  CURRENT_CHECKS=$((CURRENT_CHECKS + 1))
  if [[ -e $path ]]; then return 0; fi
  _test_fail "$msg (no existe $path)"
  return 1
}

assert_file_absent() {
  local path=$1 msg=$2
  CURRENT_CHECKS=$((CURRENT_CHECKS + 1))
  if [[ ! -e $path ]]; then return 0; fi
  _test_fail "$msg (no debía existir $path)"
  return 1
}

_show_run_output() {
  local f
  for f in "${RUN_OUT:-}" "${RUN_ERR:-}"; do
    [[ -n $f && -s $f ]] || continue
    printf '    --- %s (últimas 12 líneas) ---\n' "${f##*/}"
    tail -n 12 -- "$f" | sed 's/^/    /'
  done
  if [[ -n ${SANDBOX:-} && -s $SANDBOX/logs/restic.log ]]; then
    printf '    --- restic.log (últimas 4 líneas) ---\n'
    tail -n 4 -- "$SANDBOX/logs/restic.log" | sed 's/^/    /'
  fi
}

assert_rc() {
  local expected=$1 msg=$2
  CURRENT_CHECKS=$((CURRENT_CHECKS + 1))
  if [[ ${RUN_RC:-} == "$expected" ]]; then return 0; fi
  _test_fail "$msg (esperado rc=$expected; obtenido rc=${RUN_RC:-?})"
  _show_run_output
  return 1
}

assert_rc_in() {
  local allowed=$1 msg=$2 rc=${RUN_RC:-}
  CURRENT_CHECKS=$((CURRENT_CHECKS + 1))
  case " $allowed " in
    *" $rc "*) return 0 ;;
  esac
  _test_fail "$msg (esperado rc en [$allowed]; obtenido rc=${rc:-?})"
  _show_run_output
  return 1
}

# Crea un sandbox aislado en $TMP_ROOT/<name> y deja SANDBOX apuntando a él.
new_sandbox() {
  local name=$1 dir
  dir="$TMP_ROOT/$name"
  mkdir -p -- "$dir"/{home,state,logs,secrets,tmp,stubs,rclone-auth,rclone-noop,config,bin}
  SANDBOX=$dir
  cp -R -- "$FIXTURES_DIR/project" "$dir/project"
  cp -R -- "$APP_FROZEN/." "$dir/bin/"
  cp -- "$STUBS_DIR/docker" "$dir/stubs/docker"
  cp -- "$STUBS_DIR/rclone" "$dir/rclone-auth/rclone"
  cp -- "$STUBS_DIR/rclone-noop" "$dir/rclone-noop/rclone"
  cp -- "$STUBS_DIR/restic-wrapper" "$dir/bin/restic"
  chmod 755 -- "$dir/stubs/docker" "$dir/rclone-auth/rclone" "$dir/rclone-noop/rclone" "$dir/bin/restic" "$dir/bin/tutoria-backup" 2>/dev/null || true
  [[ -f $dir/bin/tutoria-restore-test ]] && chmod 755 -- "$dir/bin/tutoria-restore-test" 2>/dev/null || true
  printf 'frase-de-prueba-sintetica-restic-%s\n' "$name" > "$dir/secrets/restic-password"
  chmod 600 -- "$dir/secrets/restic-password"
  printf '[gdrive]\ntype = drive\n' > "$dir/rclone.conf"
  chmod 600 -- "$dir/rclone.conf"
  : > "$dir/logs/docker.log"
  : > "$dir/logs/restic.log"
  : > "$dir/logs/rclone.log"
  write_config
}

# Inicializa el repo local del sandbox (en producción lo hace install.sh).
init_local_repo() {
  RESTIC_PASSWORD_FILE="$SANDBOX/secrets/restic-password" "$RESTIC_REAL" -r "$SANDBOX/local-repo" init >"$SANDBOX/logs/init-local.out" 2>&1 \
    || { printf 'ERROR: no se pudo inicializar el repo local de prueba\n' >&2; cat "$SANDBOX/logs/init-local.out" >&2; return 1; }
}

init_remote_repo() {
  RESTIC_PASSWORD_FILE="$SANDBOX/secrets/restic-password" RESTIC_FROM_PASSWORD_FILE="$SANDBOX/secrets/restic-password" TZ=UTC \
    "$RESTIC_REAL" -r "$SANDBOX/remote-repo" init --copy-chunker-params --from-repo "$SANDBOX/local-repo" >"$SANDBOX/logs/init-remote.out" 2>&1 \
    || { printf 'ERROR: no se pudo inicializar el repo remoto de prueba\n' >&2; cat "$SANDBOX/logs/init-remote.out" >&2; return 1; }
}

# Genera config/backup.env con los valores por defecto del sandbox y overrides KEY=VALUE.
write_config() {
  local s=$SANDBOX f kv k
  local -A ov=()
  local -a keys=(PROJECT_DIR COMPOSE_FILE ENV_FILE DB_NAME DB_USER KEYS_VOLUME CADDY_DATA_VOLUME VOLUME_HELPER_IMAGE LOCAL_REPO REMOTE_REPO REMOTE_REPORTS RCLONE_CONFIG RCLONE_REMOTE RESTIC_BIN RCLONE_BIN DOCKER_BIN RESTIC_PASSWORD_FILE STATE_DIR MIN_FREE_MB MIN_FREE_MULTIPLIER MIN_FREE_MARGIN_MB RETENTION_LOCAL_DAILY RETENTION_REMOTE_DAILY RETENTION_REMOTE_WEEKLY RETENTION_REMOTE_MONTHLY UPLOAD_LIMIT SYNC_RETRIES RETRY_DELAY_SECONDS CHECK_READ_DATA_SUBSET LOG_MAX_BYTES LOG_KEEP)
  local -A def=(
    [PROJECT_DIR]="$s/project"
    [COMPOSE_FILE]="$s/project/docker-compose.yml"
    [ENV_FILE]="$s/project/.env"
    [DB_NAME]="tutoria_unas"
    [DB_USER]="tutoria_app"
    [KEYS_VOLUME]="tutoria_keys"
    [CADDY_DATA_VOLUME]="tutoria_caddy_data"
    [VOLUME_HELPER_IMAGE]="postgres:17-alpine"
    [LOCAL_REPO]="$s/local-repo"
    [REMOTE_REPO]="$s/remote-repo"
    [REMOTE_REPORTS]=""
    [RCLONE_CONFIG]="$s/rclone.conf"
    [RCLONE_REMOTE]=""
    [RESTIC_BIN]="$s/bin/restic"
    [RCLONE_BIN]="$s/rclone-noop/rclone"
    [DOCKER_BIN]="$s/stubs/docker"
    [RESTIC_PASSWORD_FILE]="$s/secrets/restic-password"
    [STATE_DIR]="$s/state"
    [MIN_FREE_MB]="1"
    [MIN_FREE_MULTIPLIER]="1"
    [MIN_FREE_MARGIN_MB]="0"
    [RETENTION_LOCAL_DAILY]="30"
    [RETENTION_REMOTE_DAILY]="30"
    [RETENTION_REMOTE_WEEKLY]="30"
    [RETENTION_REMOTE_MONTHLY]="30"
    [UPLOAD_LIMIT]=""
    [SYNC_RETRIES]="1"
    [RETRY_DELAY_SECONDS]="0"
    [CHECK_READ_DATA_SUBSET]=""
    [LOG_MAX_BYTES]="5242880"
    [LOG_KEEP]="5"
  )
  for kv in "$@"; do ov["${kv%%=*}"]="${kv#*=}"; done
  f="$s/config/backup.env"
  {
    printf '# backup.env sintético de pruebas (generado por run-tests.sh; no es producción)\n'
    for k in "${keys[@]}"; do
      if [[ -v ov[$k] ]]; then printf '%s=%s\n' "$k" "${ov[$k]}"; else printf '%s=%s\n' "$k" "${def[$k]}"; fi
    done
  } > "$f"
  chmod 600 -- "$f"
}

# Ejecuta la copia congelada de tutoria-backup dentro del sandbox con entorno aislado.
# Deja stdout/stderr en $RUN_OUT/$RUN_ERR y el código en RUN_RC.
run_ts() {
  local s=$SANDBOX
  RUN_SEQ=$((RUN_SEQ + 1))
  RUN_OUT="$s/logs/run-${RUN_SEQ}.out"
  RUN_ERR="$s/logs/run-${RUN_SEQ}.err"
  ( cd -- "$s" || exit 99
    HOME="$s/home" TMPDIR="$s/tmp" TZ=UTC TUTORIA_BACKUP_CONFIG="$s/config/backup.env" \
      TB_TEST_DOCKER_LOG="$s/logs/docker.log" TB_TEST_RCLONE_LOG="$s/logs/rclone.log" TB_TEST_RESTIC_LOG="$s/logs/restic.log" \
      "$s/bin/tutoria-backup" "$@" >"$RUN_OUT" 2>"$RUN_ERR" </dev/null
  )
  RUN_RC=$?
  return 0
}

# Ejecuta restic real contra un repo del sandbox (sin locks, para inspección/oráculo).
restic_direct() {
  local repo=$1; shift
  RESTIC_PASSWORD_FILE="$SANDBOX/secrets/restic-password" TZ=UTC "$RESTIC_REAL" -r "$repo" --no-lock "$@" 2>/dev/null
}

snapshot_ids() {
  local repo=$1
  if [[ ! -f $repo/config ]]; then return 0; fi
  restic_direct "$repo" snapshots --json | "$JQ_BIN" -r '.[].id' | sort
}

snapshot_count() {
  local ids
  ids=$(snapshot_ids "$1")
  if [[ -z $ids ]]; then printf '0'; else printf '%s\n' "$ids" | grep -c .; fi
}

# IDs que restic conservaría con la política indicada (oráculo independiente del script).
oracle_keep_ids() {
  local repo=$1; shift
  restic_direct "$repo" forget --dry-run --json --group-by host --tag tutoria "$@" | "$JQ_BIN" -r '.[].keep[].id' | sort
}

data_file_count() {
  local repo=$1
  if [[ ! -d $repo/data ]]; then printf '0'; return 0; fi
  find "$repo/data" -type f | wc -l | tr -d ' '
}

tmp_entries() {
  local dir=$SANDBOX/state/tmp
  if [[ ! -d $dir ]]; then return 0; fi
  find "$dir" -mindepth 1 -maxdepth 1 -printf '%f\n' 2>/dev/null | sort | tr '\n' ' ' | sed 's/ *$//'
}

wait_for_path() {
  local path=$1 tries=${2:-200} i
  for (( i = 0; i < tries; i++ )); do
    if [[ -e $path ]]; then return 0; fi
    sleep 0.05
  done
  return 1
}

# Registro de pruebas: nombre|función
declare -a TEST_SPECS=(
  '01-config-invalida|test_01_config_invalida'
  '02-lock-concurrente|test_02_lock_concurrente'
  '03-disco-insuficiente|test_03_disco_insuficiente'
  '04-red-pending-sync|test_04_red_pending_sync'
  '05-auth-invalida|test_05_auth_invalida'
  '06-backup-corrupto|test_06_backup_corrupto'
  '07-sigterm|test_07_sigterm'
  '08-retencion-fallo|test_08_retencion_fallo'
  '09-retencion-time-dryrun|test_09_retencion_time_dryrun'
  '10-shellcheck|test_10_shellcheck'
)

# ---------------------------------------------------------------------------
# Casos de prueba
# ---------------------------------------------------------------------------

test_01_config_invalida() {
  new_sandbox "01-config-invalida"
  local s=$SANDBOX cfg="$SANDBOX/config/backup.env" marker="$SANDBOX/pwned_marker"

  # (a) clave desconocida (fuera de la lista blanca)
  write_config
  printf 'CLAVE_DESCONOCIDA=1\n' >> "$cfg"
  run_ts run
  assert_rc 2 "clave desconocida: run debe salir con 2" || return 1
  assert_contains "$(cat "$RUN_ERR")" "clave desconocida" "clave desconocida: mensaje claro en stderr"
  assert_contains "$(cat "$RUN_ERR")" "CLAVE_DESCONOCIDA" "clave desconocida: el mensaje nombra la clave"
  assert_file_absent "$s/local-repo/config" "clave desconocida: no debe crear repo local"
  assert_file_absent "$s/state/backup.log" "clave desconocida: no debe iniciar el log de ejecución"

  # (b) ruta relativa
  write_config "PROJECT_DIR=proyecto/relativo"
  run_ts run
  assert_rc 2 "ruta relativa: run debe salir con 2" || return 1
  assert_contains "$(cat "$RUN_ERR")" "PROJECT_DIR debe ser una ruta absoluta" "ruta relativa: mensaje claro"

  # (c) valor inseguro: intento de inyección que nunca debe ejecutarse
  write_config "LOCAL_REPO=$s/repo;touch $marker"
  run_ts run
  assert_rc 2 "valor inseguro: run debe salir con 2" || return 1
  assert_contains "$(cat "$RUN_ERR")" "caracteres inseguros" "valor inseguro: mensaje de valor no permitido"
  assert_file_absent "$marker" "valor inseguro: el valor no debe ejecutarse como shell"
  write_config "PROJECT_DIR=/tmp/\$(id)"
  run_ts run
  assert_rc 2 "sustitución de comandos: run debe salir con 2" || return 1
  assert_file_absent "$marker" "sustitución de comandos: sin efectos laterales"

  # (d) valor numérico inválido
  write_config "MIN_FREE_MB=abc"
  run_ts run
  assert_rc 2 "MIN_FREE_MB no numérico: run debe salir con 2" || return 1
  assert_contains "$(cat "$RUN_ERR")" "MIN_FREE_MB" "numérico inválido: el mensaje nombra la clave"

  # (e) archivo de configuración ausente
  rm -f -- "$cfg"
  run_ts run
  assert_rc 2 "config ausente: run debe salir con 2" || return 1
  assert_contains "$(cat "$RUN_ERR")" "no existe el archivo de configuración" "config ausente: mensaje claro"

  assert_eq "$(snapshot_count "$s/local-repo")" 0 "config inválida: no debe haber snapshots locales"
  assert_eq "$(snapshot_count "$s/remote-repo")" 0 "config inválida: no debe haber snapshots remotos"
  assert_eq "$(tmp_entries)" "" "config inválida: no debe quedar nada en STATE_DIR/tmp"
  return 0
}

test_02_lock_concurrente() {
  new_sandbox "02-lock-concurrente"
  local s=$SANDBOX rc_run rc_sync rc_prune err_run
  mkdir -p -- "$s/state"
  exec 9>"$s/state/tutoria-backup.lock"
  flock -x 9
  run_ts run
  rc_run=$RUN_RC
  err_run=$RUN_ERR
  run_ts sync
  rc_sync=$RUN_RC
  run_ts prune --dry-run
  rc_prune=$RUN_RC
  flock -u 9
  exec 9>&-
  RUN_RC=$rc_run
  RUN_ERR=$err_run
  RUN_OUT=""
  assert_eq "$rc_run" 3 "run con LOCK_FILE ocupado debe salir con 3" || return 1
  assert_contains "$(cat "$err_run")" "lock_busy" "lock ocupado: run registra lock_busy"
  assert_eq "$rc_sync" 3 "sync con LOCK_FILE ocupado debe salir con 3"
  assert_eq "$rc_prune" 3 "prune --dry-run con LOCK_FILE ocupado debe salir con 3"
  assert_eq "$(snapshot_count "$s/local-repo")" 0 "lock ocupado: no debe crear snapshot"
  assert_file_absent "$s/local-repo/config" "lock ocupado: no debe inicializar nada en LOCAL_REPO"
  assert_eq "$(tmp_entries)" "" "lock ocupado: no debe dejar temporales en STATE_DIR/tmp"
  assert_not_contains "$(cat "$s/logs/docker.log")" "pg_dump" "lock ocupado: no debe invocar docker/pg_dump"
  return 0
}

test_03_disco_insuficiente() {
  new_sandbox "03-disco-insuficiente"
  local s=$SANDBOX
  write_config "MIN_FREE_MB=999999999999"
  run_ts run
  assert_rc 4 "MIN_FREE_MB enorme: run debe salir con 4" || return 1
  assert_contains "$(cat "$RUN_ERR")" "espacio libre insuficiente" "disco: mensaje claro"
  assert_eq "$(snapshot_count "$s/local-repo")" 0 "disco insuficiente: no debe haber snapshot local"
  assert_file_absent "$s/remote-repo/config" "disco insuficiente: no debe haber repo remoto"
  assert_not_contains "$(cat "$s/logs/docker.log")" "pg_dump" "disco insuficiente: no debe llegar a pg_dump"
  assert_eq "$(tmp_entries)" "" "disco insuficiente: sin staging/temporales"
  assert_eq "$(jq -r '.result' "$s/state/status.json")" "FAIL" "disco insuficiente: status.json FAIL"
  assert_eq "$(jq -r '.error.code' "$s/state/status.json")" "4" "disco insuficiente: status.json error.code=4"
  assert_eq "$(jq -r '.error.phase' "$s/state/status.json")" "disk" "disco insuficiente: status.json phase=disk"
  return 0
}

test_04_red_pending_sync() {
  new_sandbox "04-red-pending-sync"
  init_local_repo || return 1
  local s=$SANDBOX pending="$SANDBOX/state/pending.json" status="$SANDBOX/state/status.json" rc_prune init_rc
  # REMOTE_REPO apunta a una ruta absoluta inexistente: remoto inalcanzable, sin red real.
  run_ts run
  assert_rc 7 "remoto inalcanzable: run debe salir con 7" || return 1
  assert_contains "$(cat "$RUN_ERR")" "copy_failed" "red: run registra copy_failed"
  assert_eq "$(snapshot_count "$s/local-repo")" 1 "red: el snapshot local debe quedar guardado"
  assert_eq "$(snapshot_count "$s/remote-repo")" 0 "red: no debe haber snapshot remoto"
  assert_file_exists "$pending" "red: PENDING_FILE debe existir"
  assert_eq "$(jq -r '.snapshot_id' "$pending")" "$(snapshot_ids "$s/local-repo")" "red: pending apunta al snapshot local"
  assert_not_contains "$(cat "$s/logs/restic.log")" " forget " "red: run no debe ejecutar forget si falló la copia"
  assert_eq "$(jq -r '.result' "$status")" "FAIL" "red: status.json FAIL"
  assert_eq "$(jq -r '.pending' "$status")" "true" "red: status.json pending=true"
  assert_eq "$(jq -r '.error.code' "$status")" "7" "red: status.json error.code=7"

  # Con pending, prune real no debe borrar ni llamar a forget.
  : > "$s/logs/restic.log"
  run_ts prune
  rc_prune=$RUN_RC
  RUN_RC=$rc_prune
  assert_rc 10 "red: prune con pending debe salir con 10" || return 1
  assert_not_contains "$(cat "$s/logs/restic.log")" " forget " "red: prune con pending no debe ejecutar forget"
  assert_eq "$(snapshot_count "$s/local-repo")" 1 "red: prune con pending no debe borrar snapshots"

  # Inicializar el remoto de prueba (mismo password/chunker) y reintentar con sync.
  init_rc=0
  RESTIC_PASSWORD_FILE="$s/secrets/restic-password" RESTIC_FROM_PASSWORD_FILE="$s/secrets/restic-password" TZ=UTC \
    "$RESTIC_REAL" -r "$s/remote-repo" init --copy-chunker-params --from-repo "$s/local-repo" > "$s/logs/init-remote.out" 2>&1 || init_rc=$?
  RUN_OUT="$s/logs/init-remote.out"
  RUN_ERR="$s/logs/init-remote.out"
  RUN_RC=$init_rc
  assert_rc 0 "red: init del repo remoto de prueba debe funcionar" || return 1
  : > "$s/logs/restic.log"
  run_ts sync
  assert_rc 0 "red: sync con remoto disponible debe salir con 0" || return 1
  assert_file_absent "$pending" "red: sync debe eliminar PENDING_FILE"
  assert_eq "$(snapshot_count "$s/remote-repo")" 1 "red: el remoto debe tener 1 snapshot tras sync"
  assert_eq "$(restic_direct "$s/remote-repo" snapshots --json | jq -r '.[0].original')" "$(snapshot_ids "$s/local-repo")" "red: el snapshot remoto debe provenir del snapshot local (.original)"
  assert_contains "$(cat "$s/logs/restic.log")" " copy " "red: sync debe ejecutar restic copy"
  assert_contains "$(cat "$s/logs/restic.log")" " forget " "red: sync aplica retención remota tras copiar"
  assert_eq "$(jq -r '.result' "$status")" "OK" "red: status.json OK tras sync"
  assert_eq "$(jq -r '.pending' "$status")" "false" "red: status.json pending=false tras sync"
  assert_eq "$(jq -r '.snapshot_id' "$status")" "$(snapshot_ids "$s/local-repo")" "red: status.json apunta al snapshot sincronizado"
  return 0
}

test_05_auth_invalida() {
  new_sandbox "05-auth-invalida"
  init_local_repo || return 1
  local s=$SANDBOX status="$SANDBOX/state/status.json" pending="$SANDBOX/state/pending.json" rc_run rc_sync err_run
  write_config "RCLONE_BIN=$s/rclone-auth/rclone" "REMOTE_REPO=rclone:gdrive:UNAS-TUTORIA-BACKUPS/testing/restic" "RCLONE_REMOTE="
  export TB_TEST_RCLONE_MODE=auth
  run_ts run
  rc_run=$RUN_RC
  err_run=$RUN_ERR
  run_ts sync
  rc_sync=$RUN_RC
  unset TB_TEST_RCLONE_MODE
  RUN_RC=$rc_run
  RUN_ERR=$err_run
  RUN_OUT=""
  assert_eq "$rc_run" 8 "token inválido: run debe salir con 8 (auth)" || { _show_run_output; return 1; }
  assert_contains "$(cat "$err_run")" "invalid_grant" "token inválido: el error debe reflejar invalid_grant"
  assert_eq "$(snapshot_count "$s/local-repo")" 1 "token inválido: el snapshot local debe conservarse"
  assert_file_exists "$pending" "token inválido: PENDING_FILE debe existir"
  assert_not_contains "$(cat "$s/logs/restic.log")" " forget " "token inválido: run no debe ejecutar forget"
  assert_eq "$(jq -r '.result' "$status")" "FAIL" "token inválido: status.json FAIL"
  assert_eq "$(jq -r '.error.code' "$status")" "8" "token inválido: status.json error.code=8"
  assert_eq "$(jq -r '.pending' "$status")" "true" "token inválido: status.json pending=true"
  assert_contains "$(cat "$s/logs/rclone.log")" "serve restic" "token inválido: restic debe invocar al rclone falso"
  assert_eq "$rc_sync" 8 "token inválido: sync debe salir con 8"
  assert_file_exists "$pending" "token inválido: sync no debe borrar PENDING_FILE"
  assert_eq "$(snapshot_count "$s/local-repo")" 1 "token inválido: sync no debe crear ni borrar snapshots locales"
  return 0
}

test_06_backup_corrupto() {
  new_sandbox "06-backup-corrupto"
  init_local_repo || return 1
  init_remote_repo || return 1
  local s=$SANDBOX pack rc_prune
  run_ts run
  assert_rc 0 "corrupto: run inicial debe salir con 0" || return 1
  assert_eq "$(snapshot_count "$s/local-repo")" 1 "corrupto: 1 snapshot local antes de corromper"
  assert_eq "$(snapshot_count "$s/remote-repo")" 1 "corrupto: 1 snapshot remoto antes de corromper"
  run_ts check --read-data
  assert_rc 0 "corrupto: check --read-data debe pasar antes de corromper" || return 1

  # Alterar 1 byte de un pack del repo LOCAL (el remoto queda intacto).
  pack=$(find "$s/local-repo/data" -type f | head -n 1)
  CURRENT_CHECKS=$((CURRENT_CHECKS + 1))
  if [[ -z $pack ]]; then _test_fail "corrupto: no se encontró ningún pack en LOCAL_REPO/data"; return 1; fi
  chmod u+w -- "$pack" 2>/dev/null || true
  printf '\377' | dd of="$pack" bs=1 seek=0 count=1 conv=notrunc status=none || { _test_fail "corrupto: no se pudo alterar $pack"; return 1; }
  chmod u-w -- "$pack" 2>/dev/null || true

  run_ts check --read-data
  assert_rc 9 "corrupto: check --read-data debe salir con 9" || return 1
  assert_contains "$(cat "$RUN_ERR")" "check_local" "corrupto: el error debe señalar la fase check_local"
  assert_contains "$(cat "$RUN_ERR")" "restic check local falló" "corrupto: mensaje de verificación fallida"

  # Un prune real con el repo local dañado debe fallar antes de cualquier forget.
  : > "$s/logs/restic.log"
  run_ts prune
  rc_prune=$RUN_RC
  RUN_RC=$rc_prune
  assert_rc_in "9 10" "corrupto: prune con el repo local dañado debe fallar (9/10) sin borrar" || return 1
  assert_not_contains "$(cat "$s/logs/restic.log")" " forget " "corrupto: prune no debe ejecutar forget si el check falla"
  assert_eq "$(snapshot_count "$s/local-repo")" 1 "corrupto: los snapshots locales no deben cambiar tras prune fallido"
  assert_eq "$(snapshot_count "$s/remote-repo")" 1 "corrupto: los snapshots remotos no deben cambiar tras prune fallido"
  return 0
}

test_07_sigterm() {
  new_sandbox "07-sigterm"
  local s=$SANDBOX marker="$SANDBOX/logs/pg_dump.started" pidfile="$SANDBOX/logs/docker.pid"
  local out="$SANDBOX/logs/term.out" err="$SANDBOX/logs/term.err"
  local bg_pid rc_t wait_ok=0 elapsed i t0 t1 pgid staging_before stub_pid
  # Se lanza en su propia sesión (setsid) para enviar TERM al grupo, como hace
  # systemd por defecto (KillMode=control-group): script + docker hijo.
  (
    cd -- "$s" || exit 99
    exec env HOME="$s/home" TMPDIR="$s/tmp" TZ=UTC TUTORIA_BACKUP_CONFIG="$s/config/backup.env" \
      TB_TEST_DOCKER_LOG="$s/logs/docker.log" TB_TEST_RCLONE_LOG="$s/logs/rclone.log" TB_TEST_RESTIC_LOG="$s/logs/restic.log" \
      TB_TEST_DOCKER_SLEEP_ON=pg_dump TB_TEST_DOCKER_SLEEP_SECONDS=60 TB_TEST_DOCKER_MARKER="$marker" TB_TEST_DOCKER_PIDFILE="$pidfile" \
      setsid "$s/bin/tutoria-backup" run >"$out" 2>"$err" </dev/null
  ) &
  bg_pid=$!
  BG_PIDS+=("$bg_pid")
  if ! wait_for_path "$marker" 300; then
    _test_fail "SIGTERM: el stub docker no llegó a iniciar pg_dump (marcador ausente)"
    kill -KILL -- "-$bg_pid" 2>/dev/null || true
    RUN_OUT=$out; RUN_ERR=$err
    _show_run_output
    return 1
  fi
  pgid=$(ps -o pgid= -p "$bg_pid" 2>/dev/null | tr -d ' ' || true)
  CURRENT_CHECKS=$((CURRENT_CHECKS + 1))
  if [[ $pgid != "$bg_pid" ]]; then
    _test_fail "SIGTERM: el proceso no quedó como líder de grupo (pgid='$pgid', pid='$bg_pid')"
  fi
  staging_before=$(find "$s/state/tmp" -mindepth 1 -maxdepth 1 -type d 2>/dev/null | wc -l | tr -d ' ')
  assert_ne "$staging_before" "0" "SIGTERM: debe haber staging/temporales antes de la señal"
  t0=$(date +%s)
  kill -TERM -- "-$bg_pid" 2>/dev/null || kill -TERM "$bg_pid" 2>/dev/null || true
  for (( i = 0; i < 200; i++ )); do
    if ! kill -0 "$bg_pid" 2>/dev/null; then wait_ok=1; break; fi
    sleep 0.05
  done
  if (( wait_ok == 0 )); then kill -KILL -- "-$bg_pid" 2>/dev/null || true; fi
  wait "$bg_pid" 2>/dev/null; rc_t=$?
  t1=$(date +%s); elapsed=$((t1 - t0))
  RUN_OUT=$out; RUN_ERR=$err; RUN_RC=$rc_t
  assert_eq "$wait_ok" 1 "SIGTERM: el proceso debe terminar tras la señal (sin esperar los 60 s del stub)" || return 1
  assert_eq "$rc_t" 143 "SIGTERM: run debe salir con 143 (128+TERM)" || return 1
  CURRENT_CHECKS=$((CURRENT_CHECKS + 1))
  if (( elapsed >= 15 )); then _test_fail "SIGTERM: tardó ${elapsed}s en terminar (¿señal no atendida?)"; fi
  assert_eq "$(snapshot_count "$s/local-repo")" 0 "SIGTERM: no debe quedar snapshot nuevo en LOCAL_REPO"
  assert_eq "$(snapshot_count "$s/remote-repo")" 0 "SIGTERM: no debe haber snapshot remoto"
  assert_file_absent "$s/local-repo/config" "SIGTERM: no debe haberse inicializado el repo local"
  assert_eq "$(tmp_entries)" "" "SIGTERM: STATE_DIR/tmp debe quedar sin staging/work"
  stub_pid=""
  if [[ -f $pidfile ]]; then stub_pid=$(cat "$pidfile"); fi
  CURRENT_CHECKS=$((CURRENT_CHECKS + 1))
  if [[ -n $stub_pid ]] && kill -0 "$stub_pid" 2>/dev/null; then
    _test_fail "SIGTERM: el stub docker (pid $stub_pid) sigue vivo tras la limpieza"
  fi
  assert_file_exists "$s/state/status.json" "SIGTERM: debe escribirse status.json del intento interrumpido"
  assert_eq "$(jq -r '.result' "$s/state/status.json")" "FAIL" "SIGTERM: status.json debe quedar FAIL"
  assert_eq "$(jq -r '.error.code' "$s/state/status.json")" "143" "SIGTERM: status.json error.code=143"
  assert_eq "$(jq -r '.error.phase' "$s/state/status.json")" "dump" "SIGTERM: status.json error.phase=dump"
  assert_contains "$(cat "$err")" "signal" "SIGTERM: el log debe registrar la señal"
  return 0
}

test_08_retencion_fallo() {
  new_sandbox "08-retencion-fallo"
  init_local_repo || return 1
  init_remote_repo || return 1
  local s=$SANDBOX status="$SANDBOX/state/status.json" d rc_prune rc_run before_local before_remote after_local after_remote id all_kept
  for d in 2026-11-01T18:00:00Z 2026-11-02T18:00:00Z 2026-11-03T18:00:00Z; do
    run_ts run --time "$d"
    assert_rc 0 "retención-fallo: siembra run --time $d debe salir con 0" || return 1
  done
  assert_eq "$(snapshot_count "$s/local-repo")" 3 "retención-fallo: 3 snapshots locales sembrados"
  assert_eq "$(snapshot_count "$s/remote-repo")" 3 "retención-fallo: 3 snapshots remotos sembrados"
  before_local=$(snapshot_ids "$s/local-repo")
  before_remote=$(snapshot_ids "$s/remote-repo")

  # (a) prune real con restic fallando en 'forget': rc 10 y nada borrado.
  : > "$s/logs/restic.log"
  export TB_TEST_RESTIC_FAIL_ON=forget
  run_ts prune
  rc_prune=$RUN_RC
  unset TB_TEST_RESTIC_FAIL_ON
  RUN_RC=$rc_prune
  assert_rc 10 "retención-fallo: prune con forget fallido debe salir con 10" || return 1
  assert_contains "$(cat "$s/logs/restic.log")" " forget " "retención-fallo: prune debe haber intentado forget"
  assert_eq "$(snapshot_ids "$s/local-repo")" "$before_local" "retención-fallo: prune fallido no debe alterar snapshots locales"
  assert_eq "$(snapshot_ids "$s/remote-repo")" "$before_remote" "retención-fallo: prune fallido no debe alterar snapshots remotos"

  # (b) run con restic fallando en 'forget': rc 10; el snapshot nuevo se crea y copia,
  #     pero ninguno de los existentes se borra.
  : > "$s/logs/restic.log"
  export TB_TEST_RESTIC_FAIL_ON=forget
  run_ts run --time 2026-11-04T18:00:00Z
  rc_run=$RUN_RC
  unset TB_TEST_RESTIC_FAIL_ON
  RUN_RC=$rc_run
  assert_rc 10 "retención-fallo: run con retención fallida debe salir con 10" || return 1
  assert_eq "$(snapshot_count "$s/local-repo")" 4 "retención-fallo: run conserva los 3 previos y el nuevo local"
  assert_eq "$(snapshot_count "$s/remote-repo")" 4 "retención-fallo: run conserva los 3 previos y el nuevo remoto"
  after_local=$(snapshot_ids "$s/local-repo")
  after_remote=$(snapshot_ids "$s/remote-repo")
  all_kept=1
  while IFS= read -r id; do
    [[ -n $id ]] || continue
    if [[ $after_local != *"$id"* ]]; then all_kept=0; fi
  done <<< "$before_local"
  while IFS= read -r id; do
    [[ -n $id ]] || continue
    if [[ $after_remote != *"$id"* ]]; then all_kept=0; fi
  done <<< "$before_remote"
  assert_eq "$all_kept" 1 "retención-fallo: ningún snapshot previo debe desaparecer (local y remoto)"
  assert_eq "$(jq -r '.result' "$status")" "FAIL" "retención-fallo: status.json FAIL"
  assert_eq "$(jq -r '.error.code' "$status")" "10" "retención-fallo: status.json error.code=10"
  return 0
}

test_09_retencion_time_dryrun() {
  new_sandbox "09-retencion-time-dryrun"
  init_local_repo || return 1
  init_remote_repo || return 1
  local s=$SANDBOX d out newest_id newest_time oldest_local_id before_local before_remote data_before_local data_before_remote keep_local keep_remote
  for d in 2026-09-10T18:00:00Z 2026-10-10T18:00:00Z 2026-11-01T18:00:00Z 2026-11-08T18:00:00Z 2026-11-15T18:00:00Z 2026-12-01T18:00:00Z 2026-12-10T18:00:00Z; do
    run_ts run --time "$d"
    assert_rc 0 "retención: siembra run --time $d debe salir con 0" || return 1
  done
  assert_eq "$(snapshot_count "$s/local-repo")" 7 "retención: 7 snapshots locales sembrados"
  assert_eq "$(snapshot_count "$s/remote-repo")" 7 "retención: 7 snapshots remotos sembrados"
  newest_id=$(restic_direct "$s/local-repo" snapshots --json | jq -r 'sort_by(.time) | last | .id')
  newest_time=$(restic_direct "$s/local-repo" snapshots --json | jq -r 'sort_by(.time) | last | .time')
  assert_eq "$newest_time" "2026-12-10T18:00:00Z" "retención: --time debe fijar la fecha del snapshot (UTC)"
  oldest_local_id=$(restic_direct "$s/local-repo" snapshots --json | jq -r '.[] | select(.time == "2026-09-10T18:00:00Z") | .id')
  assert_ne "$oldest_local_id" "" "retención: debe existir el snapshot antiguo 2026-09-10"

  # Política a aplicar: local 2 diarios; remoto 2 diarios / 2 semanales / 2 mensuales.
  write_config "RETENTION_LOCAL_DAILY=2" "RETENTION_REMOTE_DAILY=2" "RETENTION_REMOTE_WEEKLY=2" "RETENTION_REMOTE_MONTHLY=2"
  before_local=$(snapshot_ids "$s/local-repo")
  before_remote=$(snapshot_ids "$s/remote-repo")
  data_before_local=$(data_file_count "$s/local-repo")
  data_before_remote=$(data_file_count "$s/remote-repo")

  # (a) prune --dry-run: rc 0, resumen correcto y nada borrado.
  run_ts prune --dry-run
  assert_rc 0 "retención: prune --dry-run debe salir con 0" || return 1
  out=$(cat "$RUN_OUT")
  assert_contains "$out" "Retención local (simulación, sin borrar)" "dry-run: sección local"
  assert_contains "$out" "Retención remota (simulación, sin borrar)" "dry-run: sección remota"
  assert_contains "$out" "Applying Policy: keep 2 daily snapshots" "dry-run: política local (2 diarios)"
  assert_contains "$out" "Applying Policy: keep 2 daily, 2 weekly, 2 monthly snapshots" "dry-run: política remota (2d/2s/2m)"
  assert_contains "$out" "keep 2 snapshots:" "dry-run: local conservaría 2 snapshots"
  assert_contains "$out" "remove 5 snapshots:" "dry-run: local quitaría 5 snapshots"
  assert_contains "$out" "5 snapshots would be removed, running prune dry run" "dry-run: resumen local de 5 a quitar"
  assert_contains "$out" "keep 3 snapshots:" "dry-run: remoto conservaría 3 snapshots"
  assert_contains "$out" "remove 4 snapshots:" "dry-run: remoto quitaría 4 snapshots"
  assert_contains "$out" "4 snapshots would be removed, running prune dry run" "dry-run: resumen remoto de 4 a quitar"
  assert_eq "$(snapshot_ids "$s/local-repo")" "$before_local" "dry-run: no debe borrar snapshots locales"
  assert_eq "$(snapshot_ids "$s/remote-repo")" "$before_remote" "dry-run: no debe borrar snapshots remotos"
  assert_eq "$(data_file_count "$s/local-repo")" "$data_before_local" "dry-run: no debe modificar data/ local"
  assert_eq "$(data_file_count "$s/remote-repo")" "$data_before_remote" "dry-run: no debe modificar data/ remoto"

  # (b) Oráculo con restic real: mismos argumentos de política que usa el script.
  keep_local=$(oracle_keep_ids "$s/local-repo" --keep-daily 2)
  keep_remote=$(oracle_keep_ids "$s/remote-repo" --keep-daily 2 --keep-weekly 2 --keep-monthly 2)
  assert_eq "$(printf '%s\n' "$keep_local" | grep -c .)" "2" "oráculo: 2 snapshots locales a conservar"
  assert_eq "$(printf '%s\n' "$keep_remote" | grep -c .)" "3" "oráculo: 3 snapshots remotos a conservar"
  assert_contains "$keep_local" "$newest_id" "oráculo: el snapshot más reciente local debe conservarse"
  assert_not_contains "$keep_local" "$oldest_local_id" "oráculo: el snapshot más antiguo local debe quedar fuera"

  # (c) prune real: quedan exactamente los snapshots del oráculo.
  run_ts prune
  assert_rc 0 "retención: prune real debe salir con 0" || return 1
  assert_eq "$(snapshot_ids "$s/local-repo")" "$keep_local" "retención: tras prune local quedan exactamente los esperados"
  assert_eq "$(snapshot_ids "$s/remote-repo")" "$keep_remote" "retención: tras prune remoto quedan exactamente los esperados"
  assert_ne "$(snapshot_ids "$s/local-repo")" "$before_local" "retención: prune local debe haber eliminado snapshots"
  assert_ne "$(snapshot_ids "$s/remote-repo")" "$before_remote" "retención: prune remoto debe haber eliminado snapshots"
  return 0
}

test_10_shellcheck() {
  if (( SKIP_SHELLCHECK == 1 )); then printf '  (omitido por --skip-shellcheck)\n'; return 77; fi
  if [[ -z $SHELLCHECK_BIN ]]; then
    printf '  (shellcheck no disponible; se omite. Defina SHELLCHECK=/ruta/shellcheck o instálelo)\n'
    if [[ ${REQUIRE_SHELLCHECK:-0} == 1 ]]; then
      _test_fail "shellcheck es obligatorio (REQUIRE_SHELLCHECK=1) pero no está disponible"
      return 1
    fi
    return 77
  fi
  local -a files=()
  local f
  for f in "$APP_BIN"/*.sh "$APP_BIN/tutoria-backup" "$APP_BIN/tutoria-restore-test" "$APP_BIN/tutoria-backup-panel-worker" "$BACKUP_DIR/install.sh" "$TESTS_DIR"/*.sh "$STUBS_DIR"/*; do
    if [[ -f $f ]]; then files+=("$f"); fi
  done
  RUN_OUT="$TMP_ROOT/shellcheck.out"
  RUN_ERR="$TMP_ROOT/shellcheck.err"
  RUN_RC=0
  "$SHELLCHECK_BIN" -x -S warning -P "$APP_BIN" "${files[@]}" >"$RUN_OUT" 2>"$RUN_ERR" || RUN_RC=$?
  assert_rc 0 "shellcheck (severidad warning) debe pasar en todos los scripts de deploy/backups" || return 1
  assert_eq "$(wc -l < "$RUN_OUT" | tr -d ' ')" "0" "shellcheck no debe emitir avisos"
  printf '  shellcheck %s: %d archivos revisados\n' "$("$SHELLCHECK_BIN" --version | head -n 2 | tail -n 1)" "${#files[@]}"
  return 0
}

# ---------------------------------------------------------------------------
# Ejecución y resumen
# ---------------------------------------------------------------------------
main() {
  local spec name fn
  local -a selected_names=() selected_fns=()
  for spec in "${TEST_SPECS[@]}"; do
    name=${spec%%|*}
    fn=${spec#*|}
    if (( ${#FILTERS[@]} > 0 )); then
      local pat matched=0
      for pat in "${FILTERS[@]}"; do
        if [[ $name =~ $pat ]]; then matched=1; break; fi
      done
      (( matched == 1 )) || continue
    fi
    selected_names+=("$name")
    selected_fns+=("$fn")
  done

  if (( LIST_ONLY == 1 )); then
    printf '%s\n' "${selected_names[@]}"
    return 0
  fi
  if (( ${#selected_names[@]} == 0 )); then
    printf 'ERROR: ningún conjunto de pruebas coincide con los filtros indicados.\n' >&2
    return 2
  fi

  printf '== tutoria-backup · pruebas sintéticas ==\n'
  printf '   restic: %s\n' "$RESTIC_VERSION_LINE"
  printf '   jq: %s\n' "$("$JQ_BIN" --version 2>/dev/null || true)"
  printf '   shellcheck: %s\n' "${SHELLCHECK_BIN:-no disponible (se omite la prueba 10)}"
  printf '   temp root: %s\n' "$TMP_ROOT"
  printf '   pruebas: %d (no se ejecuta e2e contra Google Drive)\n' "${#selected_names[@]}"

  local start_s=$SECONDS i rc
  for (( i = 0; i < ${#selected_names[@]}; i++ )); do
    name=${selected_names[$i]}
    fn=${selected_fns[$i]}
    CURRENT_TEST=$name
    CURRENT_FAILS=0
    CURRENT_CHECKS=0
    SANDBOX=""
    RUN_RC=""
    RUN_OUT=""
    RUN_ERR=""
    unset TB_TEST_RESTIC_FAIL_ON TB_TEST_RCLONE_MODE TB_TEST_DOCKER_SLEEP_ON TB_TEST_DOCKER_SLEEP_SECONDS TB_TEST_DOCKER_MARKER TB_TEST_DOCKER_PIDFILE TB_TEST_DOCKER_FAIL_ON 2>/dev/null || true
    printf '\n── %s ──\n' "$name"
    local t0=$SECONDS
    "$fn"
    rc=$?
    local dur=$((SECONDS - t0))
    if (( CURRENT_FAILS == 0 && rc == 0 )); then
      PASSED_NAMES+=("$name")
      printf '[PASS] %s (%d comprobaciones, %ds)\n' "$name" "$CURRENT_CHECKS" "$dur"
    elif (( CURRENT_FAILS == 0 && rc == 77 )); then
      SKIPPED_NAMES+=("$name")
      printf '[SKIP] %s\n' "$name"
    else
      FAILED_NAMES+=("$name")
      printf '[FAIL] %s (%d fallos de %d comprobaciones, %ds)\n' "$name" "$CURRENT_FAILS" "$CURRENT_CHECKS" "$dur"
    fi
  done

  local total=$((SECONDS - start_s))
  printf '\n== Resumen ==\n'
  printf '   PASS: %d   FAIL: %d   SKIP: %d   (%ds)\n' "${#PASSED_NAMES[@]}" "${#FAILED_NAMES[@]}" "${#SKIPPED_NAMES[@]}" "$total"
  if (( ${#FAILED_NAMES[@]} > 0 )); then
    printf '   Fallaron: %s\n' "${FAILED_NAMES[*]}"
  fi
  if (( ${#SKIPPED_NAMES[@]} > 0 )); then
    printf '   Omitidas: %s\n' "${SKIPPED_NAMES[*]}"
  fi
  printf '   Nota: la prueba e2e contra Google Drive (testing/) es opcional y no se ejecuta aquí; ver tests/e2e-gdrive.sh.\n'
  if (( ${#FAILED_NAMES[@]} > 0 )); then return 1; fi
  return 0
}

main "$@"
exit $?
