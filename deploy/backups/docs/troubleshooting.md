# Diagnóstico y solución de problemas

Guía para interpretar fallos del respaldo externo y de `restore-test` sin tocar ni exponer secretos. Las claves de configuración, los códigos de salida y el esquema de los reportes están en [configuration.md](configuration.md); la recuperación completa, en [disaster-recovery.md](disaster-recovery.md).

## 1. Primeros pasos (siempre)

```bash
# Resumen legible del último estado y de pendientes:
tutoria-backup status
tutoria-backup status --json | jq .        # estado completo en JSON (incluye pending)

# Logs locales (JSON; no contienen contraseñas ni tokens):
tail -n 60 ~/.local/state/tutoria-backup/backup.log
tail -n 60 ~/.local/state/tutoria-backup/restore-test.log

# Qué ejecutó systemd y cuándo:
systemctl --user list-timers --all | grep tutoria
journalctl --user -u tutoria-backup.service -n 80 --no-pager
journalctl --user -u tutoria-restore-test.service -n 80 --no-pager
```

El código de salida de la última ejecución y el campo `result` (`OK`/`FAIL`) con `error` de `status.json` / `restore-status.json` suelen señalar la fase. `tutoria-backup status` **siempre sale 0**, así que para automatizar hay que leer `result`/`exit_code` del JSON (`status --json`); `tutoria-restore-test` sí devuelve su código. No ejecutes `cat` sobre `backup.env`, `rclone.conf`, `restic-password` ni `restore.pass`, ni uses `set -x` o `env` para depurar: pueden exponer secretos. Para comprobar permisos usa `ls -l` (no el contenido).

## 2. Códigos de salida

