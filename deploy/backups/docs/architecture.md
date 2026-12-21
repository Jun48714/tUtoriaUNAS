# Arquitectura de los respaldos externos cifrados

> Documentos relacionados: [README](../README.md) (instalación y operación), [configuration.md](configuration.md), [disaster-recovery.md](disaster-recovery.md), [troubleshooting.md](troubleshooting.md) y [storage-projection.md](storage-projection.md) (dimensionamiento con medidas reales).

## 1. Objetivo y alcance

El sistema agrega una **copia externa, cifrada y verificable** de la producción de Tutoría UNAS (VM institucional `cert-qr`, `192.168.10.122`) en Google Drive, sin depender de la VM ni del backup local que ya hace el contenedor `backup`.

- **No reemplaza** el `pg_dump` diario del contenedor `backup` (`~/tutoria/backups`, 14 días) ni un respaldo de la VM: son capas complementarias.
- **Sí** saca los datos de la VM, los cifra en origen, los conserva con retención y comprueba periódicamente que la copia remota se puede restaurar.
- Cubre la pérdida de la VM, del disco o del proyecto `~/tutoria`, y sirve de base para reconstruir el servicio en otra máquina (ver [disaster-recovery.md](disaster-recovery.md)).

## 2. Vista general

```mermaid
flowchart LR
  subgraph VM["VM cert-qr · 192.168.10.122 · Ubuntu 24.04"]
    direction TB
    DB[("PostgreSQL 17<br/>db · tutoria_unas")]
    APP["Contenedores<br/>api · web · proxy · migrate"]
    FILES["Archivos y volúmenes<br/>.env · código · keys · caddy_data"]
    T1["tutoria-backup.timer<br/>diario 18:00 America/Lima"]
    T2["tutoria-backup-sync.timer<br/>cada hora a los :15"]
    T3["tutoria-restore-test.timer<br/>domingos 19:30 America/Lima"]
    BK["tutoria-backup<br/>run · sync · prune · check · status"]
    RT["tutoria-restore-test"]
    STG[("staging<br/>payload/ + manifest.json")]
    LOCAL[("repo restic local<br/>~/tutoria-backup-repo")]
    STATE[("estado y logs<br/>~/.local/state/tutoria-backup")]
    T1 --> BK
    T2 --> BK
    T3 --> RT
    DB -->|"pg_dump -Fc -Z0"| STG
    FILES --> STG
    BK --> STG
    STG -->|"restic backup"| LOCAL
    BK --> STATE
  end
  subgraph DRIVE["Google Drive · drive.tutoria@unas.edu.pe"]
    REMOTE[("UNAS-TUTORIA-BACKUPS<br/>production/restic")]
    REPORTS[("production/reports<br/>status.json · restore-status.json")]
  end
  AS["Apps Script<br/>disparador cada hora"]
  MAIL["Correo de alerta<br/>drive.tutoria@unas.edu.pe"]
  BK -->|"restic copy<br/>rclone (OAuth drive.file)"| REMOTE
  BK -->|"rclone copyto"| REPORTS
  RT -->|"lee el último snapshot remoto"| REMOTE
  RT -->|"rclone copyto"| REPORTS
  AS -->|"lee"| REPORTS
  AS -->|"alerta y deduplicación diaria"| MAIL
  APP -.->|"lectura en caliente"| DB
```

El flujo es unidireccional: la VM escribe en Drive y el monitor solo lee los reportes; el script de restauración de prueba lee el repo remoto y escribe su propio reporte. Ningún proceso de Drive toca la base ni los contenedores de producción.

## 3. Componentes

