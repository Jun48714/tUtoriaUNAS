# Respaldos externos cifrados de Tutoría UNAS (restic + rclone → Google Drive)

Capa de respaldo **fuera de la VM** para la producción de Tutoría UNAS: toma la base PostgreSQL, la configuración, el código y los volúmenes con estado, los cifra en origen con restic y los conserva en Google Drive con retención, verificación de restauración y alertas por correo. No reemplaza el `pg_dump` diario del contenedor `backup` (`~/tutoria/backups`, 14 días) ni un respaldo de la VM: los complementa.

## Arquitectura en 5 líneas

1. `tutoria-backup.timer` (systemd `--user`) ejecuta a diario `tutoria-backup run` a las 18:00 (America/Lima).
2. `run` toma una instantánea consistente de PostgreSQL (`pg_dump -Fc -Z0`), `globals.sql`, `.env`, código y los volúmenes `keys` y `caddy_data`; arma `payload/` y `manifest.json` (SHA-256 y conteos).
3. restic 0.20.0 cifra (AES-256+Poly1305, zstd, deduplicación) y guarda el snapshot en `~/tutoria-backup-repo`; luego lo copia con `restic copy` al repo remoto de Drive (`UNAS-TUTORIA-BACKUPS/production/restic`) usando rclone 1.76.1.
4. `tutoria-backup-sync.timer` cada hora (a los :15) reintenta copias pendientes y publica reportes; `prune` y `check` mantienen la retención y la integridad.
5. Los domingos 19:30, `tutoria-restore-test` restaura el último snapshot **remoto** en contenedores efímeros (PostgreSQL aislado + API en red interna) y publica `restore-status.json`; un Apps Script revisa cada hora ambos reportes y alerta a `drive.tutoria@unas.edu.pe`.

Más detalle: [docs/architecture.md](docs/architecture.md) (diseño, retención, seguridad y riesgos) · [docs/configuration.md](docs/configuration.md) (claves, timers, códigos) · [docs/disaster-recovery.md](docs/disaster-recovery.md) (recuperación) · [docs/troubleshooting.md](docs/troubleshooting.md) (fallos) · [docs/storage-projection.md](docs/storage-projection.md) (dimensionamiento con medidas reales).

## Requisitos

- **VM**: `cert-qr` (`192.168.10.122`), Ubuntu 24.04, usuario `viceacademico` (sin `sudo`), proyecto en `~/tutoria`, stack `tutoria-{db,api,web,proxy,backup,migrate}` en marcha y ~106 GB libres (medido en la VM).
- **Docker rootless** (Docker 29, Compose v5.5.1) y **linger** activo para el usuario: `loginctl show-user "$USER" -p Linger` debe responder `Linger=yes`.
- **Google Drive**: cuenta `drive.tutoria@unas.edu.pe` con un remote de rclone llamado `gdrive` y scope `drive.file`. Se usa el cliente OAuth compartido de rclone; desde 2027-04-01 su límite de peticiones se endurece: cuando TI lo permita, crear un cliente OAuth propio de la UNAS (ver [docs/configuration.md](docs/configuration.md) y [docs/disaster-recovery.md](docs/disaster-recovery.md) §3).
- **Utilidades**: `bash`, `curl`, `tar`, `jq`, `openssl` y Docker rootless. `install.sh` descarga restic 0.20.0 y rclone 1.76.1 con SHA-256 fijado en `~/.local/bin` (no requiere `sudo`).
- **Secretos**: contraseña de restic (archivo `600` en la VM) y una segunda clave de **custodia** del repo remoto cuya frase no vive en la VM (sobre sellado / gestor de contraseñas).

## Estructura de este directorio

| Ruta | Contenido |
| --- | --- |
| `bin/tutoria-backup` | Motor: `run`, `sync`, `prune`, `check`, `status`. |
| `bin/tutoria-restore-test` | Restauración de prueba aislada del último snapshot remoto. |
| `bin/lib.sh`, `bin/counts.sql` | Funciones comunes y consulta de conteos por tabla. |
| `config/backup.env.example` | Plantilla comentada de configuración (copiar a `~/.config/tutoria-backup/backup.env`). |
| `systemd/*.service`, `systemd/*.timer` | Units de usuario: `tutoria-backup`, `tutoria-backup-sync`, `tutoria-restore-test`. |
| `install.sh` | Instalador idempotente: scripts, config, binarios, repos, units y timers. Opciones `--skip-timers` y `--no-download`. |
| `monitor/Code.gs`, `monitor/appsscript.json` | Apps Script de alertas (lee los reportes de Drive y envía correo). |
| `tests/` | Pruebas automáticas (`run-tests.sh`) y e2e contra `testing/`. |
| `docs/` | Arquitectura, configuración, recuperación, diagnóstico y proyección de almacenamiento. |

