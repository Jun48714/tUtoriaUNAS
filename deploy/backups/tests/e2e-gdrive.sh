#!/usr/bin/env bash
# e2e-gdrive.sh — prueba end-to-end contra UNAS-TUTORIA-BACKUPS/testing/ en Google Drive.
# Nunca toca production/ ni la base de datos real: usa un repo local temporal y datos sintéticos.
set -Eeuo pipefail

SCRIPT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
BACKUP_DIR=$(cd -- "$SCRIPT_DIR/.." && pwd -P)
# shellcheck source=../bin/lib.sh
source "$BACKUP_DIR/bin/lib.sh"

RESTIC_BIN=${RESTIC_BIN:-$HOME/.local/bin/restic}
RCLONE_BIN=${RCLONE_BIN:-$HOME/.local/bin/rclone}
RCLONE_CONFIG=${RCLONE_CONFIG:-$HOME/.config/rclone/rclone.conf}
RCLONE_REMOTE=${RCLONE_REMOTE:-gdrive}
REMOTE_TEST_BASE="${RCLONE_REMOTE}:UNAS-TUTORIA-BACKUPS/testing"
REMOTE_TEST_REPO="rclone:${REMOTE_TEST_BASE}/restic"
REMOTE_TEST_REPORTS="${REMOTE_TEST_BASE}/reports"

case "$REMOTE_TEST_REPO|$REMOTE_TEST_REPORTS" in
  *production*)
    printf 'ERROR: e2e-gdrive.sh rechaza cualquier ruta que contenga "production"\n' >&2
    exit 2
    ;;
esac

[[ -x $RESTIC_BIN ]] || { printf 'ERROR: no se encontró restic ejecutable en %s\n' "$RESTIC_BIN" >&2; exit 2; }
[[ -x $RCLONE_BIN ]] || { printf 'ERROR: no se encontró rclone ejecutable en %s\n' "$RCLONE_BIN" >&2; exit 2; }
[[ -r $RCLONE_CONFIG ]] || { printf 'ERROR: no se encontró RCLONE_CONFIG legible en %s\n' "$RCLONE_CONFIG" >&2; exit 2; }
command -v jq >/dev/null 2>&1 || { printf 'ERROR: jq es obligatorio\n' >&2; exit 2; }

TMP_E2E=$(mktemp -d "${TMPDIR:-/tmp}/tutoria-e2e-gdrive.XXXXXX")
chmod 700 "$TMP_E2E"
LOCAL_REPO="$TMP_E2E/local-repo"
PASS_FILE="$TMP_E2E/restic-pass"
PAYLOAD_DIR="$TMP_E2E/payload"
RESTORE_DIR="$TMP_E2E/restore"
CREATED_REMOTE_SNAP=""

cleanup_e2e() {
  local rc=$?
  set +e
  if [[ -n ${CREATED_REMOTE_SNAP:-} ]]; then
    RESTIC_PASSWORD_FILE="$PASS_FILE" RCLONE_CONFIG="$RCLONE_CONFIG" \
      "$RESTIC_BIN" -r "$REMOTE_TEST_REPO" -o "rclone.program=$RCLONE_BIN" \
      forget --prune "$CREATED_REMOTE_SNAP" >/dev/null 2>&1 || true
  fi
  RCLONE_CONFIG="$RCLONE_CONFIG" "$RCLONE_BIN" deletefile "${REMOTE_TEST_REPORTS}/e2e-status.json" >/dev/null 2>&1 || true
  rm -rf -- "$TMP_E2E"
  exit "$rc"
}
trap cleanup_e2e EXIT INT TERM HUP

printf 'e2e-synthetic-pass-%s-%s\n' "$$" "$(date -u +%Y%m%dT%H%M%SZ)" > "$PASS_FILE"
chmod 600 "$PASS_FILE"
mkdir -p "$PAYLOAD_DIR" "$RESTORE_DIR"

cp -- "$SCRIPT_DIR/fixtures/database.dump" "$PAYLOAD_DIR/database.dump"
cp -- "$SCRIPT_DIR/fixtures/counts.json" "$PAYLOAD_DIR/counts.json"
EXPECTED_SHA=$(sha256sum -- "$PAYLOAD_DIR/database.dump" | awk '{print $1}')

export RESTIC_PASSWORD_FILE="$PASS_FILE"
export RESTIC_FROM_PASSWORD_FILE="$PASS_FILE"
export RCLONE_CONFIG
export TZ=UTC