| Componente | Dónde vive | Responsabilidad |
| --- | --- | --- |
| `tutoria-backup` | `~/.local/lib/tutoria-backup/bin/` | Orquesta `run`, `sync`, `prune`, `check` y `status`; bloqueo, staging, manifest (`counts.sql` incluido), retención y reportes. |
| `tutoria-restore-test` | `~/.local/lib/tutoria-backup/bin/` | Restaura el último snapshot remoto en contenedores efímeros y mide RTO. |
| Configuración | `~/.config/tutoria-backup/backup.env` | Claves y rutas; se lee sin `source` (parser seguro). |
| Binarios fijados | `~/.local/bin/restic`, `~/.local/bin/rclone` | restic 0.20.0 y rclone 1.76.1, descargados con SHA-256 por `install.sh`. |
| Timers de usuario | `~/.config/systemd/user/` | `tutoria-backup.service/.timer` (diario), `tutoria-backup-sync.service/.timer` (cada hora a los :15), `tutoria-restore-test.service/.timer` (domingos); `Persistent=true`. |
| Estado local | `~/.local/state/tutoria-backup/` | `status.json`, `restore-status.json`, `backup.log`, `restore-test.log`, lock y staging temporal. |
| Repo local | `~/tutoria-backup-repo` | Repositorio restic local con la copia reciente (7 días). |
| Drive | `rclone:gdrive:UNAS-TUTORIA-BACKUPS/production/` | `restic/` (repo remoto) y `reports/` (`status.json`, `restore-status.json`). `testing/` se usa solo en pruebas. |
| Monitor | `deploy/backups/monitor/Code.gs` + `appsscript.json` | Apps Script ligado a la cuenta de Drive; lee los dos JSON y envía alertas por correo. |

## 4. Qué se respalda y qué no

El snapshot tiene en su raíz `manifest.json` y un directorio `payload/` con estos elementos:

| Archivo en `payload/` | Contenido |
| --- | --- |
| `database.dump` | `pg_dump --format=custom -Z0` de `tutoria_unas` (sin comprimir dentro del dump; la compresión la aplica restic con zstd). Tamaño de referencia: base 61 MB, dump 48,6 MB. |
| `globals.sql` | `pg_dumpall --globals-only`: roles, atributos y privilegios globales (no incluye la base). |
| `source.tar.gz` | Código y despliegue de `~/tutoria` (incluye `docker-compose.yml`, `deploy/Caddyfile` y `deploy/backups/bin`; excluye `.env`, `backups`, `.tmp`, `.git`, `.pnpm-store`, `node_modules` y directorios `bin`/`obj`/`dist` de build). |
| `env` | Copia de `~/tutoria/.env` (secretos de la aplicación; dentro del payload cifrado). |
| `keys.tar.gz` | Volumen `tutoria_keys`: claves de Data Protection; si se pierde, se invalidan sesiones y códigos. |
| `caddy_data.tar.gz` | Volumen `tutoria_caddy_data`: certificados y CA de Caddy. |
| `manifest.json` (raíz del snapshot) | SHA-256 y tamaño de cada archivo de `payload/`, datos de la ejecución y `database.counts` (conteos por tabla y metadatos de la base). |

El `pgdata` en caliente no se copia: no se copia el directorio de PostgreSQL en marcha (una copia así puede ser inconsistente). La base se restaura desde `database.dump` y un `pgdata` nuevo se crea al levantar el contenedor. Por eso la consistencia es **MVCC**: `pg_dump` toma una instantánea coherente con la base en línea.

Tampoco entran los logs, cachés, `node_modules`, el repo restic local, el `backups/` local, las imágenes y contenedores Docker, el token OAuth de rclone (`~/.config/rclone/rclone.conf`), `backup.env` ni las contraseñas de restic/custodia.

## 5. Por qué restic + rclone

- **restic 0.20.0** cifra en el cliente con AES-256 + Poly1305 (AEAD), comprime con zstd y deduplica por chunking de contenido. Cada snapshot es inmutable e incluye su propio índice; verificar o restaurar no depende de la VM de origen.
- **Dos repositorios restic**: uno local (`~/tutoria-backup-repo`) y otro remoto independiente en Drive. La copia se hace con `restic copy --from-repo`, no compartiendo el mismo repo: un daño local o una poda no se propaga a Drive, y el remoto se puede comprobar y restaurar por separado.
- **rclone 1.76.1** aporta el backend de Google Drive con OAuth, reintentos y límites de velocidad; restic solo habla con un repositorio local/rclone, de modo que Drive nunca ve datos en claro.
- **Google Drive** no se usa como sistema de archivos sincronizado ni como backup nativo: no hay cliente de Drive en la VM; rclone sube los objetos del repo y los reportes.
- Alternativas descartadas: `rsync`/`tar` a Drive (sin deduplicación ni cifrado por snapshot), copias manuales (sin verificación ni retención) o confiar solo en el `backup` local (misma VM y mismo disco).