## Instalación paso a paso

Todo se ejecuta como `viceacademico` en la VM, sin `sudo`, salvo la preparación de Docker en una máquina nueva. Los scripts se copian a `~/.local/lib/tutoria-backup/bin` y los binarios a `~/.local/bin`; para usar `tutoria-backup` y `tutoria-restore-test` como en estos ejemplos, añade ambos al `PATH` (las units de systemd usan la ruta absoluta):

```bash
export PATH="$HOME/.local/lib/tutoria-backup/bin:$HOME/.local/bin:$PATH"
# para dejarlo fijo: añade esa línea a ~/.bashrc
```

### 1. Comprobar la base de la instalación

```bash
cd ~/tutoria
docker compose ps                               # db/api/web healthy; proxy y backup arriba
loginctl show-user "$USER" -p Linger            # Linger=yes
docker info >/dev/null && echo docker-ok
```

### 2. Autorizar rclone contra Google Drive (una sola vez)

El remote debe llamarse `gdrive`. Si ya existe `~/.config/rclone/rclone.conf` autorizado, salta al paso 3. Si no, en un equipo con navegador inicia sesión con `drive.tutoria@unas.edu.pe`:

```bash
# En el equipo con navegador (rclone instalado):
rclone authorize "drive"                          # cliente OAuth compartido de rclone
# Con cliente propio de la UNAS: rclone authorize "drive" "<CLIENT_ID>" "<CLIENT_SECRET>"
```

Copia el token JSON que imprime y, en la VM, crea el remote de forma interactiva:

```bash
rclone config
# n (nuevo remote) -> nombre: gdrive -> tipo: drive
# client_id / client_secret: vacíos (cliente compartido) o los propios
# scope: drive.file -> root_folder_id: vacío -> service_account: vacío
# auto config: n (sin navegador en la VM) -> pegar el token JSON
chmod 600 ~/.config/rclone/rclone.conf
rclone lsd gdrive:UNAS-TUTORIA-BACKUPS            # debe listar production y testing
```

### 3. Crear la contraseña de restic (antes de instalar)

El instalador **no** pide ni genera contraseñas: `RESTIC_PASSWORD_FILE` debe existir, ser legible, no estar vacío y tener permisos `600` antes de ejecutarlo.

```bash
install -d -m 700 ~/.config/tutoria-backup
( umask 077; openssl rand -base64 48 > ~/.config/tutoria-backup/restic-password )
chmod 600 ~/.config/tutoria-backup/restic-password
ls -l ~/.config/tutoria-backup/restic-password    # -rw-------
```

Guarda esa frase en el gestor de contraseñas institucional junto con la ubicación del repo (restic ignora el salto de línea final del archivo). **No** la subas a git, correo ni Drive, y no la pegues en el historial de shell. Si el repo ya existe, usa la misma frase con la que se inicializó; no la regeneres.

### 4. Ejecutar `install.sh`

```bash
cd ~/tutoria
./deploy/backups/install.sh
```

El instalador es idempotente y no usa `sudo`:

- copia `bin/`, `config/`, `systemd/`, `docs/` y `monitor/` (y este README) en `~/.local/lib/tutoria-backup`;
- crea `~/.config/tutoria-backup/backup.env` (`600`) desde la plantilla **solo si no existe**, sustituyendo `/home/viceacademico` por tu `$HOME`; si existe, la conserva;
- exige `RESTIC_PASSWORD_FILE` válido y, si el remoto es rclone, que exista `rclone.conf`;
- descarga restic 0.20.0 y rclone 1.76.1 en `~/.local/bin` (o en `RESTIC_BIN`/`RCLONE_BIN`) verificando SHA-256; con `--no-download` usa los existentes;
- inicializa los repos restic local y remoto **solo si no existen** (el remoto con `--copy-chunker-params --from-repo`);
- copia las units en `~/.config/systemd/user`, ejecuta `daemon-reload` y habilita/inicia los tres timers; con `--skip-timers` solo copia las units y no toca `systemctl --user`.

