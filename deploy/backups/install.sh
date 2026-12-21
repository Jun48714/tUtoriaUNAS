#!/usr/bin/env bash
# shellcheck disable=SC1091,SC2317
# install.sh — instalador idempotente de los respaldos externos de Tutoría UNAS.
#
# - No usa sudo ni toca docker-compose.yml, contenedores ni el servicio 'backup' existente.
# - Copia bin/, config/, systemd/, docs/, monitor/ (si existen) a ~/.local/lib/tutoria-backup.
# - Descarga restic 0.20.0 y rclone 1.76.1 a ~/.local/bin (o a RESTIC_BIN/RCLONE_BIN de la
#   configuración) con verificación SHA-256 fijada; si ya están correctos no los reinstala.
# - Crea ~/.config/tutoria-backup/backup.env (600) solo si no existe y exige que
#   RESTIC_PASSWORD_FILE (600) ya exista: la contraseña la pone el operador, no se pide.
# - Inicializa los repos restic solo si no existen (el remoto con --copy-chunker-params
#   --from-repo); instala las units y habilita los timers con systemctl --user.
#
# Uso: install.sh [--skip-timers] [--no-download] [--help]
#   --skip-timers  copia las units pero no ejecuta systemctl --user (pruebas/recuperación).
#   --no-download  no descarga binarios; usa los existentes (aunque no coincidan con el
#                  SHA-256 fijado) o falla si faltan.
# Códigos: 0 OK; 1 error de instalación; 2 uso incorrecto.

set -Eeuo pipefail
umask 077

SCRIPT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)

readonly RESTIC_VERSION="0.20.0"
readonly RESTIC_URL="https://github.com/restic/restic/releases/download/v0.20.0/restic_0.20.0_linux_amd64.bz2"
readonly RESTIC_ARCHIVE_SHA256="0ccd9fa7885074a24603b051e01bf9bd8b5e45d6a1791e9d9887e9e9372107f7"
readonly RESTIC_BINARY_SHA256="c109579d3a1a4d26094bef5400ac5645fceb1043414c05f51b8fb48272001c72"

readonly RCLONE_VERSION="1.76.1"
readonly RCLONE_URL="https://github.com/rclone/rclone/releases/download/v1.76.1/rclone-v1.76.1-linux-amd64.zip"
readonly RCLONE_ARCHIVE_SHA256="76e009a1d5d9325eeec3f9e0f6140c48f7b06a8cc66cec4d8ce8f1024ffa6c31"
readonly RCLONE_BINARY_SHA256="61cf690cecc327eb3d9cfa0fcb2555f1a068c580ab59ae2bbd87f15ddd9c2192"

SKIP_TIMERS=0
NO_DOWNLOAD=0
INSTALL_TMP=""
CFG=""
CFG_DIR=""
LIB_DIR=""
BIN_DIR=""
STATE_DIR=""
REPO_DIR=""

usage() {
  cat <<'EOF'
install.sh — instalador idempotente de tutoria-backup (sin sudo)

Uso: install.sh [--skip-timers] [--no-download] [--help]

  --skip-timers  copia las units pero no ejecuta systemctl --user daemon-reload/enable.
  --no-download  no descarga restic/rclone; usa los binarios existentes.
  --help         muestra esta ayuda.

Variables: TUTORIA_BACKUP_CONFIG (ruta de backup.env; por defecto
  ~/.config/tutoria-backup/backup.env) y HOME. No pide contraseñas: el archivo
  RESTIC_PASSWORD_FILE debe existir antes de ejecutar el instalador.
EOF
}

say() { printf '==> %s\n' "$*"; }
warn() { printf 'aviso: %s\n' "$*" >&2; }
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

cleanup_install() {
  if [[ -n "${INSTALL_TMP:-}" && -d $INSTALL_TMP ]]; then
    rm -rf -- "$INSTALL_TMP" 2>/dev/null || true
  fi
  return 0
}

sha256_of() {
  sha256sum -- "$1" | awk '{print $1}'
}

install_file() {
  local src=$1 dst=$2 mode=$3
  if [[ -e $dst && $src -ef $dst ]]; then
    return 0
  fi
  mkdir -p -- "$(dirname -- "$dst")"
  install -m "$mode" -- "$src" "$dst"
}