## 6. 3-2-1 y retención

| Copia | Ubicación | Soporte | Retención |
| --- | --- | --- | --- |
| Producción | VM `cert-qr` (`pgdata`, volúmenes) | Disco de la VM | Viva |
| Backup local existente | `~/tutoria/backups` (contenedor `backup`) | Disco de la VM | 14 días |
| Repo restic local | `~/tutoria-backup-repo` | Disco de la VM | 7 días (diaria) |
| Repo restic remoto | Drive `…/production/restic` | Google Drive | 14 diarias, 8 semanales, 12 mensuales |
| Copia offline (mitigación) | Disco externo o Shared Drive sin borrado | Fuera de la VM y de la cuenta | Mensual, manual |

Se cumple **3-2-1** de forma razonable: varias copias (producción, local, remota), dos soportes (disco de la VM y Drive) y una fuera de la sede (Drive). La copia local no es un segundo sitio: comparte disco con producción; la copia externa real es Drive. La copia offline mensual es la mitigación recomendada frente a que la VM o la cuenta de Drive se comprometan (ver riesgos).

La retención se aplica con `restic forget --prune --tag tutoria`: la local con `--keep-daily 7` y la remota con `--keep-daily 14 --keep-weekly 8 --keep-monthly 12`. `run` solo poda después de copiar y de que los checks posteriores pasen; `sync` poda solo el remoto tras copiar y comprobar el remoto; `prune` exige que no haya `pending` y que el `check --read-data` completo de ambos repos pase, y valida ambas políticas en seco antes de borrar. `prune --dry-run` muestra qué borraría sin tocar nada.

## 7. Consistencia de la base y staging

`pg_dump` en formato custom se ejecuta contra la base en producción sin detenerla: lee una instantánea MVCC consistente (las transacciones confirmadas antes del inicio aparecen; las concurrentes no, y no hay mezcla de estados). El dump se hace con `-Z0` porque restic ya comprime; así se evita comprimir dos veces y se acelera.

Antes de tocar restic, `run` prepara un **staging** propio (bajo el estado local):

1. Ejecuta `pg_dump -Fc -Z0` dentro del contenedor de PostgreSQL y lo deja en `payload/database.dump`; guarda `pg_dumpall --globals-only` en `payload/globals.sql`.
2. Empaqueta `payload/source.tar.gz`, copia `.env` a `payload/env` y comprime los volúmenes en `payload/keys.tar.gz` y `payload/caddy_data.tar.gz` (contenedores auxiliares `--network none`).
3. Calcula el SHA-256 y el tamaño de cada archivo y los conteos de la base (`bin/counts.sql`: tablas, filas, claves foráneas, índices, vistas, funciones, triggers y secuencias), y escribe `manifest.json` en la raíz del staging (`files[].path/size/sha256`, `database.counts`).
4. Solo con el staging completo y verificado (`gzip -t`, `tar -tzf`, `pg_restore --list`) llama a `restic backup`; si el dump o la copia fallan, no se crea snapshot y se sale con el código correspondiente (5, 6 o 9), conservando el último snapshot válido.
5. Tras `restic backup` local y `restic copy` al remoto, ejecuta `check` (muestra de datos) en ambos repos, aplica la retención y publica `status.json` en el estado local y en `production/reports/` (el `manifest.json` viaja dentro del snapshot, no se sube a `reports/`).