printf '==> 1/6 Inicializando repo local temporal y verificando %s\n' "$REMOTE_TEST_REPO"
"$RESTIC_BIN" -r "$LOCAL_REPO" init >/dev/null

if ! "$RESTIC_BIN" -r "$REMOTE_TEST_REPO" -o "rclone.program=$RCLONE_BIN" cat config >/dev/null 2>&1; then
  "$RESTIC_BIN" -r "$REMOTE_TEST_REPO" -o "rclone.program=$RCLONE_BIN" init --copy-chunker-params --from-repo "$LOCAL_REPO" >/dev/null
else
  # Alinear chunker-params creando el local desde el remoto si testing/restic ya existía.
  rm -rf -- "$LOCAL_REPO"
  "$RESTIC_BIN" -r "$LOCAL_REPO" init --copy-chunker-params --from-repo "$REMOTE_TEST_REPO" -o "rclone.program=$RCLONE_BIN" >/dev/null
fi

printf '==> 2/6 Ejecutando restic backup local sintético\n'
LOCAL_SNAP=$("$RESTIC_BIN" -r "$LOCAL_REPO" backup --json --tag e2e-test "$PAYLOAD_DIR" \
  | jq -r 'select(.message_type=="summary") | .snapshot_id')
[[ -n $LOCAL_SNAP && $LOCAL_SNAP != "null" ]] || { printf 'ERROR: no se obtuvo snapshot local\n' >&2; exit 1; }

printf '==> 3/6 Copiando snapshot a Google Drive (%s)\n' "$REMOTE_TEST_REPO"
"$RESTIC_BIN" -r "$REMOTE_TEST_REPO" -o "rclone.program=$RCLONE_BIN" \
  copy --from-repo "$LOCAL_REPO" "$LOCAL_SNAP" >/dev/null

CREATED_REMOTE_SNAP=$("$RESTIC_BIN" -r "$REMOTE_TEST_REPO" -o "rclone.program=$RCLONE_BIN" snapshots --json \
  | jq -r --arg orig "$LOCAL_SNAP" 'map(select(.original == $orig)) | last | .id // empty')
[[ -n $CREATED_REMOTE_SNAP ]] || { printf 'ERROR: no se encontró el snapshot copiado en Drive\n' >&2; exit 1; }

printf '==> 4/6 Verificando integridad remota (restic check --read-data) y restore\n'
"$RESTIC_BIN" -r "$REMOTE_TEST_REPO" -o "rclone.program=$RCLONE_BIN" check --read-data >/dev/null
"$RESTIC_BIN" -r "$REMOTE_TEST_REPO" -o "rclone.program=$RCLONE_BIN" restore "$CREATED_REMOTE_SNAP" --target "$RESTORE_DIR" >/dev/null

RESTORED_DUMP=$(find "$RESTORE_DIR" -type f -name "database.dump" | head -n 1)
[[ -n $RESTORED_DUMP ]] || { printf 'ERROR: database.dump no apareció en la restauración\n' >&2; exit 1; }
ACTUAL_SHA=$(sha256sum -- "$RESTORED_DUMP" | awk '{print $1}')
if [[ $ACTUAL_SHA != "$EXPECTED_SHA" ]]; then
  printf 'ERROR: SHA-256 distinto en restore (esperado=%s, actual=%s)\n' "$EXPECTED_SHA" "$ACTUAL_SHA" >&2
  exit 1
fi

printf '==> 5/6 Simulando retención (--dry-run) y publicando reporte e2e en testing/reports\n'
"$RESTIC_BIN" -r "$REMOTE_TEST_REPO" -o "rclone.program=$RCLONE_BIN" \
  forget --dry-run --keep-daily 1 --tag e2e-test >/dev/null
jq -cn --arg ts "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --arg snap "$CREATED_REMOTE_SNAP" --arg sha "$ACTUAL_SHA" \
  '{ts:$ts, result:"OK", snapshot_id:$snap, sha256:$sha}' > "$TMP_E2E/e2e-status.json"
"$RCLONE_BIN" copyto "$TMP_E2E/e2e-status.json" "${REMOTE_TEST_REPORTS}/e2e-status.json" >/dev/null

printf '==> 6/6 Limpiando snapshot de prueba en Drive (cleanup al salir)\n'
printf 'E2E Google Drive testing/ OK (snapshot=%s, sha256=%s)\n' "$CREATED_REMOTE_SNAP" "$ACTUAL_SHA"