copy_tree() {
  local src=$1 dst=$2
  if [[ ! -d $src ]]; then
    return 0
  fi
  local file rel mode
  while IFS= read -r -d '' file; do
    rel=${file#"$src"/}
    mode=600
    case $rel in
      *.sh|tutoria-backup|tutoria-restore-test|tutoria-backup-panel-worker) mode=700 ;;
      *.service|*.timer|*.path|*.md|*.json|*.example) mode=644 ;;
    esac
    install_file "$file" "$dst/$rel" "$mode"
  done < <(find "$src" -type f -print0)
}

user_systemctl() {
  if [[ -z ${XDG_RUNTIME_DIR:-} ]]; then
    local xdg
    xdg="/run/user/$(id -u)"
    if [[ -d $xdg ]]; then
      export XDG_RUNTIME_DIR=$xdg
    fi
  fi
  systemctl --user "$@"
}

install_restic() {
  local dest=$RESTIC_BIN
  mkdir -p -- "$(dirname -- "$dest")"

  if [[ -f $dest ]]; then
    local cur
    cur=$(sha256_of "$dest" 2>/dev/null || true)
    if [[ -x $dest && $cur == "$RESTIC_BINARY_SHA256" ]]; then
      say "restic $RESTIC_VERSION ya instalado y verificado: $dest"
      return 0
    fi
    if (( NO_DOWNLOAD == 1 )); then
      if [[ -x $dest ]]; then
        warn "--no-download: $dest no coincide con el SHA-256 fijado; se usa el existente"
        return 0
      fi
      die "--no-download: $dest existe pero no es ejecutable"
    fi
    say "el restic existente no coincide con el SHA-256 fijado; se reinstala"
  fi

  if (( NO_DOWNLOAD == 1 )); then
    die "--no-download: no existe $dest y no se descarga restic $RESTIC_VERSION"
  fi
  command -v curl >/dev/null 2>&1 || die "curl no está disponible"
  command -v python3 >/dev/null 2>&1 || die "python3 no está disponible (se usa para descomprimir)"

  INSTALL_TMP=$(mktemp -d "$LIB_DIR/.download.XXXXXX")
  say "descargando restic $RESTIC_VERSION ..."
  if ! curl -fsSL --retry 3 --connect-timeout 20 -o "$INSTALL_TMP/restic.bz2" "$RESTIC_URL"; then
    die "no se pudo descargar restic desde $RESTIC_URL"
  fi
  if [[ "$(sha256_of "$INSTALL_TMP/restic.bz2")" != "$RESTIC_ARCHIVE_SHA256" ]]; then
    die "SHA-256 del archivo de restic descargado NO coincide con el fijado; se aborta"
  fi
  python3 - "$INSTALL_TMP/restic.bz2" "$INSTALL_TMP/restic" <<'PY'
import bz2, shutil, sys
with bz2.open(sys.argv[1], "rb") as src, open(sys.argv[2], "wb") as dst:
    shutil.copyfileobj(src, dst)
PY
  if [[ "$(sha256_of "$INSTALL_TMP/restic")" != "$RESTIC_BINARY_SHA256" ]]; then
    die "SHA-256 del binario restic descomprimido NO coincide con el fijado; se aborta"
  fi
  install -m 755 -- "$INSTALL_TMP/restic" "$dest"
  rm -rf -- "$INSTALL_TMP"; INSTALL_TMP=""
  say "restic $RESTIC_VERSION instalado en $dest"
}

