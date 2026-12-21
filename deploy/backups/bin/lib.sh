#!/usr/bin/env bash
# shellcheck disable=SC2034  # las variables de configuración se usan en los scripts que cargan esta librería
# lib.sh — biblioteca común de los respaldos de Tutoría UNAS.
#
# Se carga con source desde tutoria-backup, tutoria-restore-test e install.sh.
# La configuración (backup.env) NUNCA se ejecuta: se lee línea a línea y solo se
# aceptan claves de la lista blanca, con valores validados por tipo.
#
# Convenciones:
#   - Variables de configuración: MAYÚSCULAS sin prefijo (PROJECT_DIR, STATE_DIR, ...).
#   - Variables y funciones internas: prefijo TB_.
#   - Códigos de salida: TB_EXIT_*.

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  printf 'lib.sh es una biblioteca; ejecute tutoria-backup, tutoria-restore-test o install.sh.\n' >&2
  exit 2
fi

readonly TB_EXIT_OK=0
readonly TB_EXIT_CONFIG=2
readonly TB_EXIT_LOCK=3
readonly TB_EXIT_DISK=4
readonly TB_EXIT_DUMP=5
readonly TB_EXIT_BACKUP=6
readonly TB_EXIT_REMOTE=7
readonly TB_EXIT_AUTH=8
readonly TB_EXIT_CHECK=9
readonly TB_EXIT_RETENTION=10

readonly TB_SCHEMA_VERSION=1
readonly TB_HOST="cert-qr"
readonly TB_VERSION="1.0.0"

# Claves admitidas en backup.env (lista blanca cerrada). Cualquier otra clave
# hace fallar la carga con código 2. RESTORE_* son opcionales (las usa
# tutoria-restore-test); el resto las usa tutoria-backup.
TB_CONFIG_KEYS=(
  PROJECT_DIR COMPOSE_FILE COMPOSE_PROJECT DB_SERVICE DB_NAME DB_USER ENV_FILE
  KEYS_VOLUME CADDY_DATA_VOLUME VOLUME_HELPER_IMAGE
  LOCAL_REPO REMOTE_REPO REMOTE_REPORTS RCLONE_CONFIG RCLONE_REMOTE
  RESTIC_BIN RCLONE_BIN DOCKER_BIN RESTIC_PASSWORD_FILE RESTIC_CACHE_DIR
  STATE_DIR LOG_FILE LOCK_FILE PENDING_FILE STATUS_FILE
  RESTORE_STATUS_FILE RESTORE_LOCK_FILE RESTORE_LOG_FILE
  RESTORE_POSTGRES_IMAGE RESTORE_API_IMAGE RESTORE_API_TIMEOUT_SECONDS RESTORE_PG_TIMEOUT_SECONDS
  PANEL_DIR
  MIN_FREE_MB MIN_FREE_MULTIPLIER MIN_FREE_MARGIN_MB
  RETENTION_LOCAL_DAILY RETENTION_REMOTE_DAILY RETENTION_REMOTE_WEEKLY RETENTION_REMOTE_MONTHLY
  UPLOAD_LIMIT SYNC_RETRIES RETRY_DELAY_SECONDS CHECK_READ_DATA_SUBSET
  LOG_MAX_BYTES LOG_KEEP LOG_ROTATE_KEEP
)

tb_config_error() {
  printf 'tutoria-backup: error de configuración: %s\n' "$*" >&2
  exit "$TB_EXIT_CONFIG"
}

tb_is_uint() {
  [[ ${1-} =~ ^(0|[1-9][0-9]{0,11})$ ]]
}