Opciones: `--no-download`, `--skip-timers`, `--help`. Si `linger` no está activo, avisa (no lo activa porque requiere `sudo`).

### 5. Configurar `backup.env`

`install.sh` ya deja `~/.config/tutoria-backup/backup.env` (`600`) a partir de la plantilla, con tu `$HOME`. Revísalo y ajústalo si el usuario, el home, el remote o las rutas no son los de la VM; para usar otra ruta, exporta `TUTORIA_BACKUP_CONFIG=/ruta/backup.env` antes de ejecutar el instalador y los scripts.

```bash
chmod 600 ~/.config/tutoria-backup/backup.env
${EDITOR:-vi} ~/.config/tutoria-backup/backup.env
tutoria-backup status                 # valida la config; si hay error sale con 2 y señala la línea
```

Revisa al menos: `PROJECT_DIR` (en la VM `/home/viceacademico/tutoria`), remote de rclone y rutas de Drive (`REMOTE_REPO`, `REMOTE_REPORTS`, `RCLONE_CONFIG`), `LOCAL_REPO`, `RESTIC_PASSWORD_FILE`, retención, espacio libre (`MIN_FREE_*`) y `UPLOAD_LIMIT`. La tabla completa de claves, valores por defecto y secretos está en [docs/configuration.md](docs/configuration.md). El archivo se lee con un parser seguro (sin `source`): sintaxis `CLAVE=valor`, sin `export` ni comandos y con **rutas absolutas literales** (no se expande `$HOME` ni `~`).

### 6. Verificar los repositorios restic

`install.sh` ya creó e inicializó los repositorios si no existían. Comprueba que ambos responden:

```bash
export PATH="$HOME/.local/bin:$PATH"
export RESTIC_PASSWORD_FILE="$HOME/.config/tutoria-backup/restic-password"
restic -r "$HOME/tutoria-backup-repo" snapshots --no-lock
RESTIC_REPOSITORY='rclone:gdrive:UNAS-TUTORIA-BACKUPS/production/restic' restic snapshots --no-lock
```

Si no usaste `install.sh` o necesitas repararlos, inicialízalos una vez. `run` **no** los crea solo: si faltan, falla con código 6 (local) o 7 (copia remota):

```bash
export RESTIC_PASSWORD_FILE="$HOME/.config/tutoria-backup/restic-password"
# Local:
restic -r "$HOME/tutoria-backup-repo" snapshots --no-lock >/dev/null 2>&1 || restic -r "$HOME/tutoria-backup-repo" init
# Remoto (mismo chunker que el local):
export RESTIC_REPOSITORY='rclone:gdrive:UNAS-TUTORIA-BACKUPS/production/restic'
restic snapshots --no-lock >/dev/null 2>&1 || restic init --copy-chunker-params --from-repo "$HOME/tutoria-backup-repo"
restic snapshots --no-lock
```

### 7. Añadir la clave de custodia al repo remoto

El repo remoto debe tener una **segunda clave** cuya frase no esté en la VM: es la que permite recuperar todo si se pierde la VM o la contraseña primaria. Añádela una vez desde un equipo de confianza (no desde la VM), con restic/rclone y el remote `gdrive` autorizado:

```bash
# En el equipo de confianza, con restic y rclone (remote gdrive autorizado):
# ~/primaria.pass (600) = frase primaria actual; ~/custodia.pass (600) = frase nueva de custodia.
RESTIC_PASSWORD_FILE=~/primaria.pass restic -r 'rclone:gdrive:UNAS-TUTORIA-BACKUPS/production/restic' \
  key add --new-password-file ~/custodia.pass --user custodia-otic --host custodia-externa
# Probar que la custodia abre el repo y borrar los archivos temporales tras guardar la frase:
RESTIC_PASSWORD_FILE=~/custodia.pass restic -r 'rclone:gdrive:UNAS-TUTORIA-BACKUPS/production/restic' \
  snapshots --no-lock | head
shred -u ~/custodia.pass ~/primaria.pass
```

La frase de custodia se guarda fuera de la VM y de Drive. Rotación y detalles: [docs/disaster-recovery.md](docs/disaster-recovery.md) §4.2. Si la custodia se pierde, la primaria sigue funcionando; si se pierden ambas, no hay recuperación posible.