install_rclone() {
  local dest=$RCLONE_BIN
  mkdir -p -- "$(dirname -- "$dest")"

  if [[ -f $dest ]]; then
    local cur
    cur=$(sha256_of "$dest" 2>/dev/null || true)
    if [[ -x $dest && $cur == "$RCLONE_BINARY_SHA256" ]]; then
      say "rclone $RCLONE_VERSION ya instalado y verificado: $dest"
      return 0
    fi
    if (( NO_DOWNLOAD == 1 )); then
      if [[ -x $dest ]]; then
        warn "--no-download: $dest no coincide con el SHA-256 fijado; se usa el existente"
        return 0
      fi
      die "--no-download: $dest existe pero no es ejecutable"
    fi
    say "el rclone existente no coincide con el SHA-256 fijado; se reinstala"
  fi

  if (( NO_DOWNLOAD == 1 )); then
    die "--no-download: no existe $dest y no se descarga rclone $RCLONE_VERSION"
  fi
  command -v curl >/dev/null 2>&1 || die "curl no está disponible"
  command -v python3 >/dev/null 2>&1 || die "python3 no está disponible (se usa para descomprimir el zip)"

  INSTALL_TMP=$(mktemp -d "$LIB_DIR/.download.XXXXXX")
  say "descargando rclone $RCLONE_VERSION ..."
  if ! curl -fsSL --retry 3 --connect-timeout 20 -o "$INSTALL_TMP/rclone.zip" "$RCLONE_URL"; then
    die "no se pudo descargar rclone desde $RCLONE_URL"
  fi
  if [[ "$(sha256_of "$INSTALL_TMP/rclone.zip")" != "$RCLONE_ARCHIVE_SHA256" ]]; then
    die "SHA-256 del zip de rclone descargado NO coincide con el fijado; se aborta"
  fi
  python3 - "$INSTALL_TMP/rclone.zip" "$INSTALL_TMP/rclone" <<'PY'
import shutil, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as zf:
    names = [n for n in zf.namelist() if n.endswith("/rclone") and n.count("/") == 1]
    if not names:
        sys.exit("no se encontró el binario rclone dentro del zip")
    with zf.open(names[0]) as src, open(sys.argv[2], "wb") as dst:
        shutil.copyfileobj(src, dst)
PY
  if [[ "$(sha256_of "$INSTALL_TMP/rclone")" != "$RCLONE_BINARY_SHA256" ]]; then
    die "SHA-256 del binario rclone descomprimido NO coincide con el fijado; se aborta"
  fi
  install -m 755 -- "$INSTALL_TMP/rclone" "$dest"
  rm -rf -- "$INSTALL_TMP"; INSTALL_TMP=""
  say "rclone $RCLONE_VERSION instalado en $dest"
}

restic_repo_state() {
  local repo=$1 rc=0 out
  local -a args=(-r "$repo" --password-file "$RESTIC_PASSWORD_FILE")
  if [[ $repo == rclone:* ]]; then
    args+=(-o "rclone.program=$RCLONE_BIN")
  fi
  out=$("$RESTIC_BIN" "${args[@]}" cat config 2>&1) || rc=$?
  if (( rc == 0 )); then
    return 0
  fi
  if (( rc == 10 )) || [[ $out == *"does not exist"* || $out == *"directory not found"* || $out == *"not exist"* ]]; then
    return 10
  fi
  printf '%s\n' "$out" >&2
  return 1
}

ensure_repos() {
  local rc=0
  mkdir -p -- "$LOCAL_REPO"
  chmod 700 -- "$LOCAL_REPO" 2>/dev/null || true

  restic_repo_state "$LOCAL_REPO" || rc=$?
  if (( rc == 0 )); then
    say "repo restic local ya existe: $LOCAL_REPO"
  elif (( rc == 10 )); then
    say "inicializando repo restic local: $LOCAL_REPO"
    if ! "$RESTIC_BIN" -r "$LOCAL_REPO" --password-file "$RESTIC_PASSWORD_FILE" init; then
      die "restic init del repo local falló (revise RESTIC_PASSWORD_FILE)"
    fi
  else
    die "no se pudo consultar el repo local $LOCAL_REPO (revise RESTIC_PASSWORD_FILE y permisos)"
  fi

  rc=0
  restic_repo_state "$REMOTE_REPO" || rc=$?
  if (( rc == 0 )); then
    say "repo restic remoto ya existe: $REMOTE_REPO"
  elif (( rc == 10 )); then
    say "inicializando repo restic remoto (--copy-chunker-params --from-repo local): $REMOTE_REPO"
    local -a init_args=(-r "$REMOTE_REPO" --password-file "$RESTIC_PASSWORD_FILE")
    if [[ $REMOTE_REPO == rclone:* ]]; then
      init_args+=(-o "rclone.program=$RCLONE_BIN")
    fi
    if ! RESTIC_FROM_PASSWORD_FILE="$RESTIC_PASSWORD_FILE" "$RESTIC_BIN" "${init_args[@]}" \
        init --copy-chunker-params --from-repo "$LOCAL_REPO"; then
      die "restic init del repo remoto falló (revise RCLONE_CONFIG y el remoto $REMOTE_REPO)"
    fi
  else
    die "no se pudo consultar el repo remoto $REMOTE_REPO (revise RCLONE_CONFIG/rclone)"
  fi
}