tb_is_abs_path() {
  [[ ${1-} == /* ]]
}

tb_key_allowed() {
  local k=$1 candidate
  for candidate in "${TB_CONFIG_KEYS[@]}"; do
    if [[ $candidate == "$k" ]]; then
      return 0
    fi
  done
  return 1
}

# Caracteres que no admitimos en ningún valor. No usamos eval, pero además de
# evitar inyección accidental en logs/JSON, esto bloquea metacaracteres de shell
# que jamás hacen falta en rutas, URLs de repositorio o números.
tb_value_is_safe() {
  local v=$1
  [[ $v != *[[:cntrl:]]* ]] || return 1
  [[ $v != *'$'* && $v != *$'\x60'* && $v != *';'* && $v != *'|'* && $v != *'&'* && $v != *'<'* && $v != *'>'* && $v != *$'\\'* && $v != *'"'* && $v != *"'"* && $v != *'{'* && $v != *'}'* && $v != *'('* && $v != *')'* && $v != *'!'* && $v != *'*'* && $v != *'?'* && $v != *'['* && $v != *']'* ]] || return 1
  return 0
}

tb_unquote_value() {
  local v=$1
  if (( ${#v} >= 2 )); then
    if [[ ${v:0:1} == '"' && ${v: -1} == '"' ]]; then
      printf '%s' "${v:1:${#v}-2}"
      return 0
    fi
    if [[ ${v:0:1} == "'" && ${v: -1} == "'" ]]; then
      printf '%s' "${v:1:${#v}-2}"
      return 0
    fi
  fi
  printf '%s' "$v"
}

tb_set_defaults() {
  local h=${HOME:-}
  if [[ -z $h ]]; then
    printf 'tutoria-backup: error de configuración: HOME no está definido\n' >&2
    exit "$TB_EXIT_CONFIG"
  fi

  PROJECT_DIR="$h/tutoria"
  COMPOSE_FILE=""
  COMPOSE_PROJECT="tutoria"
  DB_SERVICE="db"
  DB_NAME="tutoria_unas"
  DB_USER="tutoria_app"
  ENV_FILE=""
  KEYS_VOLUME="tutoria_keys"
  CADDY_DATA_VOLUME="tutoria_caddy_data"
  VOLUME_HELPER_IMAGE="postgres:17-alpine"
  LOCAL_REPO="$h/tutoria-backup-repo"
  REMOTE_REPO="rclone:gdrive:UNAS-TUTORIA-BACKUPS/production/restic"
  REMOTE_REPORTS="rclone:gdrive:UNAS-TUTORIA-BACKUPS/production/reports"
  RCLONE_CONFIG="$h/.config/rclone/rclone.conf"
  RCLONE_REMOTE="gdrive"
  RESTIC_BIN="$h/.local/bin/restic"
  RCLONE_BIN="$h/.local/bin/rclone"
  DOCKER_BIN="/usr/bin/docker"
  RESTIC_PASSWORD_FILE="$h/.config/tutoria-backup/restic-password"
  RESTIC_CACHE_DIR=""
  STATE_DIR="$h/.local/state/tutoria-backup"
  LOG_FILE=""
  LOCK_FILE=""
  PENDING_FILE=""
  STATUS_FILE=""
  RESTORE_STATUS_FILE=""
  RESTORE_LOCK_FILE=""
  RESTORE_LOG_FILE=""
  RESTORE_POSTGRES_IMAGE="postgres:17-alpine"
  RESTORE_API_IMAGE="tutoria-unas-api:latest"
  RESTORE_API_TIMEOUT_SECONDS=120
  RESTORE_PG_TIMEOUT_SECONDS=60
  PANEL_DIR="$h/tutoria-backup-panel"
  MIN_FREE_MB=2048
  MIN_FREE_MULTIPLIER=3
  MIN_FREE_MARGIN_MB=256
  RETENTION_LOCAL_DAILY=7
  RETENTION_REMOTE_DAILY=14
  RETENTION_REMOTE_WEEKLY=8
  RETENTION_REMOTE_MONTHLY=12
  UPLOAD_LIMIT=""
  SYNC_RETRIES=3
  RETRY_DELAY_SECONDS=10
  CHECK_READ_DATA_SUBSET="5%"
  LOG_MAX_BYTES=5242880
  LOG_KEEP=5
  LOG_ROTATE_KEEP=3
}

tb_parse_config_file() {
  local file=$1 line key value lineno=0

  while IFS= read -r line || [[ -n $line ]]; do
    lineno=$((lineno + 1))
    line=${line%$'\r'}
    if [[ $line =~ ^[[:space:]]*$ ]]; then continue; fi
    if [[ $line =~ ^[[:space:]]*# ]]; then continue; fi
    if [[ $line != *=* ]]; then
      tb_config_error "línea $lineno: formato inválido (se esperaba CLAVE=valor)"
    fi
    key=${line%%=*}
    value=${line#*=}

    key=${key#"${key%%[![:space:]]*}"}
    key=${key%"${key##*[![:space:]]*}"}
    value=${value#"${value%%[![:space:]]*}"}
    value=${value%"${value##*[![:space:]]*}"}

    if [[ ! $key =~ ^[A-Z][A-Z0-9_]*$ ]]; then
      tb_config_error "línea $lineno: nombre de clave inválido"
    fi
    if ! tb_key_allowed "$key"; then
      tb_config_error "línea $lineno: clave desconocida '$key' (no está en la lista blanca)"
    fi
    if [[ $value == *[[:cntrl:]]* ]]; then
      tb_config_error "línea $lineno: el valor de $key contiene caracteres de control o saltos de línea"
    fi
    value=$(tb_unquote_value "$value")
    if ! tb_value_is_safe "$value"; then
      tb_config_error "línea $lineno: valor no permitido para $key (caracteres inseguros)"
    fi
    printf -v "$key" '%s' "$value"
  done < "$file"
}

tb_apply_derived_defaults() {
  if [[ -z $COMPOSE_FILE ]]; then COMPOSE_FILE="$PROJECT_DIR/docker-compose.yml"; fi
  if [[ -z $ENV_FILE ]]; then ENV_FILE="$PROJECT_DIR/.env"; fi
  if [[ -z $LOG_FILE ]]; then LOG_FILE="$STATE_DIR/backup.log"; fi
  if [[ -z $LOCK_FILE ]]; then LOCK_FILE="$STATE_DIR/tutoria-backup.lock"; fi
  if [[ -z $PENDING_FILE ]]; then PENDING_FILE="$STATE_DIR/pending.json"; fi
  if [[ -z $STATUS_FILE ]]; then STATUS_FILE="$STATE_DIR/status.json"; fi
  if [[ -z $RESTORE_STATUS_FILE ]]; then RESTORE_STATUS_FILE="$STATE_DIR/restore-status.json"; fi
  if [[ -z $RESTORE_LOCK_FILE ]]; then RESTORE_LOCK_FILE="$STATE_DIR/restore-test.lock"; fi
  if [[ -z $RESTORE_LOG_FILE ]]; then RESTORE_LOG_FILE="$STATE_DIR/restore-test.log"; fi
}

tb_validate_config() {
  local k v name
  local abs_keys=(
    PROJECT_DIR COMPOSE_FILE ENV_FILE LOCAL_REPO RESTIC_BIN RCLONE_BIN DOCKER_BIN
    RESTIC_PASSWORD_FILE STATE_DIR LOG_FILE LOCK_FILE PENDING_FILE STATUS_FILE
    RESTORE_STATUS_FILE RESTORE_LOCK_FILE RESTORE_LOG_FILE
  )

  for k in "${abs_keys[@]}"; do
    v=${!k}
    if [[ -z $v || $v != /* ]]; then
      tb_config_error "$k debe ser una ruta absoluta no vacía (valor: '$v')"
    fi
  done

  for k in RCLONE_CONFIG RESTIC_CACHE_DIR PANEL_DIR; do
    v=${!k}
    if [[ -n $v && $v != /* ]]; then
      tb_config_error "$k debe ser una ruta absoluta o quedar vacío (valor: '$v')"
    fi
  done

  for name in COMPOSE_PROJECT DB_SERVICE DB_NAME DB_USER KEYS_VOLUME CADDY_DATA_VOLUME; do
    v=${!name}
    if [[ -z $v || ! $v =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*$ ]]; then
      tb_config_error "$name no es válido (valor: '$v')"
    fi
  done

  v=$RCLONE_REMOTE
  if [[ -n $v && ! $v =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*$ ]]; then
    tb_config_error "RCLONE_REMOTE debe ser el nombre de un remoto de rclone o quedar vacío (valor: '$v')"
  fi

  for name in VOLUME_HELPER_IMAGE RESTORE_POSTGRES_IMAGE RESTORE_API_IMAGE; do
    v=${!name}
    if [[ -z $v || ! $v =~ ^[A-Za-z0-9][A-Za-z0-9_./:@-]*$ ]]; then
      tb_config_error "$name no es una imagen válida (valor: '$v')"
    fi
  done

  local numeric_keys=(
    MIN_FREE_MB MIN_FREE_MULTIPLIER MIN_FREE_MARGIN_MB
    RETENTION_LOCAL_DAILY RETENTION_REMOTE_DAILY RETENTION_REMOTE_WEEKLY RETENTION_REMOTE_MONTHLY
    SYNC_RETRIES RETRY_DELAY_SECONDS LOG_MAX_BYTES LOG_KEEP LOG_ROTATE_KEEP
    RESTORE_API_TIMEOUT_SECONDS RESTORE_PG_TIMEOUT_SECONDS
  )
  for name in "${numeric_keys[@]}"; do
    v=${!name}
    if [[ ! $v =~ ^(0|[1-9][0-9]{0,11})$ ]]; then
      tb_config_error "$name debe ser un entero no negativo (valor: '$v')"
    fi
  done

  if (( SYNC_RETRIES < 1 )); then tb_config_error "SYNC_RETRIES debe ser >= 1"; fi
  if (( LOG_MAX_BYTES < 1 )); then tb_config_error "LOG_MAX_BYTES debe ser >= 1"; fi
  if (( LOG_KEEP < 1 )); then tb_config_error "LOG_KEEP debe ser >= 1"; fi
  if (( LOG_ROTATE_KEEP < 1 )); then tb_config_error "LOG_ROTATE_KEEP debe ser >= 1"; fi
  if (( RESTORE_API_TIMEOUT_SECONDS < 1 )); then tb_config_error "RESTORE_API_TIMEOUT_SECONDS debe ser >= 1"; fi
  if (( RESTORE_PG_TIMEOUT_SECONDS < 1 )); then tb_config_error "RESTORE_PG_TIMEOUT_SECONDS debe ser >= 1"; fi

  for k in REMOTE_REPO REMOTE_REPORTS; do
    v=${!k}
    if [[ -z $v ]]; then continue; fi
    if [[ $v == /* ]]; then continue; fi
    if [[ ! $v =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]*:.+$ ]]; then
      tb_config_error "$k debe ser una ruta absoluta o un remoto tipo rclone:nombre:ruta (valor: '$v')"
    fi
  done

  v=$UPLOAD_LIMIT
  if [[ -n $v && ! $v =~ ^([0-9]+(\.[0-9]+)?[bBkKmMgGtTpP]?|off)$ ]]; then
    tb_config_error "UPLOAD_LIMIT no es un límite válido de rclone (ej. 10M, 500k, off, vacío): '$v'"
  fi

  v=$CHECK_READ_DATA_SUBSET
  if [[ -n $v && ! $v =~ ^([0-9]+(\.[0-9]+)?%|[0-9]+/[0-9]+|[0-9]+[kKmMgGtT]?)$ ]]; then
    tb_config_error "CHECK_READ_DATA_SUBSET no es válido (ej. 5%, 1/3, 10M o vacío): '$v'"
  fi
}

# Carga backup.env de forma segura. Precedencia: defaults < entorno < archivo.
# El archivo debe existir (instalar con install.sh, que copia el ejemplo).
tb_load_config() {
  local cfg=${TUTORIA_BACKUP_CONFIG:-${XDG_CONFIG_HOME:-$HOME/.config}/tutoria-backup/backup.env}
  # shellcheck disable=SC2088  # es un prefijo literal, no una expansión de tilde
  if [[ $cfg == '~/'* ]]; then
    cfg="$HOME/${cfg#\~/}"
  fi
  TB_CONFIG_FILE=$cfg

  local k
  local -A env_overrides=()
  for k in "${TB_CONFIG_KEYS[@]}"; do
    if [[ -v $k ]]; then
      env_overrides[$k]=${!k}
    fi
  done

  tb_set_defaults
  if (( ${#env_overrides[@]} > 0 )); then
    for k in "${!env_overrides[@]}"; do
      printf -v "$k" '%s' "${env_overrides[$k]}"
    done
  fi

  if [[ ! -e $cfg ]]; then
    tb_config_error "no existe el archivo de configuración: $cfg"
  fi
  if [[ ! -f $cfg || ! -r $cfg ]]; then
    tb_config_error "el archivo de configuración no es un fichero legible: $cfg"
  fi

  tb_parse_config_file "$cfg"
  tb_apply_derived_defaults
  tb_validate_config
}

# ---------------------------------------------------------------------------
# Utilidades generales
# ---------------------------------------------------------------------------

tb_iso_utc() {
  date -u +%Y-%m-%dT%H:%M:%SZ
}

tb_now_ms() {
  local v
  v=$(date +%s%3N 2>/dev/null || true)
  if [[ $v =~ ^[0-9]+$ ]]; then
    printf '%s' "$v"
  else
    printf '%s000' "$(date +%s)"
  fi
}

tb_file_size() {
  stat -c %s -- "$1" 2>/dev/null || printf '0'
}

tb_sha256_file() {
  sha256sum -- "$1" | awk '{print $1}'
}

# Último mensaje de un archivo de error, en una sola línea y acotado.
tb_tail_message() {
  local file=$1 max=${2:-500} text
  if [[ ! -f $file ]]; then
    printf ''
    return 0
  fi
  text=$(tr '\n\r\t' '   ' < "$file" | tr -s ' ')
  if (( ${#text} > max )); then
    text=${text: -$max}
  fi
  printf '%s' "$text"
}

tb_is_auth_error() {
  printf '%s' "${1:-}" | grep -Eqi 'invalid_grant|unauthorized|oauth|token|401'
}

# Código de salida ante un fallo de una operación remota (copia/subida).
tb_remote_error_code() {
  if tb_is_auth_error "${1:-}"; then
    printf '8'
  else
    printf '7'
  fi
}

# Espera con backoff exponencial acotado (máx. 300 s) a partir de RETRY_DELAY_SECONDS.
tb_backoff_sleep() {
  local failed_attempt=$1 delay=${RETRY_DELAY_SECONDS:-0}
  (( delay > 0 )) || return 0
  local factor=1 i wait
  for (( i = 1; i < failed_attempt; i++ )); do
    factor=$(( factor * 2 ))
    if (( factor >= 64 )); then break; fi
  done
  wait=$(( delay * factor ))
  if (( wait > 300 )); then wait=300; fi
  sleep "$wait"
}

tb_run_with_timeout() {
  local secs=$1
  shift
  if command -v timeout >/dev/null 2>&1; then
    timeout --kill-after=10 "$secs" "$@"
  else
    "$@"
  fi
}

tb_require_bin() {
  local key=$1 path=${!1}
  if [[ ! -f $path || ! -x $path ]]; then
    tb_config_error "$key no es un ejecutable válido: $path"
  fi
}

tb_require_file() {
  local key=$1 path=${!1}
  if [[ ! -f $path || ! -r $path ]]; then
    tb_config_error "$key no existe o no es legible: $path"
  fi
}

tb_require_dir() {
  local key=$1 path=${!1}
  if [[ ! -d $path ]]; then
    tb_config_error "$key no es un directorio existente: $path"
  fi
}

# Un especificador es remoto (rclone/s3/...) si no es una ruta absoluta y lleva ':'.
tb_spec_is_remote() {
  local spec=${1:-}
  [[ -n $spec && $spec != /* && $spec == *:* ]]
}

# Exporta el entorno que esperan restic/rclone y antepone sus directorios al PATH.
# TZ=UTC: la VM está en UTC y así los timestamps de los snapshots son deterministas.
tb_prepare_env() {
  export PATH
  if [[ -x ${RESTIC_BIN:-} ]]; then
    PATH="$(dirname -- "$RESTIC_BIN"):$PATH"
  fi
  if [[ -x ${RCLONE_BIN:-} ]]; then
    PATH="$(dirname -- "$RCLONE_BIN"):$PATH"
  fi
  export TZ=UTC
  export RESTIC_PASSWORD_FILE
  export RESTIC_FROM_PASSWORD_FILE="$RESTIC_PASSWORD_FILE"
  if [[ -n ${RESTIC_CACHE_DIR:-} ]]; then
    export RESTIC_CACHE_DIR
  else
    unset RESTIC_CACHE_DIR
  fi
  if [[ -n ${RCLONE_CONFIG:-} ]]; then
    export RCLONE_CONFIG
  else
    unset RCLONE_CONFIG
  fi
  if [[ -n ${UPLOAD_LIMIT:-} ]]; then
    export RCLONE_BWLIMIT="$UPLOAD_LIMIT"
  else
    unset RCLONE_BWLIMIT
  fi
  return 0
}

# ---------------------------------------------------------------------------
# Log JSON por línea (stderr + LOG_FILE con rotación propia)
# ---------------------------------------------------------------------------

TB_LOG_ENABLED=0
TB_RUN_ID=""
TB_PHASE=""
TB_PHASE_STARTED_MS=0

tb_log_init() {
  TB_LOG_ENABLED=1
  TB_PHASE_STARTED_MS=$(tb_now_ms)
}

tb_set_phase() {
  TB_PHASE=$1
  TB_PHASE_STARTED_MS=$(tb_now_ms)
}

tb_maybe_rotate_log() {
  if [[ -z ${LOG_FILE:-} || ! -f $LOG_FILE ]]; then
    return 0
  fi
  local size
  size=$(stat -c %s -- "$LOG_FILE" 2>/dev/null || true)
  if [[ ! $size =~ ^[0-9]+$ ]]; then
    return 0
  fi
  if (( size < ${LOG_MAX_BYTES:-5242880} )); then
    return 0
  fi
  local i
  rm -f -- "${LOG_FILE}.${LOG_KEEP}" 2>/dev/null || true
  for (( i = LOG_KEEP - 1; i >= 1; i-- )); do
    if [[ -f ${LOG_FILE}.$i ]]; then
      mv -f -- "${LOG_FILE}.$i" "${LOG_FILE}.$((i + 1))" 2>/dev/null || true
    fi
  done
  mv -f -- "$LOG_FILE" "${LOG_FILE}.1" 2>/dev/null || true
  return 0
}

# tb_log LEVEL EVENT [EXTRA_JSON] [RESULT]
# Campos comunes: ts, run_id, level, event, phase, duration_ms, result.
tb_log() {
  local level=$1 event=$2 extra=${3:-'{}'} result=${4:-}
  local ts now dur line
  ts=$(tb_iso_utc)
  now=$(tb_now_ms)
  dur=$(( now - ${TB_PHASE_STARTED_MS:-$now} ))
  if (( dur < 0 )); then dur=0; fi

  if ! line=$(jq -cn \
    --arg ts "$ts" \
    --arg run_id "${TB_RUN_ID:-}" \
    --arg level "$level" \
    --arg event "$event" \
    --arg phase "${TB_PHASE:-}" \
    --argjson duration_ms "$dur" \
    --arg result "$result" \
    --argjson extra "$extra" \
    '{ts: $ts, run_id: $run_id, level: $level, event: $event, phase: $phase, duration_ms: $duration_ms, result: (if $result == "" then null else $result end)} + $extra' 2>/dev/null); then
    line=$(printf '{"ts":"%s","run_id":"%s","level":"%s","event":"%s","phase":"%s","result":null}' "$ts" "${TB_RUN_ID:-}" "$level" "$event" "${TB_PHASE:-}")
  fi

  printf '%s\n' "$line" >&2
  if [[ ${TB_LOG_ENABLED:-0} == 1 && -n ${LOG_FILE:-} ]]; then
    tb_maybe_rotate_log
    mkdir -p -- "$(dirname -- "$LOG_FILE")" 2>/dev/null || true
    printf '%s\n' "$line" >> "$LOG_FILE" 2>/dev/null || true
  fi
  return 0
}