El staging se limpia al terminar (o se reutiliza en el siguiente intento); el dump y los archivos nunca se suben en claro a Drive fuera del repo cifrado.

## 8. Flujo de `run`, `sync`, `prune`, `check` y `status`

```mermaid
sequenceDiagram
  participant T as timer (systemd --user)
  participant B as tutoria-backup
  participant D as PostgreSQL
  participant S as staging local
  participant L as repo restic local
  participant R as Drive (restic + reports)
  T->>B: run [--time RFC3339]
  B->>B: lock + espacio libre + config
  B->>D: pg_dump -Fc -Z0 (instantánea MVCC) + globals
  B->>S: payload/ (dump, source, env, volúmenes)
  B->>S: SHA-256 + counts → manifest.json
  B->>L: restic backup
  B->>R: restic copy --from-repo (snapshot nuevo)
  B->>L: restic check (muestra de datos) + forget --prune local
  B->>R: restic check (muestra de datos) + forget --prune remoto
  B->>R: status.json a reports/ (rclone copyto)
  Note over B,R: si falla la subida, el snapshot local queda pending y sync reintenta cada hora
```

- **`run [--time RFC3339]`**: ciclo completo diario: dump + staging + manifest → `restic backup` local → `restic copy` remoto → `check` local y remoto con muestra de datos (`CHECK_READ_DATA_SUBSET`, 5 % por defecto) → `forget --prune` local (7 días) y remoto (14d/8w/12m) → cuota → `status.json` local y en `reports/`. `--time` fija la fecha del snapshot (RFC3339 con zona, p. ej. `2026-12-18T18:00:00-05:00`; solo pruebas).
- **`sync`**: cada hora (a los :15, para no chocar con el `run` de las 18:00). Si no hay `pending`, termina con 0 sin hacer nada; si lo hay, copia el snapshot pendiente (`restic copy`, idempotente), hace `check` rápido del remoto, poda el remoto, borra `pending.json` y republica `status.json`. También puede ejecutarse a mano tras un fallo de red.
- **`prune [--dry-run]`**: sin `--dry-run` exige que no haya `pending`, ejecuta `check --read-data` completo en ambos repos, simula ambas políticas y solo entonces aplica `forget --prune` local y remoto. `--dry-run` solo simula e imprime ambas. No borra nada si algo falla.
- **`check [--read-data|--quick]`**: `restic check` sobre local y remoto; sin opción o con `--read-data` verifica **todos** los datos; `--quick` solo la estructura. Sale con 9 si hay daño (8 si es auth). La muestra de datos de `run` es aparte y usa `CHECK_READ_DATA_SUBSET`.
- **`status [--json]`**: muestra el último `status.json` y el estado de `pending.json`, sin modificar nada; sale 0 aunque el último resultado sea `FAIL` (para automatizar, leer `result`/`exit_code` del JSON).

## 9. Estados, `pending` y fallos

Cada ejecución escribe `status.json` en `~/.local/state/tutoria-backup/` y en `production/reports/` (escritura atómica: archivo temporal + renombrado). La idea es que el monitor de Drive pueda alertar aunque la VM esté caída. `restore-status.json` sigue el mismo patrón desde la prueba de restauración. Los snapshots locales pendientes de copiar se registran en `pending.json` (`PENDING_FILE`). `run`/`sync`/`prune`/`check` comparten lock (`tutoria-backup.lock`); `restore-test` usa su propio lock (`restore-test.lock`) para no bloquear ni bloquearse con el backup.

`status.json` usa `result: "OK"` o `"FAIL"`, `exit_code`, `error: {code, phase, message}` y `pending` (booleano). `pending.json` guarda `{run_id, snapshot_id, timestamp}` del snapshot local pendiente de remoto.

