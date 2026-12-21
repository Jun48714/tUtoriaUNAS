# Pruebas de respaldos (`deploy/backups/tests/`)

Suite de verificación para `tutoria-backup`, `tutoria-restore-test`, `install.sh` y el flujo contra Google Drive.

## 1. Suite sintética y análisis estático (`run-tests.sh`)

Ejecuta 10 pruebas aisladas en un directorio temporal (`/tmp/tutoria-backup-tests.*`), usando `restic` real (`0.20.0`), `jq`, `shellcheck` y stubs para `docker` y `rclone` (no toca la base de producción ni Google Drive):

```bash
bash deploy/backups/tests/run-tests.sh
```

Opciones útiles:
- `-k <patrón>`: filtra pruebas por nombre (p. ej. `-k 04-red`).
- `--list`: lista los casos disponibles.
- `--skip-shellcheck`: omite la prueba `10-shellcheck`.
- `REQUIRE_SHELLCHECK=1`: falla si `shellcheck` no está instalado.

Casos cubiertos:
1. `01-config-invalida`: rechazo de claves fuera de lista blanca, caracteres inseguros y rutas relativas.
2. `02-lock-concurrente`: bloqueo no bloqueante ante ejecuciones simultáneas (`exit 3`).
3. `03-disco-insuficiente`: aborto limpio antes de `pg_dump` (`exit 4`).
4. `04-red-pending-sync`: caída de remoto → snapshot local + `pending.json` (`exit 7`) → bloqueo de `prune` → recuperación con `sync`.
5. `05-auth-invalida`: detección de `invalid_grant` / OAuth (`exit 8`) sin borrar `pending.json`.
6. `06-backup-corrupto`: corrupción de un pack → `check --read-data` falla (`exit 9`) y detiene `prune`.
7. `07-sigterm`: interrupción con `SIGTERM` (`exit 143`), limpieza de staging/hijos y registro en `status.json`.
8. `08-retencion-fallo`: fallo de `forget` (`exit 10`) sin pérdida de snapshots.
9. `09-retencion-time-dryrun`: simulación `--dry-run`, `--time` y oráculo de retención GFS.
10. `10-shellcheck`: validación con `shellcheck -x -S warning` sobre todos los scripts.

## 2. Prueba end-to-end contra Google Drive (`e2e-gdrive.sh`)

Ejecuta un ciclo completo real (respaldo de fixtures sintéticos → copia a Google Drive → verificación `check --read-data` → `restore` + verificación SHA-256 → `prune --dry-run` → limpieza) **exclusivamente** bajo `UNAS-TUTORIA-BACKUPS/testing/`.

El script rechaza ejecutarse si cualquier ruta apunta a `production`.

```bash
bash deploy/backups/tests/e2e-gdrive.sh
```
