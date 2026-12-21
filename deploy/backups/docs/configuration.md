# Configuración del respaldo externo

Este documento describe el archivo `backup.env`, todas sus claves y valores por defecto, los secretos y permisos, el OAuth de rclone, la custodia, los timers, los logs, los códigos de salida y los reportes JSON. Para la operación diaria y la instalación, ver [README](../README.md); para recuperación, [disaster-recovery.md](disaster-recovery.md).

## 1. Archivo y forma de carga

- **Ruta por defecto**: `~/.config/tutoria-backup/backup.env` (directorio `~/.config/tutoria-backup` con permisos `700`; archivo `600`). En la VM: `/home/viceacademico/.config/tutoria-backup/backup.env`.
- **Ruta alternativa**: variable de entorno `TUTORIA_BACKUP_CONFIG=/ruta/a/otro.env` (o `$XDG_CONFIG_HOME/tutoria-backup/backup.env` si `XDG_CONFIG_HOME` está definido). Útil para pruebas y para el archivo de ejemplo; debe ser un archivo legible y existente (si no, código 2).
- **Plantilla comentada**: [`config/backup.env.example`](../config/backup.env.example); `install.sh` la copia a la ruta por defecto si no existe.
- **Parser seguro**: el archivo **no se ejecuta con `source`**. Se lee línea a línea:
  - una línea por clave, formato `CLAVE=valor`; líneas en blanco y comentarios que empiezan por `#` se ignoran;
  - las claves deben estar en la lista blanca (tabla siguiente); una clave desconocida, una línea sin `=` o un valor con caracteres no permitidos produce error de configuración (código 2) con el número de línea;
  - se admiten comillas simples o dobles alrededor del valor (se quitan); no hay expansión de variables (`$HOME`, `~`) ni sustitución de comandos; use rutas **absolutas literales** (por ejemplo `/home/viceacademico/tutoria`);
  - se prohíben caracteres de control y metacaracteres de shell (`$`, backtick, `;`, `|`, `&`, `<`, `>`, `\`, comillas, llaves, paréntesis, `!`, `*`, `?`, corchetes);
  - los valores numéricos se validan como enteros no negativos y algunos tienen mínimo (indicado en la tabla); las rutas marcadas como absolutas deben empezar por `/`;
  - **precedencia**: valores por defecto embebidos < variables de entorno < archivo. Es decir, el archivo gana sobre una variable de entorno del mismo nombre; para probar otros valores use `TUTORIA_BACKUP_CONFIG` con otro archivo.
- **No** edite `backup.env` con `export`, `$()`, backticks ni variables de shell: no funciona y el script lo rechaza. Tras editarlo, `chmod 600` y valide con `tutoria-backup status` (ver §10).

## 2. Claves de configuración

Todas las claves son opcionales en el archivo (se aplican los defaults). `$HOME` representa el home del usuario que ejecuta (`/home/viceacademico` en la VM).

### 2.1 Proyecto y base de datos

| Clave | Default | Descripción |
| --- | --- | --- |
| `PROJECT_DIR` | `$HOME/tutoria` | Directorio del proyecto Compose de Tutoría UNAS. Ruta absoluta. |
| `COMPOSE_FILE` | vacío → `$PROJECT_DIR/docker-compose.yml` | Archivo Compose a usar. Ruta absoluta. |
| `COMPOSE_PROJECT` | `tutoria` | Nombre del proyecto Compose (prefijo de contenedores `tutoria-…` y volúmenes `tutoria_…`, p. ej. `tutoria_keys`). |
| `DB_SERVICE` | `db` | Servicio Compose de PostgreSQL. |
| `DB_NAME` | `tutoria_unas` | Base de datos que se respalda. |
| `DB_USER` | `tutoria_app` | Usuario de PostgreSQL para `pg_dump`, `pg_restore` y conteos. |
| `ENV_FILE` | vacío → `$PROJECT_DIR/.env` | `.env` de la aplicación; se guarda como `payload/env` (cifrado dentro del snapshot). Ruta absoluta. |
| `KEYS_VOLUME` | `tutoria_keys` | Volumen Docker de claves de Data Protection; se empaqueta en `payload/keys.tar.gz`. |
| `CADDY_DATA_VOLUME` | `tutoria_caddy_data` | Volumen Docker con certificados/CA de Caddy; se empaqueta en `payload/caddy_data.tar.gz`. |
| `VOLUME_HELPER_IMAGE` | `postgres:17-alpine` | Imagen con `tar` que se usa para copiar los volúmenes (contenedor auxiliar `--network none`). |

### 2.2 Repositorios, remoto y binarios

| Clave | Default | Descripción |
| --- | --- | --- |
| `LOCAL_REPO` | `$HOME/tutoria-backup-repo` | Repositorio restic local (copia rápida, retención de 7 días). Ruta absoluta. |
| `REMOTE_REPO` | `rclone:gdrive:UNAS-TUTORIA-BACKUPS/production/restic` | Repositorio restic remoto en Drive (cifrado). Acepta ruta absoluta o especificación `remoto:ruta` de rclone. |
| `REMOTE_REPORTS` | `rclone:gdrive:UNAS-TUTORIA-BACKUPS/production/reports` | Carpeta de Drive donde se publican `status.json` y `restore-status.json`. El `manifest.json` no se sube aquí: va en la raíz de cada snapshot. |
| `RCLONE_CONFIG` | `$HOME/.config/rclone/rclone.conf` | Archivo de configuración de rclone (donde vive el remote `gdrive` con el token OAuth). Vacío = el que use rclone por defecto. Debe ser `600`. |
| `RCLONE_REMOTE` | `gdrive` | Nombre del remote de rclone para consultar la cuota (`rclone about`). Puede quedar vacío si no se consulta. |
| `RESTIC_BIN` | `$HOME/.local/bin/restic` | Binario de restic 0.20.0 (lo instala `install.sh`). Ruta absoluta ejecutable. |
| `RCLONE_BIN` | `$HOME/.local/bin/rclone` | Binario de rclone 1.76.1 (lo instala `install.sh`). Ruta absoluta ejecutable. |
| `DOCKER_BIN` | `/usr/bin/docker` | Binario de Docker (rootless) para `compose`, `exec` y contenedores auxiliares. |
| `RESTIC_PASSWORD_FILE` | `$HOME/.config/tutoria-backup/restic-password` | Archivo `600` con la frase primaria de restic; se usa también como `RESTIC_FROM_PASSWORD_FILE` para `copy`. Ruta absoluta. |
| `RESTIC_CACHE_DIR` | vacío | Directorio de caché de restic; vacío = el predeterminado de restic (`~/.cache/restic`). Si se define, ruta absoluta. |

### 2.3 Estado local, locks y logs

| Clave | Default | Descripción |
| --- | --- | --- |
| `STATE_DIR` | `$HOME/.local/state/tutoria-backup` | Directorio de estado: reportes, logs, lock, pending y staging. Ruta absoluta. |
| `LOG_FILE` | vacío → `$STATE_DIR/backup.log` | Log JSON del motor de backup. |
| `LOCK_FILE` | vacío → `$STATE_DIR/tutoria-backup.lock` | Lock de `run`/`sync`/`prune`/`check` (código 3 si está ocupado). |
| `PENDING_FILE` | vacío → `$STATE_DIR/pending.json` | Registro del snapshot local pendiente de copiar al remoto (`{run_id, snapshot_id, timestamp}`). |
| `STATUS_FILE` | vacío → `$STATE_DIR/status.json` | Último reporte del backup; se publica también en `REMOTE_REPORTS/status.json`. |
| `RESTORE_STATUS_FILE` | vacío → `$STATE_DIR/restore-status.json` | Último reporte de `restore-test`; se publica en `REMOTE_REPORTS/restore-status.json`. |
| `RESTORE_LOCK_FILE` | vacío → `$STATE_DIR/restore-test.lock` | Lock propio de `restore-test` (no compite con el del backup). |
| `RESTORE_LOG_FILE` | vacío → `$STATE_DIR/restore-test.log` | Log JSON de `restore-test`. |

### 2.4 Restauración de prueba

| Clave | Default | Descripción |
| --- | --- | --- |
| `RESTORE_POSTGRES_IMAGE` | `postgres:17-alpine` | Imagen efímera de PostgreSQL para restaurar el dump en `--network none`. |
| `RESTORE_API_IMAGE` | `tutoria-unas-api:latest` | Imagen de la API que se levanta en red `--internal` para comprobar `/health/ready`. |
| `RESTORE_API_TIMEOUT_SECONDS` | `120` | Espera máxima (entero ≥ 1) a que la API efímera responda. |
| `RESTORE_PG_TIMEOUT_SECONDS` | `60` | Espera máxima (entero ≥ 1) a que PostgreSQL efímero esté listo. |

### 2.5 Espacio libre

| Clave | Default | Descripción |
| --- | --- | --- |
| `MIN_FREE_MB` | `2048` | Mínimo absoluto de espacio libre (MiB) que se exige en el sistema de archivos de `STATE_DIR`; si no se cumple, código 4. |
| `MIN_FREE_MULTIPLIER` | `3` | Multiplicador sobre el tamaño del último `tutoria_*.dump` de `~/tutoria/backups` para estimar el espacio necesario. |
| `MIN_FREE_MARGIN_MB` | `256` | Margen adicional en MiB sumado a esa estimación. |

Fórmula real: `requerido = max(MIN_FREE_MB, ceil(ultimo_dump_bytes × MIN_FREE_MULTIPLIER / 1 MiB) + MIN_FREE_MARGIN_MB)`; si no hay dumps locales, `requerido = MIN_FREE_MB`. Se compara con `df -Pm` del sistema de archivos de `STATE_DIR`.

### 2.6 Retención

| Clave | Default | Descripción |
| --- | --- | --- |
| `RETENTION_LOCAL_DAILY` | `7` | Días de snapshots diarios que se conservan en `LOCAL_REPO` (`--keep-daily`). |
| `RETENTION_REMOTE_DAILY` | `14` | Diarios que se conservan en `REMOTE_REPO`. |
| `RETENTION_REMOTE_WEEKLY` | `8` | Semanales que se conservan en `REMOTE_REPO`. |
| `RETENTION_REMOTE_MONTHLY` | `12` | Mensuales que se conservan en `REMOTE_REPO`. |

La retención se aplica con `restic forget --prune` solo tras un backup y una subida correctos (ver §11 y [architecture.md](architecture.md) §6).

### 2.7 Red, reintentos, integridad y logs

| Clave | Default | Descripción |
| --- | --- | --- |
| `UPLOAD_LIMIT` | vacío (sin límite) | Límite de subida de rclone (`RCLONE_BWLIMIT`): p. ej. `10M`, `500k`, `off`. Formatos de tamaño de rclone o `off`. |
| `SYNC_RETRIES` | `3` | Nº de intentos de copia remota por ejecución (entero ≥ 1); entre intentos hay espera con backoff. |
| `RETRY_DELAY_SECONDS` | `10` | Espera base entre reintentos; se multiplica por 2 en cada intento hasta un máximo de 300 s. `0` desactiva la espera. |
| `CHECK_READ_DATA_SUBSET` | `5%` | Muestra de datos que verifican los `check` posteriores a la copia dentro de `run` (`--read-data-subset`: `5%`, `1/3`, `10M`, …; vacío = solo estructural). Los subcomandos `check --read-data` y `prune` verifican todos los datos, sin muestra. |
| `LOG_MAX_BYTES` | `5242880` | Tamaño (bytes) a partir del cual se rota el log (entero ≥ 1; 5 MiB por defecto). Lo usan ambos logs. |
| `LOG_KEEP` | `5` | Nº de archivos rotados que conserva `backup.log` (`.1` … `.5`; entero ≥ 1). |
| `LOG_ROTATE_KEEP` | `3` | Nº de archivos rotados que conserva `restore-test.log` (`.1` … `.3`; entero ≥ 1). No afecta a `backup.log`. |

## 3. Secretos y permisos

| Archivo / dato | Dónde | Permisos | Regla |
| --- | --- | --- | --- |
| `backup.env` | `~/.config/tutoria-backup/backup.env` | `600` (directorio `700`) | Puede contener rutas y configuración; no es un secreto fuerte, pero se protege igual. |
| Frase primaria de restic | `~/.config/tutoria-backup/restic-password` (configurable con `RESTIC_PASSWORD_FILE`) | `600` | **Nunca** va dentro del backup, en git, en Drive ni en un log. Sin ella y sin custodia, los blobs son irrecuperables. |
| `rclone.conf` | `~/.config/rclone/rclone.conf` (o `RCLONE_CONFIG`) | `600` | Contiene el refresh token de `drive.tutoria@unas.edu.pe`. No se respalda; si se pierde, se reautoriza. |
| Frase de custodia | Fuera de la VM (gestor de contraseñas / sobre sellado) | — | No se guarda en la VM ni en Drive. Es la segunda clave del repo remoto. |
| `.env` de la aplicación | `~/tutoria/.env` | `600` | Se respalda como `payload/env`, cifrado dentro del snapshot. No se copia en claro a Drive. |
| Estado y logs | `~/.local/state/tutoria-backup/` | directorio `700`; archivos del usuario | `status.json`, `restore-status.json`, `pending.json`, `backup.log`, `restore-test.log`. No contienen frases ni tokens. |
| Repo local | `~/tutoria-backup-repo` | directorio del usuario | Solo el usuario debe poder leerlo; contiene datos cifrados. |

Recomendaciones: `umask 077` en la sesión de instalación; no usar `set -x`, `env` ni `cat` sobre archivos de secretos para depurar; no pegar frases en argumentos de línea de comandos ni en el historial; no incluir `backup.env`, `rclone.conf` ni archivos `.pass` en git o en el snapshot. Para revisar permisos: `stat -c '%a %U %n' ~/.config/tutoria-backup/* ~/.config/rclone/rclone.conf`.

## 4. rclone, OAuth y renovación del token

- **Remote**: `gdrive` (clave `RCLONE_REMOTE`), tipo Google Drive, scope `drive.file` (solo archivos creados/abiertos por la app), cuenta `drive.tutoria@unas.edu.pe`. El repo remoto y los reportes viven bajo `UNAS-TUTORIA-BACKUPS/production/`; `testing/` es solo para pruebas.
- **Cliente OAuth**: se usa el cliente compartido de rclone. El intento de crear un proyecto propio en la organización UNAS quedó creado, pero la cuenta no tenía `resourcemanager.projects.get`; úsese el compartido hasta que TI habilite un cliente propio. Hay aviso de límite de peticiones más estricto desde 2027-04-01.
- **Refresh token**: rclone renueva automáticamente el access token con el refresh token guardado en `rclone.conf`. Si el refresh token se revoca o caduca, rclone falla con `invalid_grant`/`401` y el script sale con código 8. Solución: `rclone config reconnect gdrive:` (o el flujo con `rclone authorize` en un equipo con navegador; ver [disaster-recovery.md](disaster-recovery.md) §3).
- **Cliente propio (cuando TI lo permita)**: crear un proyecto en la organización UNAS con Google Drive API habilitada y una credencial OAuth de tipo «Aplicación de escritorio»; actualizar el remote con `rclone config update gdrive client_id … client_secret … scope drive.file` y reautorizar. No cambiar el scope a acceso total.
- **Cuota**: `rclone about gdrive:` (o `rclone about gdrive: --json`). El `status.json` incluye el uso de cuota y el monitor alerta al 80 % / 90 %. El script no borra datos ajenos al repo si se llena la cuenta.
- **Archivo de configuración**: `RCLONE_CONFIG` debe ser legible; el script exporta `RCLONE_CONFIG` y pasa `RCLONE_BWLIMIT` si `UPLOAD_LIMIT` está definido. Los reintentos de red usan `SYNC_RETRIES` y `RETRY_DELAY_SECONDS`.

## 5. Clave de custodia

El repo remoto tiene una **segunda clave restic** (custodia) cuya frase no está en la VM. Se añade una vez desde un equipo de confianza:

```bash
restic -r 'rclone:gdrive:UNAS-TUTORIA-BACKUPS/production/restic' \
  key add --new-password-file ~/custodia.pass --user custodia-otic --host custodia-externa
```

La frase se guarda en el gestor de contraseñas institucional o en un sobre sellado, fuera de la VM y de Drive. No se almacena en `backup.env` ni en la VM. Con ella se puede restaurar aunque se haya perdido la primaria o la VM (ver [disaster-recovery.md](disaster-recovery.md) §2 y §4.2, y la rotación de claves).

## 6. Timers, calendario y zona horaria

| Unit (systemd `--user`) | Calendario | Servicio que dispara | Efecto |
| --- | --- | --- | --- |
| `tutoria-backup.timer` | Diario a las 18:00, `America/Lima` | `tutoria-backup.service` | `tutoria-backup run` (backup completo). |
| `tutoria-backup-sync.timer` | Cada hora a los :15, `America/Lima` | `tutoria-backup-sync.service` | `tutoria-backup sync` (reintenta copias al remoto). |
| `tutoria-restore-test.timer` | Domingos a las 19:30, `America/Lima` | `tutoria-restore-test.service` | `tutoria-restore-test` (restauración de prueba aislada). |
| Disparador del Apps Script | Cada hora | — | Lee los reportes de Drive y envía alertas. |

- Los timers usan `Persistent=true`: si la VM estaba apagada a la hora prevista, systemd ejecuta la tarea al arrancar.
- Los units se instalan en `~/.config/systemd/user/`; se habilitan con `systemctl --user enable --now tutoria-backup.timer tutoria-backup-sync.timer tutoria-restore-test.timer` y se recargan con `systemctl --user daemon-reload`.
- **Zona horaria**: la VM está en UTC; `America/Lima` es UTC−5 todo el año (sin horario de verano). El calendario de los timers se define en `America/Lima` (18:00 Lima = 23:00 UTC; 19:30 Lima = 00:30 UTC del lunes). No cambie la zona horaria del sistema para ajustar el backup; compruebe la próxima ejecución con `systemctl --user list-timers --all | grep tutoria`.
- **Linger**: los timers de usuario solo corren sin sesión si `loginctl show-user "$USER" -p Linger` es `yes`. En `cert-qr` ya está activo; en una VM nueva: `sudo loginctl enable-linger viceacademico`.
- El `sync` a los :15 evita colisión con el `run` de las 18:00. No programe `prune` ni `check --read-data` a la misma hora del `run`: comparten lock (código 3).
- Para ejecutar ya una tarea: `systemctl --user start tutoria-backup.service` (o `tutoria-backup-sync.service`, `tutoria-restore-test.service`). Para ver el calendario: `systemctl --user list-timers --all`.
- Los servicios son `Type=oneshot`; `tutoria-backup.service` tiene `TimeoutStartSec=30min`, `tutoria-backup-sync.service` 20 min y `tutoria-restore-test.service` 45 min; corren con `Nice=10` e `IOSchedulingClass=idle` y esperan a `network-online.target`.

### 6.1 Monitor de alertas (Apps Script)

El monitor es independiente de `backup.env`; su configuración vive en las **Script Properties** del proyecto de Apps Script (`monitor/Code.gs`):

| Propiedad | Default | Significado |
| --- | --- | --- |
| `ALERT_EMAIL` | `drive.tutoria@unas.edu.pe` | Destinatario de las alertas. |
| `STATUS_FILE_NAME` | `status.json` | Nombre del reporte de backup que busca en Drive. |
| `RESTORE_STATUS_FILE_NAME` | `restore-status.json` | Nombre del reporte de `restore-test`. |
| `STALE_HOURS` | `26` | Horas máximas sin un `last_success_at` válido antes de alertar `backup_stale`. |
| `RESTORE_STALE_DAYS` | `8` | Días máximos desde la última prueba de restauración correcta antes de alertar `restore_test`. |
| `QUOTA_WARN` | `80` | Porcentaje de cuota de Drive para el aviso `quota_warn`. |
| `QUOTA_CRIT` | `90` | Porcentaje para la alerta crítica `quota_crit` (si se alcanza, solo se envía la crítica). |
| `INITIAL_GRACE_HOURS` | `0` | Horas de gracia tras `setup()` para avisos por archivo **ausente** (no silencia JSON corrupto ni errores de lectura). |

El monitor lee por nombre el `status.json` y el `restore-status.json` más recientes de Drive (los publica rclone en `production/reports/`), sin tokens ni acceso a la VM. Condiciones: `backup_failed`/`backup_unreadable`, `backup_stale`, `quota_warn`/`quota_crit`, `restore_test` y `monitor_error`. Deduplica por día (fecha `America/Lima`, `ALERT_LEDGER_V1`): como máximo un correo por condición y día; si el envío falla no se reintenta ese día. Funciones: `setup()` (instala propiedades y disparador horario idempotente), `checkBackups()` (lo ejecuta el disparador), `testAlert()` (correo de prueba) y `clearAlertLedger()` (permite volver a alertar hoy). El asunto lleva el prefijo `[SGT Respaldos] ` y el remitente es `SGT Respaldos`.

## 7. Logs y rotación

- **Formato**: JSON por línea (JSONL), escrito a `stderr` y añadido a `LOG_FILE` (`~/.local/state/tutoria-backup/backup.log`). Campos comunes: `ts` (UTC ISO-8601), `run_id`, `level`, `event`, `phase`, `duration_ms`, `result`, más campos extra del evento. `restore-test` escribe en `restore-test.log` con el mismo formato.
- **Rotación propia**: antes de cada escritura, si el log alcanza `LOG_MAX_BYTES` (5 MiB por defecto), se rota: `backup.log` → `backup.log.1`, `.1` → `.2`, …, conservando `LOG_KEEP` archivos (5 por defecto) y descartando el más antiguo. `restore-test.log` tiene su propia rotación equivalente con `LOG_ROTATE_KEEP` (3 por defecto): conserva el activo y `.1` … `.3`. No hay `logrotate` externo para estos archivos.
- **Journal**: los `.service` de systemd también escriben a `journalctl --user -u <unit>`; útil si el log no existe o falló la configuración.
- Los logs no deben contener contraseñas, tokens ni el contenido de `.env`; si alguna vez se añade una línea que los exponga, trátese como incidente y rótense las credenciales.
- Para revisar: `tail -n 50 ~/.local/state/tutoria-backup/backup.log | jq .` (si las líneas son JSON válidas) o `tail -n 50 …`; `journalctl --user -u tutoria-backup.service -n 80 --no-pager`.

## 8. Códigos de salida

| Código | Constante | Significado |
| --- | --- | --- |
| 0 | `TB_EXIT_OK` | Éxito. |
| 2 | `TB_EXIT_CONFIG` | Configuración inválida, ausente o binario/ruta requerido no válido. |
| 3 | `TB_EXIT_LOCK` | Lock ocupado por otra ejecución. |
| 4 | `TB_EXIT_DISK` | Espacio libre insuficiente. |
| 5 | `TB_EXIT_DUMP` | Falló `pg_dump` (o la lectura de la base). |
| 6 | `TB_EXIT_BACKUP` | Falló el backup local (`restic backup`). |
| 7 | `TB_EXIT_REMOTE` | Falló la copia/subida al remoto o la publicación de reportes. |
| 8 | `TB_EXIT_AUTH` | Falló la autenticación con Drive (OAuth/rclone). |
| 9 | `TB_EXIT_CHECK` | Falló la verificación de integridad (`restic check` / SHA-256). |
| 10 | `TB_EXIT_RETENTION` | Falló la retención (`forget --prune`). |
| 11 | `TB_EXIT_RESTORE_PG` | `restore-test`: falló PostgreSQL efímero o la carga del dump. |
| 12 | `TB_EXIT_RESTORE_API` | `restore-test`: la API no superó `/health/ready`. |

Los códigos 11 y 12 los devuelve `tutoria-restore-test`; el resto, `tutoria-backup`. `status.json` y `restore-status.json` guardan el código y el detalle de la fase. La tabla de diagnóstico por síntoma está en [troubleshooting.md](troubleshooting.md).

Otros códigos posibles: `1` (fallo interno inesperado o limpieza no verificada en `restore-test`); `130`/`143`/`129` (interrupción por señal en `tutoria-backup`); `7`, `8` o `9` también desde `restore-test` (fallo remoto/snapshot/publicación del reporte; autenticación; integridad o conteos). `prune` devuelve `8` si el fallo es de autenticación y `10` en el resto de fallos de retención (incluido intentar podar con `pending`). **`tutoria-backup status` sale siempre con 0**, aunque el último resultado sea `FAIL`: para automatizar, leer `result`/`exit_code` del JSON; `tutoria-restore-test` sí devuelve su código real.

## 9. Reportes JSON y manifiesto

Los reportes son la interfaz entre la VM y el monitor de Drive. `status.json` y `restore-status.json` se escriben de forma atómica en `STATE_DIR` y se publican con `rclone copyto` en `REMOTE_REPORTS/status.json` y `REMOTE_REPORTS/restore-status.json` (con reintentos propios según `SYNC_RETRIES`). El `manifest.json` **no** se sube a `reports/`: viaja en la raíz de cada snapshot. Los campos reales están en los scripts; este es el resumen de los que consume el monitor.

### 9.1 `status.json` (backup)

Lo escriben `run` y `sync` (`mode: "run"` o `"sync"`; `sync` parte del estado anterior y actualiza solo lo relativo a su intento).

| Campo | Tipo | Significado |
| --- | --- | --- |
| `schema_version` | entero | `1`. |
| `run_id` | texto | Identificador de la ejecución (mismo que en `backup.log`). |
| `mode` | texto | `run` o `sync`. |
| `result` | texto | `OK` o `FAIL`. El monitor alerta si no es `OK` o si `pending` es `true`. |
| `exit_code` | entero | Código de salida de la ejecución (tabla §8). |
| `started_at` / `finished_at` | ISO-8601 UTC | Inicio y fin. |
| `started_epoch` / `finished_epoch` | entero | Los mismos instantes en segundos Unix. |
| `duration_seconds` | entero | Duración total. |
| `last_success_at` | ISO-8601 UTC o `null` | Último `run`/`sync` con `OK`; se conserva en los fallos. El monitor lo compara con 26 h. |
| `snapshot_id` / `snapshot_time` | texto o `null` | Snapshot local vigente (el nuevo si `OK`; el último bueno si falló). |
| `pending` | booleano | Hay un snapshot pendiente de copiar o un reporte sin publicar (`pending.json` existe). |
| `sizes` | objeto | Bytes: `database_bytes`, `dump_bytes`, `source_archive_bytes`, `keys_bytes`, `caddy_bytes`, `manifest_bytes`, `restic_data_added_bytes`. |
| `counts` | objeto | Conteos de la base: `tables`, `rows`, `foreign_keys`, `indexes`, `views`, `functions`, `triggers`, `sequences`. |
| `validation` | objeto | `manifest_sha256`, `pg_restore_list_ok`, `archives_ok`, `check_local_ok`, `check_remote_ok`. |
| `disk` | objeto | `free_mb`, `required_mb` (ver §2.5). |
| `quota` | objeto | `used_bytes`, `limit_bytes`, `percent` (0–100, 2 decimales), `checked_at`; obtenido con `rclone about <RCLONE_REMOTE>: --json`. |
| `remote` | objeto | `reachable` (true/false). |
| `retries` | entero | Reintentos acumulados en la ejecución. |
| `error` | objeto o `null` | `{code, phase, message}` cuando `result` es `FAIL`. |

`status --json` imprime el JSON de `status.json` añadiendo `pending`; si aún no hay estado, devuelve un objeto mínimo con `result: null`, `pending` y `message`. `status` sin `--json` imprime un resumen legible (resultado, último éxito, snapshot, validación, cuota, error, pending) y sale 0.

`pending.json` (`PENDING_FILE`) contiene `{run_id, snapshot_id, timestamp}` del snapshot pendiente y se borra cuando `sync` lo copia y publica el estado. `STATE_DIR/tmp/` guarda directorios de trabajo y staging temporales, que se eliminan al terminar (también ante error o señal).

### 9.2 `manifest.json` (dentro de cada snapshot)

| Campo | Significado |
| --- | --- |
| `schema_version`, `run_id`, `created_at`, `hostname` | Metadatos de la ejecución. |
| `files[]` | Una entrada por archivo de `payload/`, en orden: `{path: "payload/…", size, sha256}`. Los seis archivos obligatorios son `database.dump`, `globals.sql`, `source.tar.gz`, `keys.tar.gz`, `caddy_data.tar.gz` y `env`. |
| `database` | `{name, server_version, database_size_bytes, counts:{tables, rows, foreign_keys, indexes, views, functions, triggers, sequences}}`. |
| `payload` | Rutas de los seis archivos (`database_dump`, `globals_sql`, `source_archive`, `keys_archive`, `caddy_data_archive`, `env`). |

### 9.3 `restore-status.json` (restore-test)

| Campo | Tipo | Significado |
| --- | --- | --- |
| `schema_version`, `script`, `script_version` | entero/texto | `1`, `tutoria-restore-test`, versión. |
| `run_id`, `hostname` | texto | Identificador de la prueba y host. |
| `started_at` / `finished_at`, `started_epoch` / `finished_epoch` | ISO-8601 UTC / entero | Inicio y fin. |
| `duration_seconds` / `total_seconds` | entero | Duración total (incluye limpieza). |
| `result` / `exit_code` | texto / entero | `OK` o `FAIL`; código real (tabla §8). |
| `snapshot_id`, `snapshot_time` | texto | Snapshot remoto restaurado. |
| `manifest_sha256` | texto | SHA-256 de `manifest.json` restaurado. |
| `files_verified`, `sha_ok` | entero / booleano | Archivos verificados y resultado de las comprobaciones de tamaño/SHA-256/gzip. |
| `counts_expected`, `counts_actual`, `counts_match`, `counts_diff` | objeto / booleano / objeto | Conteos del manifiesto, de la base efímera, si coinciden y diferencias. |
| `rto_seconds` | entero o `null` | Desde el inicio de la prueba (antes de leer la config) hasta `/health/ready` 200. |
| `health_ready` | objeto | `{http_status, body_preview, ok}`. |
| `steps` | objeto | `download_restore_seconds`, `integrity_seconds`, `db_restore_seconds`, `counts_seconds`, `api_ready_seconds`, `rto_seconds`, `total_seconds`. |
| `cleanup` | objeto | `{ok, db_removed, api_removed, network_removed, staging_removed, errors[]}`. |
| `report_upload` | objeto | `{ok, attempts, error}`. |
| `error` | objeto o `null` | `{code, phase, message}` si falló. |
| `last_success_at` | ISO-8601 UTC o `null` | Último `restore-test` con `OK`; se conserva en fallos. |

El detalle de umbrales y campos que lee el monitor está en `monitor/Code.gs`.

## 10. Cómo probar la configuración

1. **Validar sintaxis y claves sin ejecutar un backup**:

```bash
tutoria-backup status                 # carga backup.env; si hay error devuelve 2 y explica la línea
```

2. **Probar un archivo alterno sin tocar producción** (por ejemplo, copia de la configuración con repos/reportes apuntando a `testing/`):

```bash
TUTORIA_BACKUP_CONFIG="$HOME/pruebas/backup.env" tutoria-backup status
# Para una prueba completa, usar LOCAL_REPO/REMOTE_REPO/REMOTE_REPORTS bajo testing/ y nunca production/.
```

3. **Comprobar binarios y rutas**: `command -v restic rclone jq docker`; `restic version` (0.20.0); `rclone version` (1.76.1); `rclone lsd gdrive:UNAS-TUTORIA-BACKUPS`; `ls -l` de `rclone.conf`, `restic-password`, `backup.env` (permisos `600`).
4. **Probar la copia**: `tutoria-backup run` manual (o `systemctl --user start tutoria-backup.service`), luego `tutoria-backup status`; comprobar `status.json`, `pending.json` y `backup.log`; verificar con `restic snapshots --no-lock` local y remoto.
5. **Probar la restauración**: `tutoria-restore-test` (o `systemctl --user start tutoria-restore-test.service`) y revisar `restore-status.json`.
6. **Probar la retención sin borrar**: `tutoria-backup prune --dry-run` y revisar la salida.
7. Si algo falla, no ejecutar `prune` real; seguir [troubleshooting.md](troubleshooting.md).

## 11. Cambiar retención, cuota y límite de subida

Edite `~/.config/tutoria-backup/backup.env` (permisos `600`) y valide con `tutoria-backup status`. Los cambios se aplican en la siguiente ejecución.

- **Retención**: `RETENTION_LOCAL_DAILY`, `RETENTION_REMOTE_DAILY`, `RETENTION_REMOTE_WEEKLY`, `RETENTION_REMOTE_MONTHLY`. Tras cambiarla, revise primero qué se borraría con `tutoria-backup prune --dry-run` y después aplique `tutoria-backup prune` (o espere al siguiente `run` correcto). `run` solo poda si la copia y los checks previos pasaron; `sync` poda el remoto tras copiar; `prune` exige que no haya `pending` y ejecuta `check --read-data` completo en ambos repos antes de borrar. Si un fallo deja la poda a medias, el reintento es idempotente. No ponga `RETENTION_LOCAL_DAILY` en 0 si quiere conservar al menos una copia local; para el remoto, mantenga al menos un diario, un semanal y un mensual. Aumentar la retención remota aumenta el almacenamiento (ver [storage-projection.md](storage-projection.md)).
- **Cuota**: los umbrales de aviso (80 %) y crítico (90 %) se evalúan en el monitor a partir de `quota.percent` que publica `status.json`; para cambiarlos, ajuste las Script Properties `QUOTA_WARN` y `QUOTA_CRIT` del proyecto Apps Script (no hay clave en `backup.env` para esto). La cuota real se consulta con `rclone about gdrive:`; no hay una clave en `backup.env` que cambie la cuota de la cuenta. Si la cuenta está llena, libere espacio ajeno a los backups o amplíe la cuota; el script no borra snapshots por cuota (solo por retención).
- **Límite de subida**: `UPLOAD_LIMIT` (por ejemplo `5M`, `10M`, `500k`, `off` o vacío). Se pasa a rclone como `RCLONE_BWLIMIT`; afecta a `restic copy`/subidas. Para reprogramar los reintentos: `SYNC_RETRIES` y `RETRY_DELAY_SECONDS`. Tras cambiarlo, ejecute `tutoria-backup sync` y compruebe el tiempo y `status.json`.
- **Congelar la retención** temporalmente: deje los valores actuales y no ejecute `prune`; no es necesario tocar los backups. No edite snapshots a mano.

## 12. Documentos relacionados

- [README](../README.md): propósito, instalación, operación y pruebas.
- [architecture.md](architecture.md): diseño, 3-2-1, retención, seguridad y riesgos.
- [disaster-recovery.md](disaster-recovery.md): reconstrucción, custodia, rotaciones y rollback.
- [troubleshooting.md](troubleshooting.md): síntoma → causa → solución.
- [storage-projection.md](storage-projection.md): dimensionamiento con medidas reales.