### 8. Verificar los timers

`install.sh` ya ejecutó `systemctl --user daemon-reload` y habilitó los tres timers (salvo que uses `--skip-timers`). Comprueba que aparecen con su próxima ejecución:

```bash
systemctl --user list-timers --all | grep tutoria
loginctl show-user "$USER" -p Linger            # debe ser Linger=yes
```

Si faltan (por ejemplo tras `--skip-timers`), habilítalos:

```bash
systemctl --user daemon-reload
systemctl --user enable --now tutoria-backup.timer tutoria-backup-sync.timer tutoria-restore-test.timer
```

`linger` debe estar activo para que los timers de usuario corran sin sesión abierta; en `cert-qr` ya lo está. Si no: `sudo loginctl enable-linger viceacademico` (lo hace TI). Los timers usan `Persistent=true`: si la VM estuvo apagada, recuperan la ejecución perdida al arrancar.

### 9. Primera ejecución y verificación

```bash
tutoria-backup run                 # primera copia completa (local + remoto); puede tardar unos minutos
tutoria-backup status
tutoria-backup check --quick
```

Comprueba que existe un snapshot en local y en remoto (`restic snapshots`), que `tutoria-backup status --json` devuelve `"result": "OK"` y `"pending": false`, y que `status.json` llegó a `production/reports/`. Después prueba la restauración aislada (es intensiva; puede ejecutarse a mano antes del domingo):

```bash
~/.local/lib/tutoria-backup/bin/tutoria-restore-test   # o systemctl --user start tutoria-restore-test.service
cat ~/.local/state/tutoria-backup/restore-status.json
```

### 10. Monitor de alertas (Apps Script)

El monitor es un proyecto de Apps Script **independiente** que corre con la cuenta dueña del Drive donde rclone publica `production/reports/` (`drive.tutoria@unas.edu.pe`). No vive en la VM ni necesita tokens: lee por nombre el `status.json` y el `restore-status.json` más recientes de Drive y envía correo con `MailApp`.