install_units() {
  local src_dir="$SCRIPT_DIR/systemd"
  local dst_dir="$HOME/.config/systemd/user"
  local src base default_env custom_env line tmp
  [[ -d $src_dir ]] || die "no se encontró el directorio de units: $src_dir"
  mkdir -p -- "$dst_dir"

  default_env="Environment=TUTORIA_BACKUP_CONFIG=%h/.config/tutoria-backup/backup.env"
  custom_env="Environment=TUTORIA_BACKUP_CONFIG=$CFG"
  for src in "$src_dir"/*.service "$src_dir"/*.timer "$src_dir"/*.path; do
    if [[ ! -e $src ]]; then
      continue
    fi
    base=$(basename -- "$src")
    if [[ $CFG == "$HOME/.config/tutoria-backup/backup.env" ]]; then
      install_file "$src" "$dst_dir/$base" 644
    else
      tmp=$(mktemp "$dst_dir/.$base.XXXXXX")
      while IFS= read -r line || [[ -n $line ]]; do
        if [[ $line == "$default_env" ]]; then
          printf '%s\n' "$custom_env"
        else
          printf '%s\n' "$line"
        fi
      done < "$src" > "$tmp"
      chmod 644 -- "$tmp"
      mv -f -- "$tmp" "$dst_dir/$base"
    fi
  done
}

enable_timers() {
  local src base
  local -a timer_names=()
  for src in "$SCRIPT_DIR/systemd"/*.timer "$SCRIPT_DIR/systemd"/*.path; do
    if [[ -e $src ]]; then
      timer_names+=("$(basename -- "$src")")
    fi
  done
  if (( ${#timer_names[@]} == 0 )); then
    die "no se encontraron timers en $SCRIPT_DIR/systemd"
  fi

  command -v systemctl >/dev/null 2>&1 || die "systemctl no está disponible; use --skip-timers"
  if ! user_systemctl daemon-reload; then
    die "systemctl --user daemon-reload falló (¿sesión sin bus de usuario? pruebe --skip-timers)"
  fi
  if ! user_systemctl enable --now "${timer_names[@]}"; then
    die "no se pudieron habilitar los timers: ${timer_names[*]}"
  fi

  local out
  if out=$(user_systemctl list-timers --all --no-pager 2>&1); then
    printf '%s\n' "$out" | grep -E 'tutoria-(backup|backup-sync|restore-test)\.timer' || true
  else
    warn "no se pudo ejecutar systemctl --user list-timers: $out"
  fi
}

main() {
  local arg
  while (( $# > 0 )); do
    arg=$1
    case $arg in
      --skip-timers) SKIP_TIMERS=1; shift ;;
      --no-download) NO_DOWNLOAD=1; shift ;;
      -h|--help) usage; exit 0 ;;
      *) printf 'install.sh: opción desconocida: %s\n' "$arg" >&2; usage >&2; exit 2 ;;
    esac
  done

  trap cleanup_install EXIT

  if [[ -z ${HOME:-} ]]; then
    die "HOME no está definido"
  fi
  if [[ ${EUID:-$(id -u)} -eq 0 ]]; then
    warn "se está ejecutando como root; el diseño es systemd --user sin sudo para el usuario de la VM"
  fi

  LIB_DIR="$HOME/.local/lib/tutoria-backup"
  BIN_DIR="$HOME/.local/bin"
  CFG_DIR="$HOME/.config/tutoria-backup"
  STATE_DIR="$HOME/.local/state/tutoria-backup"
  REPO_DIR="$HOME/tutoria-backup-repo"

  # Comprobar el material de origen antes de tocar nada.
  local f
  for f in bin/lib.sh bin/tutoria-backup bin/counts.sql config/backup.env.example install.sh; do
    [[ -f "$SCRIPT_DIR/$f" ]] || die "falta el archivo de origen: $SCRIPT_DIR/$f"
  done
  [[ -d "$SCRIPT_DIR/systemd" ]] || die "falta el directorio de units: $SCRIPT_DIR/systemd"
  if [[ ! -f "$SCRIPT_DIR/bin/tutoria-restore-test" ]]; then
    warn "no está bin/tutoria-restore-test; su timer quedará instalado pero fallará hasta que exista"
  fi

  say "instalando Tutoría UNAS · respaldos en HOME=$HOME"
  mkdir -p -- "$BIN_DIR" "$LIB_DIR" "$CFG_DIR" "$STATE_DIR" "$STATE_DIR/tmp" "$REPO_DIR" "$HOME/.config/systemd/user"
  chmod 700 -- "$CFG_DIR" "$STATE_DIR" "$STATE_DIR/tmp" "$REPO_DIR" 2>/dev/null || true

  # 1) Copiar el programa a ~/.local/lib/tutoria-backup (idempotente).
  copy_tree "$SCRIPT_DIR/bin" "$LIB_DIR/bin"
  copy_tree "$SCRIPT_DIR/config" "$LIB_DIR/config"
  copy_tree "$SCRIPT_DIR/systemd" "$LIB_DIR/systemd"
  copy_tree "$SCRIPT_DIR/docs" "$LIB_DIR/docs"
  copy_tree "$SCRIPT_DIR/monitor" "$LIB_DIR/monitor"
  if [[ -f "$SCRIPT_DIR/README.md" ]]; then
    install_file "$SCRIPT_DIR/README.md" "$LIB_DIR/README.md" 644
  fi
  install_file "$SCRIPT_DIR/install.sh" "$LIB_DIR/install.sh" 700
  say "programa copiado en $LIB_DIR"

  # 2) Configuración: copiar el ejemplo solo si no existe la real.
  CFG=${TUTORIA_BACKUP_CONFIG:-$CFG_DIR/backup.env}
  # shellcheck disable=SC2088  # es un prefijo literal, no una expansión de tilde
  if [[ $CFG == '~/'* ]]; then
    CFG="$HOME/${CFG#\~/}"
  fi
  if [[ $CFG != /* ]]; then
    CFG="$PWD/$CFG"
  fi
  export TUTORIA_BACKUP_CONFIG="$CFG"

  if [[ ! -e $CFG ]]; then
    mkdir -p -- "$(dirname -- "$CFG")"
    local home_esc
    home_esc=$(printf '%s' "$HOME" | sed 's/[&|]/\\&/g')
    sed "s|/home/viceacademico|$home_esc|g" "$SCRIPT_DIR/config/backup.env.example" > "$CFG"
    chmod 600 -- "$CFG"
    say "configuración creada (600): $CFG"
  else
    chmod 600 -- "$CFG" 2>/dev/null || true
    say "configuración existente conservada: $CFG"
  fi

  # 3) Leer la configuración con el parser seguro (sin source/eval).
  # shellcheck source=bin/lib.sh
  source "$LIB_DIR/bin/lib.sh"
  tb_load_config
  say "configuración cargada: $TB_CONFIG_FILE"
  say "  proyecto: $PROJECT_DIR | repo local: $LOCAL_REPO"
  say "  repo remoto: $REMOTE_REPO"

  # 4) La contraseña de restic la provee el operador: nunca se pide ni se genera.
  if [[ ! -f $RESTIC_PASSWORD_FILE || ! -r $RESTIC_PASSWORD_FILE || ! -s $RESTIC_PASSWORD_FILE ]]; then
    cat >&2 <<EOF
ERROR: falta la contraseña de restic en RESTIC_PASSWORD_FILE=$RESTIC_PASSWORD_FILE
El instalador no pide ni genera contraseñas. Créela manualmente (600) y vuelva a ejecutar:
  install -d -m 700 "$(dirname -- "$RESTIC_PASSWORD_FILE")"
  ( umask 077; printf '%s\n' 'frase-larga-y-unica' > "$RESTIC_PASSWORD_FILE" )
  chmod 600 "$RESTIC_PASSWORD_FILE"
Si el repo ya existe, use la misma contraseña con la que se inicializó.
EOF
    exit 1
  fi
  local pw_mode
  pw_mode=$(stat -c %a -- "$RESTIC_PASSWORD_FILE" 2>/dev/null || true)
  if [[ $pw_mode != 600 && $pw_mode != 400 ]]; then
    warn "RESTIC_PASSWORD_FILE tiene permisos $pw_mode; se recomienda chmod 600"
  fi

  # 5) Si el remoto es rclone, su configuración debe existir (OAuth lo configura el operador).
  local rc_conf="$RCLONE_CONFIG"
  if [[ -z $rc_conf ]]; then
    rc_conf="$HOME/.config/rclone/rclone.conf"
  fi
  if [[ $REMOTE_REPO == rclone:* ]]; then
    if [[ ! -f $rc_conf ]]; then
      cat >&2 <<EOF
ERROR: REMOTE_REPO usa rclone pero no existe RCLONE_CONFIG=$rc_conf
Configure el remoto (por ejemplo 'gdrive') con OAuth antes de inicializar el repo remoto:
  $RCLONE_BIN --config "$rc_conf" config
y vuelva a ejecutar install.sh. Para probar sin red puede usar una configuración con
REMOTE_REPO/REMOTE_REPORTS locales y --no-download.
EOF
      exit 1
    fi
  fi

  # 6) Binarios fijados (SHA-256 obligatorio para lo descargado).
  if (( NO_DOWNLOAD == 1 )); then
    say "--no-download: no se descargan binarios; se usan los existentes"
  fi
  install_restic
  install_rclone
  [[ -x $RESTIC_BIN ]] || die "RESTIC_BIN no es ejecutable tras la instalación: $RESTIC_BIN"
  [[ -x $RCLONE_BIN ]] || die "RCLONE_BIN no es ejecutable tras la instalación: $RCLONE_BIN"

  tb_prepare_env

  # 7) Repos restic: solo init si no existen.
  ensure_repos

  # 8) Units systemd --user.
  install_units
  say "units copiadas en $HOME/.config/systemd/user"

  # 9) Directorio del panel administrativo y units/timers.
  if [[ -n ${PANEL_DIR:-} ]]; then
    mkdir -p -- "$PANEL_DIR/state" "$PANEL_DIR/requests"
    chmod 755 -- "$PANEL_DIR" "$PANEL_DIR/state" "$PANEL_DIR/requests" 2>/dev/null || true
    if [[ -x ${DOCKER_BIN:-} ]] && "$DOCKER_BIN" image inspect "${VOLUME_HELPER_IMAGE:-postgres:17-alpine}" >/dev/null 2>&1; then
      "$DOCKER_BIN" run --rm --pull never -v "$PANEL_DIR:/panel" "${VOLUME_HELPER_IMAGE:-postgres:17-alpine}" \
        chown 1654:1654 /panel/requests >/dev/null 2>&1 || true
    fi
    if [[ -x "$LIB_DIR/bin/tutoria-backup-panel-worker" ]]; then
      "$LIB_DIR/bin/tutoria-backup-panel-worker" refresh >/dev/null 2>&1 || true
    fi
  fi

  if (( SKIP_TIMERS == 1 )); then
    say "--skip-timers: no se ejecuta systemctl --user (daemon-reload/enable omitidos)"
  else
    enable_timers
    local linger
    linger=$(loginctl show-user "${USER:-$(id -un)}" -p Linger --value 2>/dev/null || true)
    if [[ $linger != yes ]]; then
      warn "linger no está activo para ${USER:-$(id -un)}; sin sesión abierta los timers de usuario no correrán (pida a TI: loginctl enable-linger ${USER:-$(id -un)})"
    fi
  fi

  say "instalación completada."
  printf '  configuración: %s\n' "$CFG"
  printf '  programa:      %s\n' "$LIB_DIR"
  printf '  restic:        %s\n' "$RESTIC_BIN"
  printf '  rclone:        %s\n' "$RCLONE_BIN"
  printf '  estado/logs:   %s\n' "$STATE_DIR"
  printf 'Siguiente paso: revisor y, si procede, ejecutar "tutoria-backup check --quick" y "tutoria-backup status".\n'
}

main "$@"