- **`OK`**: backup local y copia remota completos, `check` y retención correctos, `status.json` publicado.
- **`FAIL` con `pending: true`**: el backup local se creó pero falló la copia remota (red, cuota, auth), o la copia se hizo pero no se pudo publicar `status.json`. El snapshot local y `pending.json` se conservan; el `sync` horario reintenta y limpia el pending. El monitor lo ve sin esperar al día siguiente.
- **`FAIL` sin `pending`**: falló una fase local o de verificación (dump, staging, hash, backup local, check, retención); se registra `error` y no se poda.
- La ausencia de un `status.json` reciente o un `last_success_at` con más de 26 h también es alerta del monitor: cubre el caso de que la VM no ejecute nada.

**Monitor (`monitor/Code.gs`)**: Apps Script independiente en la cuenta dueña del Drive; un disparador horario ejecuta `checkBackups()`, que lee por nombre el `status.json` y el `restore-status.json` más recientes y envía correo a `ALERT_EMAIL` (`drive.tutoria@unas.edu.pe` por defecto) ante `backup_failed`/`backup_unreadable`, `backup_stale` (sin éxito > 26 h o archivo ausente), `quota_warn`/`quota_crit` (80 %/90 %), `restore_test` (fallo, archivo ausente/corrupto o última prueba correcta con más de 8 días) y `monitor_error`. Deduplica como máximo una alerta por condición y día (America/Lima, `ALERT_LEDGER_V1`); no necesita tokens ni la VM. `setup()` instala propiedades y disparador; `testAlert()` envía una prueba; `clearAlertLedger()` limpia el registro diario.

El detalle de códigos de salida, estados y umbrales está en [configuration.md](configuration.md); el diagnóstico, en [troubleshooting.md](troubleshooting.md).

## 10. Verificación: `restore-test` aislado

Los domingos a las 19:30 (America/Lima) `tutoria-restore-test` demuestra que la copia remota sirve:

1. Toma su propio lock (`restore-test.lock`, no compite con el backup), lista snapshots del **repo remoto** (prefiere los que llevan el tag `tutoria`; admite `--snapshot ID` para fijar uno) y restaura el elegido en `STATE_DIR/tmp/restore.*`; nunca usa el repo local ni producción.
2. Verifica `manifest.json`, el tamaño y SHA-256 de cada `files[]` y `gzip -t` de los `.tar.gz`; si algo no cuadra, sale con 9.
3. Levanta un PostgreSQL efímero (`postgres:17-alpine`, nombre `tutoria-restore-db-*`, `--network none`, contraseña aleatoria) y carga `database.dump` con `pg_restore --no-owner --no-privileges`; si falla, sale con 11. No ejecuta `globals.sql` ni migraciones.
4. Calcula los 8 conteos en la base efímera y los compara **exactamente** con `manifest.database.counts`.
5. Crea una red bridge `--internal` propia, conecta la base con alias `db`, extrae `env` y `keys.tar.gz` del payload, levanta la API efímera (`tutoria-unas-api:latest`) publicando solo en `127.0.0.1` y espera `/health/ready` == 200; si falla, sale con 12.
6. Mide el RTO (desde el inicio, antes de leer la configuración, hasta `/health/ready` 200), limpia contenedores, red y staging, y publica `restore-status.json` en el estado y en `REMOTE_REPORTS/restore-status.json`. Si la prueba pasa pero no se puede publicar el reporte, sale con 7 y el estado local queda `FAIL`.

Así se verifica de punta a punta el camino real de recuperación sin tocar la base ni los contenedores de producción. El script de restauración de prueba no modifica el repo remoto.

## 11. Seguridad