1. En [script.google.com](https://script.google.com), con esa cuenta, crea un proyecto independiente (no vinculado a una hoja).
2. Pega el contenido de `deploy/backups/monitor/Code.gs` en `Code.gs` y el de `deploy/backups/monitor/appsscript.json` en «Configuración del proyecto → Mostrar el archivo de manifiesto `appsscript.json`» (fija `America/Lima`, V8 y los scopes `drive.readonly`, `script.send_mail`, `script.scriptapp`).
3. Opcional: en «Configuración del proyecto → Propiedades de la secuencia de comandos» cambia `ALERT_EMAIL` (por defecto `drive.tutoria@unas.edu.pe`), `STALE_HOURS` (26), `RESTORE_STALE_DAYS` (8), `QUOTA_WARN` (80), `QUOTA_CRIT` (90) o `INITIAL_GRACE_HOURS` (0; silencia avisos de archivo ausente durante N horas tras el primer montaje).
4. Ejecuta `setup()` desde el editor y autoriza los permisos. `setup()` repara las propiedades y crea **un** disparador horario para `checkBackups()` si no existe (idempotente; no duplica).
5. Ejecuta `checkBackups()` a mano para comprobar y `testAlert()` para recibir un correo de prueba. `clearAlertLedger()` borra el registro diario si necesitas volver a alertar el mismo día.

Las condiciones y umbrales están en [docs/configuration.md](docs/configuration.md) §6 y en la cabecera de `monitor/Code.gs`; si no llegan correos, ver [docs/troubleshooting.md](docs/troubleshooting.md).

## Operación diaria

```bash
tutoria-backup status                 # último estado, pending y cuota; --json para JSON (status sale siempre 0)
tutoria-backup run                    # lanza un backup manual (mismo flujo que el timer: incluye check y retención)
tutoria-backup sync                   # reintenta copias pendientes al remoto (seguro tras un fallo de red)
tutoria-backup check --quick          # comprobación estructural de ambos repos
tutoria-backup check --read-data      # verificación completa de datos (pesada; ocasional)
tutoria-backup prune --dry-run        # qué borraría la retención
tutoria-backup prune                  # aplica retención (7d local; 14d/8w/12m remoto); no corre si hay pending
~/.local/lib/tutoria-backup/bin/tutoria-restore-test            # restauración de prueba manual
~/.local/lib/tutoria-backup/bin/tutoria-restore-test --snapshot <id>   # probar un snapshot concreto
```

```bash
# Logs y servicio:
tail -n 50 ~/.local/state/tutoria-backup/backup.log
tail -n 50 ~/.local/state/tutoria-backup/restore-test.log
journalctl --user -u tutoria-backup.service -n 50 --no-pager
systemctl --user list-timers --all | grep tutoria
systemctl --user start tutoria-backup.service          # ejecutar ya el backup
systemctl --user start tutoria-backup-sync.service     # reintentar sync ya
systemctl --user start tutoria-restore-test.service    # ejecutar ya la restauración de prueba

# Repos y Drive:
restic -r "$HOME/tutoria-backup-repo" snapshots --no-lock
restic -r 'rclone:gdrive:UNAS-TUTORIA-BACKUPS/production/restic' snapshots --no-lock
rclone about gdrive:
rclone lsf gdrive:UNAS-TUTORIA-BACKUPS/production/reports
```

El contenedor `backup` existente sigue haciendo su `pg_dump` diario en `~/tutoria/backups`; no lo desactives. La copia externa es independiente y no modifica `docker-compose.yml` ni la base.

## Programación

| Ejecución | Cuándo (America/Lima, UTC−5) | Unit | Qué hace |
| --- | --- | --- | --- |
| Backup completo | Diario 18:00 | `tutoria-backup.timer` | `run`: dump, staging, manifest, restic local, copia remota, check (muestra de datos), retención local y remota, cuota, `status.json` |
| Reintento / sincronización | Cada hora a los :15 | `tutoria-backup-sync.timer` | `sync`: si hay `pending`, copia el snapshot pendiente, hace check rápido del remoto, poda el remoto y actualiza `status.json`; si no hay pending, no hace nada |
| Restauración de prueba | Domingos 19:30 | `tutoria-restore-test.timer` | Restaura el último snapshot remoto en contenedores efímeros, verifica y mide RTO |
| Monitor de alertas | Cada hora | Disparador de `checkBackups()` (Apps Script) | Lee `status.json` y `restore-status.json` de Drive y alerta por correo |

La VM está en UTC; los timers se programan en `America/Lima` (18:00 Lima = 23:00 UTC). Comprueba la próxima ejecución con `systemctl --user list-timers --all`. La ventana de 18:00 evita choques y el sync de los :15 no coincide con el backup.

## Alertas

El Apps Script (`monitor/Code.gs`) revisa cada hora los reportes publicados en Drive y envía correo (asunto con prefijo `[SGT Respaldos] `) a `ALERT_EMAIL` —por defecto `drive.tutoria@unas.edu.pe`— cuando se cumple alguna de estas condiciones:

- **`backup_failed` / `backup_unreadable`**: `status.json` existe con `result != "OK"`, con `error`, o con JSON inválido;
- **`backup_stale`**: falta `status.json`, o `last_success_at` está ausente, es inválido o supera `STALE_HOURS` (26 h);
- **`quota_warn` / `quota_crit`**: `quota.percent` (o `used_bytes`/`limit_bytes`) alcanza `QUOTA_WARN` (80 %) o `QUOTA_CRIT` (90 %); al llegar al crítico solo se envía la alerta crítica;
- **`restore_test`**: `restore-status.json` falta, es ilegible/inválido, tiene `result != "OK"` o `error`, o la última prueba correcta tiene más de `RESTORE_STALE_DAYS` (8) días; es una sola alerta diaria aunque falle y esté vencida;
- **`monitor_error`**: una excepción inesperada del propio monitor (nunca falla en silencio).

Cada condición se deduplica por día (fecha `America/Lima`, registro `ALERT_LEDGER_V1`): como máximo un correo por condición y día; si el envío falla no se reintenta ese día. El detalle está en la cabecera de `monitor/Code.gs` y en [docs/configuration.md](docs/configuration.md) §6.

## Verificaciones periódicas

- **Diaria/semanal**: `tutoria-backup status`; que el último snapshot remoto exista y `status.json` tenga `result: "OK"`; `rclone about gdrive:`.
- **Semanal**: `tutoria-backup check --quick`; revisar que el `restore-test` del domingo haya dejado `restore-status.json` correcto.
- **Mensual**: copia offline del repo/snapshot (disco externo o Shared Drive sin borrado) y `tutoria-backup check --read-data` en una ventana tranquila; revisar cuota y proyección en [docs/storage-projection.md](docs/storage-projection.md).
- **Cuando cambie algo**: dominio, puerto, imagen, `.env`, usuario o ruta → revisar `backup.env` y ejecutar `tutoria-backup check --quick`.

## Pruebas

Las pruebas de `tests/run-tests.sh` son **sintéticas**: no tocan producción, ni Docker real, ni Google Drive, ni la base de datos. Usan un directorio temporal por ejecución, repos restic desechables, stubs de Docker/rclone y restic 0.20.0 real. Requieren `bash`, `jq`, `flock`, `tar`, `gzip`, `sha256sum`, `df`, `mktemp`, `timeout` y restic 0.20.0 (`RESTIC_BIN`, `restic` en el `PATH` o `~/.local/bin/restic`; si no, `RESTIC_BIN=/ruta/restic`). `shellcheck` es opcional salvo que se exija con `REQUIRE_SHELLCHECK=1`.

```bash
# Todas las pruebas (incluye la de shellcheck si está disponible):
bash deploy/backups/tests/run-tests.sh
# Utilidades:
bash deploy/backups/tests/run-tests.sh --list          # lista las pruebas
bash deploy/backups/tests/run-tests.sh -k PATRÓN       # ejecuta las que coinciden
bash deploy/backups/tests/run-tests.sh --skip-shellcheck
# Variables: RESTIC_BIN, SHELLCHECK, TMPDIR, KEEP_TMP=1, REQUIRE_SHELLCHECK=1
```

- La prueba **10** es `shellcheck -x -S warning` sobre `bin/*.sh`, `bin/tutoria-backup`, `bin/tutoria-restore-test`, `install.sh`, `tests/*.sh` y los stubs; si `shellcheck` no está se omite (con `REQUIRE_SHELLCHECK=1` falla; `--skip-shellcheck` la omite).
- `run-tests.sh` no ejecuta pruebas **e2e** contra Google Drive. Las e2e (script `tests/e2e-gdrive.sh` si está presente, o a mano) se hacen **siempre** contra `UNAS-TUTORIA-BACKUPS/testing/` —repos y reportes de prueba—, nunca contra `production/`; limpiar lo creado y no dejar snapshots de prueba en producción.
- Comprobación manual de sintaxis: `bash -n deploy/backups/bin/*.sh deploy/backups/bin/tutoria-backup deploy/backups/bin/tutoria-restore-test deploy/backups/tests/*.sh deploy/backups/install.sh`.
- El detalle de las pruebas y los resultados están en `deploy/backups/tests/` y en [docs/storage-projection.md](docs/storage-projection.md) (evidencias y proyección con medidas reales).

## Advertencia importante

- **No edites `docker-compose.yml` ni el servicio `backup` existente** para instalar esto: el respaldo externo es un sistema aparte, en el home del usuario, y no debe alterar el stack ni el backup local de 14 días.
- **No cambies `CUENTAS_CODIGO_KEY` ni `POSTGRES_PASSWORD`** por causa del backup: la primera invalida sesiones/códigos y la segunda debe coincidir con la base.
- **No guardes secretos** (`backup.env`, `rclone.conf`, `restic-password`, frase de custodia, tokens) en git, Drive, correo, logs ni en `docs/`.
- **No ejecutes `prune` ni borres archivos del repo remoto** ante un fallo; primero diagnosticar y conservar la última copia buena. Drive no es append-only: la papelera conserva 30 días; la copia offline mensual es la protección frente a un borrado desde la VM comprometida.
- **Prueba siempre con `testing/`**, nunca con datos reales en producción para experimentos.

## Documentos relacionados

- [docs/architecture.md](docs/architecture.md): componentes, 3-2-1, retención, seguridad, riesgos y costes.
- [docs/configuration.md](docs/configuration.md): todas las claves, secretos, timers, logs, códigos de salida y esquema de estado.
- [docs/disaster-recovery.md](docs/disaster-recovery.md): reconstrucción desde cero, restauración con custodia, rotaciones y rollback.
- [docs/troubleshooting.md](docs/troubleshooting.md): tabla síntoma → causa → solución y diagnóstico seguro.
- [docs/storage-projection.md](docs/storage-projection.md): proyección de almacenamiento y evidencias con medidas reales.
- [../README.md](../README.md): despliegue general de Tutoría UNAS.