| Código | Significado | Dónde mirar | Qué hacer |
| --- | --- | --- | --- |
| 0 | Éxito | `status.json` / `restore-status.json` | — |
| 1 | Fallo interno inesperado (o limpieza no verificada en `restore-test`) | `backup.log`, `restore-test.log` | Revisar el log y el error; no es un resultado de negocio |
| 2 | Configuración inválida o incompleta; argumentos inválidos | `backup.env`, error en el log | Corregir sintaxis/valor; comparar con `config/backup.env.example`; volver a ejecutar `tutoria-backup status` |
| 3 | Lock: ya hay una ejecución en curso (backup o `restore-test`) | `pgrep -af 'tutoria-backup|tutoria-restore-test|restic'`, log | Esperar a que termine; no lanzar `run`/`sync`/`prune`/`check` en paralelo; ver «Lock» |
| 4 | Poco espacio libre en disco | `df -h`, `du -sh` del repo local y del staging | Liberar espacio; `prune --dry-run` y luego `prune`; no borrar el repo remoto |
| 5 | Falló `pg_dump` o la lectura de la base | `docker compose ps db`, logs de `db`, `backup.log` | Comprobar PostgreSQL, disco y `.env`; reintentar |
| 6 | Falló el backup local en restic | `restic snapshots`, `restic check` local, permisos | Revisar repo local, contraseña y espacio; reintentar |
| 7 | Falló la copia/subida al remoto, el acceso al snapshot remoto o la publicación del reporte | `rclone lsd`, `rclone about`, red, cuota | El snapshot local queda `pending`; `tutoria-backup sync`; ver cuota/red. En `restore-test`: snapshot inexistente/descarga o reporte no publicado |
| 8 | Autenticación fallida (OAuth de Drive o contraseña de restic) | `rclone lsd gdrive:...`, `backup.log` | Reautorizar el remote `gdrive`; comprobar `RESTIC_PASSWORD_FILE`; ver [disaster-recovery.md §3](disaster-recovery.md#3-pérdida-o-rotación-de-credenciales-oauth-rclone) |
| 9 | Verificación de integridad falló (restic, SHA-256, gzip o conteos) | `tutoria-backup check`, `restore-test.log`, `status.json` | No podar; localizar repo afectado; `check --read-data`; ver «Integridad» |
| 10 | Falló o se bloqueó la retención (`forget --prune` o `prune` con `pending`) | `backup.log`, `prune --dry-run`, `pending.json` | Ejecutar `tutoria-backup sync` si hay pending; reintentar `tutoria-backup prune`; revisar lock/red; no afecta a los datos ya respaldados |
| 11 | `restore-test`: falló PostgreSQL efímero o la carga del dump | `restore-test.log`, `restore-status.json` | Ver «restore-test»; revisar disco, imagen `postgres:17-alpine`, integridad del snapshot |
| 12 | `restore-test`: la API no respondió `/health/ready` | `restore-test.log`, `restore-status.json` | Ver «restore-test»; comprobar imagen `tutoria-unas-api:latest`, variables y timeout |

`run` devuelve el primer código de fallo de su fase; guarda el detalle en `status.json`. `restore-test` escribe su propio `restore-status.json` y no modifica el estado del backup. Otros códigos: `130`/`143`/`129` si `tutoria-backup` se interrumpe por señal; `restore-test` puede devolver `1` (fallo interno o limpieza no verificada), `7` (snapshot remoto/descarga/publicación del reporte), `8` (auth) o `9` (integridad o conteos) además de 2, 3, 11 y 12. `prune` devuelve `8` si el fallo es de autenticación y `10` en el resto de fallos de retención.

## 3. Tabla síntoma → causa → solución

| Síntoma | Causa probable | Solución |
| --- | --- | --- |
| `tutoria-backup` sale con 2 o «config inválida» | `backup.env` ausente, variable desconocida, comillas sin cerrar o valor no permitido | Revisar el mensaje del log; copiar de nuevo `config/backup.env.example`; formato `CLAVE=valor` (sin `export`, sin `source`, sin comandos); `chmod 600` |
| `invalid_grant`, `token expired`, `401 Unauthorized`, código 8 | Refresh token revocado/caducado o cliente OAuth cambiado | Reautorizar con `rclone config reconnect gdrive:` usando el token de `rclone authorize "drive"`; probar `rclone lsd gdrive:UNAS-TUTORIA-BACKUPS`; `tutoria-backup sync` |
| `403 rateLimitExceeded`, `userRateLimitExceeded`, `429`, `quota exceeded` | Cliente OAuth compartido de rclone limitado, o cuota de Drive llena | `rclone about gdrive:`; no reintentar en bucle; esperar y ejecutar `tutoria-backup sync`; si es cuota, liberar espacio o ajustar retención; migrar a cliente OAuth propio (ver DR §3) |
| `storageQuotaExceeded` / cuota de Drive cerca del 100 % | La cuenta `drive.tutoria@unas.edu.pe` se quedó sin espacio | `rclone about gdrive:`; revisar `status.json` y alertas; ampliar cuota o reducir retención; no borrar el último snapshot bueno |
| Snapshot local creado pero no aparece en Drive; `result: FAIL` y `pending: true` en `status.json` | Falló la copia remota (red, auth, cuota, API) o no se pudo publicar `status.json` | Es el comportamiento esperado: el snapshot local y `pending.json` se conservan y `sync` horario reintenta; ejecutar `tutoria-backup sync` tras corregir la causa; `status` debe pasar a `result: OK` y `pending: false` |
| `pending` no se limpia nunca | Fallo persistente de red/OAuth/cuota o `sync` no corre | Revisar `systemctl --user list-timers`, `journalctl --user -u tutoria-backup-sync.service`, `rclone lsd ...`; corregir y ejecutar `sync` a mano |
| Lock (código 3) o «repository is already locked» | Otra ejecución en curso (`run`, `sync`, `prune` o `check`) o proceso murió dejando lock | `pgrep -af 'tutoria-backup|restic'`; esperar; si no hay proceso, revisar el lock en el estado local y retirarlo solo con certeza; en restic remoto, `restic -r <repo> unlock` solo si no hay otro proceso usando el repo |
| Código 4 o «espacio insuficiente» | Disco de la VM lleno (staging, repo local, imágenes, backups locales) | `df -h ~`; `du -sh ~/tutoria-backup-repo ~/.local/state/tutoria-backup ~/tutoria/backups`; `tutoria-backup prune --dry-run` y `prune`; limpiar staging huérfano si no hay proceso; no borrar el remoto |
| Código 5 o `pg_dump` falla | PostgreSQL caído, sin espacio, credenciales de `.env` cambiadas, muchas conexiones | `docker compose ps db`; `docker compose logs --tail 80 db`; `docker compose exec -T db pg_isready -U tutoria_app -d tutoria_unas`; levantar `db` (`docker compose up -d db`); comprobar espacio; reintentar `run` |
| Código 6 o falla `restic backup` local | Repo local bloqueado/corrupto, contraseña incorrecta, permisos o disco | `ls -ld ~/tutoria-backup-repo`; `restic -r ~/tutoria-backup-repo snapshots --no-lock`; `restic -r ~/tutoria-backup-repo check`; verificar `RESTIC_PASSWORD_FILE` (sin imprimirla); corregir y reintentar |
| Código 7 o error de `rclone`/red al copiar | Sin salida a Internet, DNS, proxy, `rclone.conf` mal, límite de Drive | `rclone lsd gdrive:UNAS-TUTORIA-BACKUPS`; `rclone about gdrive:`; revisar `rclone.conf` y permisos; esperar y `tutoria-backup sync`; ver códigos 8 y cuota |
| Código 9, `restic check` con errores o conteos/SHA-256 que no coinciden | Daño en packs/índices de un repo; fallo de disco o copia incompleta; dump tomado mientras cambiaba la base | No podar ni borrar snapshots; `tutoria-backup check --quick` y luego `check --read-data`; si el daño es local, restaurar desde remoto; si es remoto, conservar el local y abrir incidente |
| Código 10, falla `forget --prune` o `prune` bloqueado | Repo bloqueado, red, auth no reconocida, o `pending` presente | Si hay `pending`: `tutoria-backup sync`. `tutoria-backup prune --dry-run`; corregir la causa; `tutoria-backup prune`; no es urgente: los snapshots existentes siguen ahí |
| `restore-test` código 11 | No arrancó el PostgreSQL efímero, falta la imagen o falló `pg_restore` | Ver `restore-test.log` y `restore-status.json`; `df -h`; `docker image ls postgres:17-alpine`; si falta la imagen, `docker pull postgres:17-alpine`; validar el snapshot con `check`; ejecutar `tutoria-restore-test` a mano |
| `restore-test` código 12 | La API efímera no llegó a `/health/ready` 200 a tiempo (imagen, red `--internal`, keys, env) | `docker image ls tutoria-unas-api:latest`; si falta, `docker compose build api`; revisar `restore-test.log`, `restore-status.json`, `health_ready` y el timeout (`RESTORE_API_TIMEOUT_SECONDS`); reintentar |
| `restore-test` código 7 u 8 | Snapshot remoto inexistente/descarga fallida, reporte no publicado, o auth | Revisar `restore-status.json` (`report_upload`, `error`); probar `rclone lsd`/`restic snapshots --no-lock`; reautorizar o reintentar; si la prueba fue OK pero falló la publicación, el estado local queda `FAIL` y se puede relanzar |
| `restore-test` código 9 | `manifest.json`/SHA-256/tamaño/gzip o los 8 conteos no coinciden | No usar ese snapshot para recuperar; `tutoria-backup check`; probar otro snapshot; revisar disco y logs |
| `restore-status.json` ausente o viejo | El timer de restore-test no corre o falla antes de escribir | `systemctl --user list-timers --all`; `journalctl --user -u tutoria-restore-test.service`; ejecutar `tutoria-restore-test` manualmente |
| Alerta de «sin éxito > 26 h» | `status.json` no se actualizó en Drive (run/sync fallan o la VM está apagada) | Revisar la VM, `status` local, `journalctl`, salida a Internet y `rclone`; tras corregir, `run` o `sync` y comprobar que el reporte llega a `production/reports` |
| Alerta de cuota 80 % / 90 % | Crecimiento del repo remoto o de la cuenta; umbral en Script Properties | `rclone about gdrive:`; ver [storage-projection.md](storage-projection.md); liberar espacio ajeno a los backups o ampliar cuota; no borrar snapshots a mano; ajustar `QUOTA_WARN`/`QUOTA_CRIT` solo con criterio |
| Alerta de `restore_test` fallido | Códigos 7/8/9/11/12, manifiesto/conteos no coinciden, o reporte ausente/corrupto | Ver `restore-status.json` (`result`, `exit_code`, `error`, `report_upload`) y `restore-test.log`; corregir la causa (imagen, disco, integridad, auth); ejecutar `tutoria-restore-test`; no ignorar el aviso |
| `manifest.json` o conteos no coinciden | Dump y conteos tomados en momentos distintos (cambios durante la ejecución), corrupción o archivo alterado | Repetir `tutoria-backup run`; si persiste, `tutoria-backup check`, revisar disco y logs; no podar hasta entender; `restore-test` debe volver a pasar |
| SHA-256 no coincide al restaurar | Archivo dañado en el snapshot o restaurado a medias | Verificar con `restic check --read-data-subset=5%`; probar otro snapshot; no usar ese payload en producción |
| Los timers no se ejecutan | `linger` desactivado, timers no habilitados, error de unit o VM apagada | `loginctl show-user "$USER" -p Linger` (debe ser `yes`); `systemctl --user list-timers --all`; `systemctl --user status tutoria-backup.timer`; habilitar con `systemctl --user enable --now ...`; `sudo loginctl enable-linger "$USER"` |
| Horario desfasado ~5 h | Zona horaria: VM en UTC y timer interpretado en UTC, o VM malzonificada | `timedatectl`; los timers se definen en `America/Lima`; comprobar la próxima ejecución con `systemctl --user list-timers`; no cambiar la hora del sistema a mano |
| El timer no recupera una ejecución perdida | `Persistent` no activo o unit no recargada | `systemctl --user cat tutoria-backup.timer` (`Persistent=true`); `systemctl --user daemon-reload`; reinstalar units con `install.sh` |
| «Permission denied» en scripts, config o estado | Archivos con permisos incorrectos o dueño distinto | `ls -ld ~/.config/tutoria-backup ~/.local/state/tutoria-backup`; `backup.env`, contraseñas y `rclone.conf` en `600`; directorios en `700`; `~/.local/bin/restic` y `rclone` ejecutables; no usar `chmod 777` |
| `restic: command not found` o versión incorrecta | `~/.local/bin` fuera del PATH o instalación incompleta | `export PATH="$HOME/.local/bin:$PATH"`; `restic version` (0.20.0) y `rclone version` (1.76.1); reejecutar `./deploy/backups/install.sh --no-download` si ya están descargados |
| Docker rootless no responde | `docker.service` de usuario caído, `DOCKER_HOST`/`XDG_RUNTIME_DIR` sin definir | `systemctl --user status docker`; `export XDG_RUNTIME_DIR=/run/user/$(id -u) DOCKER_HOST=unix:///run/user/$(id -u)/docker.sock`; `systemctl --user restart docker`; `docker info` |
| `restore-test` no encuentra `tutoria-unas-api:latest` | Imagen no construida en la VM (o podada) | `docker image ls tutoria-unas-api`; `cd ~/tutoria && docker compose build api`; reintentar |
| `restic` remoto «already locked» tras un corte | Lock huérfano en el repo remoto | Confirmar que no hay ningún proceso local usando el repo; `restic -r rclone:gdrive:.../production/restic unlock`; si persiste, revisar procesos y locks en Drive antes de forzar |
| El Apps Script no envía correos | `setup()` no ejecutado, sin autorización, disparador ausente, `INITIAL_GRACE_HOURS` activo, error o dedupe diario | Abrir el proyecto en script.google.com (cuenta dueña del Drive), revisar «Ejecuciones», ejecutar `setup()` y luego `checkBackups()`; enviar prueba con `testAlert()`; comprobar `ALERT_EMAIL`; el dedupe diario (`ALERT_LEDGER_V1`) solo envía una alerta por condición y día (usar `clearAlertLedger()` si hace falta) |
| Alerta `monitor_error` | Excepción inesperada en el Apps Script (permisos, propiedad inválida, Drive inaccesible) | Revisar «Ejecuciones» del proyecto y el correo de alerta; corregir la propiedad o el permiso; volver a ejecutar `setup()` si faltan propiedades; `testAlert()` |
| Alerta `restore_test` por antigüedad (> 8 días) sin fallo reciente | `restore-test` no corre o no publica su reporte | `systemctl --user list-timers --all`; `journalctl --user -u tutoria-restore-test.service`; ejecutar `tutoria-restore-test` y comprobar `restore-status.json` y su subida a Drive; ajustar `RESTORE_STALE_DAYS` solo si la cadencia cambia de verdad |
| No llega el correo de alerta a `drive.tutoria@unas.edu.pe` | Filtro/spam, `ALERT_EMAIL` incorrecto, cuota diaria de `MailApp` agotada o el monitor no lee los reportes | Revisar spam y la cuenta destinataria; comprobar `ALERT_EMAIL` en Script Properties; que `status.json` y `restore-status.json` existen en `production/reports/` y son los más recientes por nombre; revisar ejecuciones y `testAlert()` |
| `check --read-data` tarda mucho o agota cuota/red | Verifica todos los blobs: es normal que sea pesado | Ejecutarlo con moderación (`--quick` o `--read-data-subset=5%`); no lanzarlo durante `run`; para verificación completa, programarlo fuera de hora |
| Logs o estado crecen sin control | Staging huérfano o logs sin rotación | Ver [configuration.md](configuration.md) (logs y rotación); limpiar staging solo si no hay ejecución en curso; no borrar `status.json`/`restore-status.json` |

## 4. Diagnóstico por fase

### 4.1 Backup local (`run`)

```bash
# ¿Está el stack sano?
cd ~/tutoria && docker compose ps
docker compose exec -T db pg_isready -U tutoria_app -d tutoria_unas
# Prueba de dump manual (sin escribir en producción):
docker compose exec -T db pg_dump -U tutoria_app -d tutoria_unas -Fc -Z0 | wc -c
# Espacio y estado:
df -h "$HOME"
ls -lh ~/.local/state/tutoria-backup/
# Repositorios:
restic -r "$HOME/tutoria-backup-repo" snapshots --no-lock
RESTIC_REPOSITORY='rclone:gdrive:UNAS-TUTORIA-BACKUPS/production/restic' restic snapshots --no-lock
```

### 4.2 Subida y cuota

```bash
rclone about gdrive: --json 2>/dev/null || rclone about gdrive:
rclone lsd gdrive:UNAS-TUTORIA-BACKUPS/production
tutoria-backup status
tutoria-backup sync        # reintenta pending; es idempotente
```

### 4.3 Integridad y restauración

```bash
tutoria-backup check --quick
# Muestra de datos (más ligero que --read-data):
RESTIC_REPOSITORY='rclone:gdrive:UNAS-TUTORIA-BACKUPS/production/restic' restic check --read-data-subset=5% --no-lock
# Restauración de prueba completa (no toca producción; --snapshot ID para probar uno concreto):
~/.local/lib/tutoria-backup/bin/tutoria-restore-test
cat ~/.local/state/tutoria-backup/restore-status.json | jq '{result, exit_code, rto_seconds, error}'
```

### 4.4 Timers y sistema

```bash
loginctl show-user "$USER" -p Linger
timedatectl
systemctl --user list-timers --all | grep tutoria
systemctl --user status tutoria-backup.timer tutoria-backup-sync.timer tutoria-restore-test.timer --no-pager
journalctl --user -u tutoria-backup.service -n 100 --no-pager
```

## 5. Errores concretos y qué significan

- **`invalid_grant`**: el refresh token ya no es válido (revocado, contraseña cambiada, cliente modificado). Reautorizar; no es un fallo de restic.
- **`rateLimitExceeded` / `userRateLimitExceeded`**: límite de la API de Drive, más probable con el cliente OAuth compartido de rclone. Respetar la espera; no aumentar la frecuencia de `sync`; planificar cliente propio.
- **`repository is already locked`**: otro proceso restic está trabajando o quedó un lock huérfano. No borrar locks a ciegas.
- **`wrong password` / `ciphertext ...`**: la frase de restic no corresponde al repo o el archivo tiene un salto de línea de más. Revisar `RESTIC_PASSWORD_FILE`; no cambiarlo durante una recuperación.
- **`repository does not exist`**: remote o ruta mal escritos, o repo aún no inicializado. Confirmar `RESTIC_REPOSITORY`/remote `gdrive`; si es la primera instalación, inicializar.
- **`config` / código 2**: el parser seguro rechaza la línea; casi siempre por `export`, comillas raras, `$()` o una clave desconocida.
- **`database.counts` no coincide**: el dump y los conteos se tomaron en momentos distintos o hubo cambios durante la ejecución; repetir `run`. Si es sistemático, revisar el orden de captura y la integridad del disco.

## 6. Escalada

Si hay daño en el repo remoto, borrado de archivos en Drive, sospecha de compromiso o pérdida de la VM: seguir [disaster-recovery.md](disaster-recovery.md) y **no** podar ni reintentar `prune` hasta recuperar y verificar. Para dudas de dimensionamiento, ver [storage-projection.md](storage-projection.md).