- **Cifrado en origen**: restic cifra contenido, nombres e índices con AES-256 + Poly1305; Drive solo almacena bloques cifrados y metadatos del repo. La contraseña de restic no se sube al repo.
- **Permisos**: `~/.config/tutoria-backup/backup.env` y archivos de contraseña con `600`; directorios `700`; el repo local no es legible por otros usuarios. Los logs y reportes no incluyen contraseñas ni tokens.
- **OAuth `drive.file`**: rclone solo puede ver y tocar archivos creados por la propia aplicación; no requiere acceso total al Drive. El cliente OAuth es el compartido de rclone; desde 2027-04-01 hay aviso de límite de peticiones más estricto, por lo que conviene migrar a un cliente propio de la UNAS cuando TI lo permita. El refresh token vive en `~/.config/rclone/rclone.conf` (permisos `600`), no en el repo.
- **Custodia**: el repo remoto tiene una segunda clave restic cuya frase **no está en la VM** (custodia). Si se pierde la VM o la contraseña primaria, la custodia permite abrir el repo remoto. La contraseña primaria permite las operaciones ordinarias; la custodia solo se usa para recuperación/rotación.
- **Minimización**: los secretos de la aplicación (`.env`, claves) van dentro del payload cifrado, no en el repo tal cual; el OAuth de rclone, las contraseñas restic y la custodia quedan fuera del backup.

## 12. Amenazas y riesgos residuales

| Riesgo | Mitigación actual | Residual / pendiente |
| --- | --- | --- |
| Robo o pérdida de la VM o del disco | restic cifra en origen; Drive tiene copia; custodia fuera de la VM | Si la VM estaba comprometida mientras corría, el atacante pudo ver la contraseña primaria y los datos en claro |
| VM comprometida con acceso al usuario `viceacademico` | scope `drive.file`, mínimos privilegios, monitor de cuota/fallos | Puede borrar el repo remoto: Drive **no es append-only**; la papelera de Drive conserva 30 días. Mitigación: copia offline mensual o Shared Drive sin borrado |
| Cuenta de Drive o cliente OAuth comprometidos | Cifrado restic; sin contraseña no hay datos | El refresh token permite borrar archivos de la app; revocar en Google y rotar |
| Límite de peticiones del cliente OAuth compartido | Reintentos y cadencia horaria; aviso conocido desde 2027-04-01 | Solicitar cliente OAuth propio a TI; no aumentar frecuencia sin necesidad |
| Pérdida de la contraseña primaria de restic | Segunda clave de custodia en el remoto | Custodia debe guardarse fuera de la VM y de Drive (gestor de contraseñas institucional/sobre sellado) |
| Corrupción del repo local | Copia independiente en remoto; `check` periódico | Verificar restauración (restore-test) y revisar alertas |
| Fuga de datos personales | Cifrado y permisos; no se publica el repo | La custodia y la contraseña primaria dan acceso total; limitar quién las tiene |
| Dependencia de Google Drive | Copia offline mensual | Sin SLA institucional propio; considerar Shared Drive y cliente OAuth UNAS |

## 13. Costes de red y almacenamiento

- **Primera subida**: el dump (~48,6 MB) más archivos, código y volúmenes, ya deduplicados/comprimidos por restic. El dimensionamiento fino con medidas reales está en [storage-projection.md](storage-projection.md).
- **Días siguientes**: restic solo sube chunks nuevos (deduplicación por contenido); la copia diaria suele ser una fracción pequeña del tamaño total. `sync` cada hora solo mueve metadatos/chunks nuevos, si los hay.
- **Retención**: las copias diarias/semanales/mensuales comparten chunks, así que conservar 14d/8w/12m no multiplica por 14/8/12 el espacio; aun así el repo crece con el cambio acumulado. Revisar `rclone about gdrive:` y la cuota de la cuenta.
- **Peticiones**: cada `run`/`sync`/`check` hace llamadas a la API de Drive; el cliente compartido puede limitar (rate limit). No ejecutar `check --read-data` a diario ni bucles de `sync` manuales.
- **Ancho de banda**: se puede limitar la subida por configuración (ver [configuration.md](configuration.md)); el backup corre de noche y la ventana es amplia.

## 14. Documentos relacionados

- [README](../README.md): instalación, operación diaria y pruebas.
- [configuration.md](configuration.md): claves, secretos, timers, códigos de salida y esquema de estado.
- [disaster-recovery.md](disaster-recovery.md): reconstrucción y restauración paso a paso.
- [troubleshooting.md](troubleshooting.md): síntomas, causas y soluciones.
- [storage-projection.md](storage-projection.md): proyección de almacenamiento con medidas reales.
