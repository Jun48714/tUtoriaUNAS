# Recuperación ante desastres

Guía para recuperar Tutoría UNAS cuando se pierde la VM, el disco, el proyecto `~/tutoria`, el acceso a Drive o la contraseña de restic. Cubre la reconstrucción completa en una VM nueva, la restauración desde Drive con la clave de custodia, la rotación de credenciales y el rollback a un snapshot anterior.

> Antes de tocar nada: **no podar**, no borrar el repo local ni el remoto, no ejecutar `docker compose down -v` y no restaurar sobre producción sin haber tomado antes una copia de seguridad del estado actual. Ante duda, copiar el estado a otro directorio y trabajar ahí.

## 0. Lo que hay que tener a mano antes de un incidente

- La **frase primaria de restic** (en el gestor de contraseñas institucional) y la **frase de custodia** (sobre sellado o gestor, fuera de la VM y de Drive).
- La contraseña de la cuenta `drive.tutoria@unas.edu.pe` o un `rclone.conf` ya autorizado; si hay que reautorizar, un equipo con navegador y, si aplica, el `client_id`/`client_secret` del cliente OAuth.
- `backup.env` (o sus valores) y este repositorio. Ni `backup.env` ni `rclone.conf` ni las frases de restic se guardan dentro del backup.
- Acceso a la VM con un usuario con `sudo` para la instalación inicial de Docker rootless (el usuario `viceacademico` de producción no tiene `sudo`), y contacto de TI para DNS, puertos y el cliente OAuth propio.
- Acceso a `rclone:gdrive:UNAS-TUTORIA-BACKUPS/production/` desde una cuenta con permiso.

### RPO y RTO esperados

- **RPO ≤ 24 h**: el backup automático es diario a las 18:00 (America/Lima). El snapshot remoto se copia en la misma ejecución; si esa subida falla, `sync` reintenta cada hora. Si la VM se pierde entre backups, se recupera el último snapshot remoto válido (hasta ~24 h de datos no incluidos). El monitor alerta si no hay éxito en más de 26 h.
- **RTO**: `restore-test` mide cada domingo el tiempo desde el inicio de la prueba (antes de leer la configuración) hasta que `/health/ready` devuelve 200, incluyendo descarga y `restic restore`, verificación, PostgreSQL, conteos y arranque de la API; lo deja en `restore-status.json` (`rto_seconds` y `steps`). `total_seconds` incluye además la limpieza. Una reconstrucción completa de VM nueva suma instalar Docker rootless, compilar imágenes y reautorizar rclone: **estimar 1–2 h** (no está automatizada; depende de la red y de TI).

## 1. Escenario A: reconstrucción desde cero en una VM nueva

Sirve si la VM `cert-qr` se perdió o hay que recrearla. La secuencia es: preparar la máquina → recuperar el payload desde Drive → restaurar archivos, volúmenes y base → levantar y verificar → reactivar respaldos.

### A.1 Preparar la VM y Docker rootless

Ubuntu 24.04, usuario dedicado (en producción `viceacademico`), DNS o IP estable y el puerto HTTPS definido en `.env` (`HTTPS_PORT`, en producción `8443`) accesible. La zona horaria del sistema puede seguir en UTC: los timers se programan en `America/Lima`.

```bash
# Con sudo, solo en la instalación inicial de la máquina nueva:
sudo apt-get update
sudo apt-get install -y ca-certificates curl uidmap dbus-user-session slirp4netns fuse-overlayfs
curl -fsSL https://get.docker.com -o /tmp/get-docker.sh && sudo sh /tmp/get-docker.sh
sudo apt-get install -y docker-ce-rootless-extras

# Como el usuario que operará los contenedores (viceacademico):
dockerd-rootless-setuptool.sh install
systemctl --user enable --now docker
sudo loginctl enable-linger "$USER"          # ya está activo en cert-qr; imprescindible para timers sin sesión
echo 'export XDG_RUNTIME_DIR=/run/user/$(id -u)' >> ~/.bashrc
echo 'export DOCKER_HOST=unix:///run/user/$(id -u)/docker.sock' >> ~/.bashrc
# Nueva sesión o: source ~/.bashrc
docker version && docker compose version && docker run --rm hello-world
```

En `cert-qr` ya existen Docker rootless 29 y Compose v5.5.1; esta parte solo se ejecuta en una máquina nueva. Los timers de usuario necesitan `linger` (`loginctl show-user "$USER" -p Linger` debe decir `yes`).

### A.2 Obtener el código y el payload

1. Clonar el repositorio en `~/tutoria` **o** extraer `payload/source.tar.gz` del snapshot (paso A.4). El código y `deploy/` deben quedar en `~/tutoria` para que el proyecto Compose se llame `tutoria` (los volúmenes se llaman `tutoria_keys`, `tutoria_caddy_data`, etc.). Si el directorio tiene otro nombre, exportar `COMPOSE_PROJECT_NAME=tutoria` o usar `docker compose -p tutoria`.
2. Restaurar el payload desde Drive siguiendo el [escenario B](#2-escenario-b-restaurar-desde-drive-con-custodia). Al terminar, el snapshot restaurado tendrá `manifest.json` y `payload/` (con `database.dump`, `globals.sql`, `source.tar.gz`, `env`, `keys.tar.gz`, `caddy_data.tar.gz`).
3. Instalar las herramientas de backup en la VM nueva (para tener restic y rclone; también deja scripts y units):

```bash
cd ~/tutoria
./deploy/backups/install.sh            # instala restic/rclone fijados, scripts y units (idempotente)
# Recrear ~/.config/tutoria-backup/backup.env a partir de config/backup.env.example
# y restablecer rclone.conf y la contraseña de restic (ver configuration.md).
```

### A.3 Recrear el proyecto y los archivos de la aplicación

```bash
mkdir -p ~/tutoria && tar -C ~/tutoria -xzf "$SNAP_ROOT/payload/source.tar.gz"
# Si se clonó el repo, basta con usar su copia de docker-compose.yml y deploy/; el source.tar.gz es la versión exacta del backup.
install -m 600 "$SNAP_ROOT/payload/env" ~/tutoria/.env
```

`SNAP_ROOT` es el directorio donde quedó `manifest.json` tras el `restic restore` (encuéntralo con `find ~/recuperacion-tutoria -name manifest.json`). El `.env` restaurado ya trae `POSTGRES_PASSWORD`, `CUENTAS_CODIGO_KEY`, dominio y puerto originales. **No cambies** `CUENTAS_CODIGO_KEY` ni `POSTGRES_PASSWORD` durante la recuperación: la base y el volumen `keys` se restauraron con esos valores.

### A.4 Restaurar los volúmenes con estado

Antes de levantar la API o el proxy, crear los volúmenes con el nombre que espera Compose y llenarlos desde los tar.gz. Los tar contienen el contenido de la raíz del volumen (`tar -C /src -czf ... .`).

```bash
cd ~/tutoria
docker volume create tutoria_keys
docker volume create tutoria_caddy_data
docker run --rm --network none -v tutoria_keys:/dest -v "$SNAP_ROOT/payload":/payload:ro postgres:17-alpine \
  sh -c 'tar -C /dest -xzf /payload/keys.tar.gz'
docker run --rm --network none -v tutoria_caddy_data:/dest -v "$SNAP_ROOT/payload":/payload:ro postgres:17-alpine \
  sh -c 'tar -C /dest -xzf /payload/caddy_data.tar.gz'
docker volume ls | grep tutoria
```

`keys` guarda las claves de Data Protection (si se pierde, se invalidan sesiones y códigos). `caddy_data` guarda los certificados/CA de Caddy; sin él Caddy puede regenerar su CA interna (los navegadores deberán confiar de nuevo) o pedir certificado Let's Encrypt si aplica. `caddy_config` se regenera solo; no viene en el payload. `web_assets` es opcional y no viene en el payload.

### A.5 Restaurar PostgreSQL

Levantar **solo** la base (no arrancar todavía la API ni `migrate`), esperar a que esté lista y cargar `globals.sql` y el dump:

```bash
cd ~/tutoria
docker compose up -d db
until docker compose exec -T db pg_isready -U tutoria_app -d tutoria_unas; do sleep 2; done

# Roles y privilegios globales. En esta instalación tutoria_app es SUPERUSER (no existe el rol
# postgres); por eso se usa -U tutoria_app. En un clúster recién inicializado pueden aparecer
# avisos de "role already exists": son esperados; no usar ON_ERROR_STOP=1 aquí.
docker compose exec -T db psql -U tutoria_app -d postgres -f - < "$SNAP_ROOT/payload/globals.sql"

# Esquema, datos y secuencias. La base tutoria_unas ya existe (la creó la imagen).
docker compose exec -T db pg_restore -U tutoria_app -d tutoria_unas --clean --if-exists --no-owner \
  < "$SNAP_ROOT/payload/database.dump"
```

Si la base ya estaba levantada con la API en marcha, detén primero la API (`docker compose stop api`) antes de este paso. Si el clúster es nuevo y `docker compose up -d db` acaba de inicializarlo, el dump se carga sobre una base vacía y los `--clean --if-exists` no hacen daño. `globals.sql` es opcional si solo existe `tutoria_app` (la imagen ya lo crea como superusuario), pero se recomienda aplicarlo para conservar roles, atributos y contraseñas originales; no lo ejecutes con `ON_ERROR_STOP=1`.

### A.6 Levantar el stack y verificar

```bash
cd ~/tutoria
docker compose up -d --build         # construye api/web si no existen imágenes; migrate es idempotente
docker compose ps                    # db/api/web healthy; migrate terminado; backup y proxy arriba
curl -sk https://localhost:8443/health/ready
curl -sk https://192.168.10.122:8443/health/ready   # o https://<TUTORIA_DOMAIN>:<HTTPS_PORT>
```

Debe responder `Healthy`. Comprobar también el login real (`https://<dominio>:<puerto>/login`), una consulta a `/api` y que el contenedor `backup` vuelva a generar `~/tutoria/backups/tutoria_*.dump`. Si el dominio o el puerto cambian respecto al backup, actualizar `.env` y `docker compose up -d`.

### A.7 Reactivar los respaldos externos

```bash
# completar ~/.config/tutoria-backup/backup.env y permisos (ver configuration.md)
systemctl --user daemon-reload
systemctl --user enable --now tutoria-backup.timer tutoria-backup-sync.timer tutoria-restore-test.timer
systemctl --user list-timers --all | grep tutoria
tutoria-backup status
tutoria-backup run          # o esperar al timer; luego comprobar status.json y el remoto
```

Si el usuario o las rutas de la VM nueva cambian (por ejemplo, el home no es `/home/viceacademico`), ajustar `backup.env`, las units y la ruta del repo local antes de habilitar. La cuenta de Drive y el repo remoto no se tocan al reconstruir: se reutilizan `production/restic` y `production/reports`.

## 2. Escenario B: restaurar desde Drive con custodia

El repo remoto está cifrado. Para leerlo hacen falta: (a) acceso OAuth a `drive.tutoria@unas.edu.pe` vía rclone, y (b) una frase válida del repo restic: la **primaria** o la de **custodia**. La custodia existe para el caso en que se perdió la VM y la primaria no está disponible; su frase no vive en la VM. También sirve para abrir el repo si la primaria se perdió o se comprometió.

### B.1 Herramientas y acceso a Drive

```bash
export PATH="$HOME/.local/bin:$PATH"   # restic 0.20.0 y rclone 1.76.1 instalados por install.sh
restic version && rclone version
ls -l ~/.config/rclone/rclone.conf 2>/dev/null || true   # debe ser 600
rclone lsd gdrive:UNAS-TUTORIA-BACKUPS   # debe listar production y testing
```

Si la VM nueva no tiene restic/rclone, instálalos antes: copia `~/.local/bin/restic` y `~/.local/bin/rclone` de la VM anterior, o ejecuta `./deploy/backups/install.sh --skip-timers` una vez tengas `backup.env`, `rclone.conf` y `RESTIC_PASSWORD_FILE` (versiones y SHA-256 fijados en `install.sh`; si solo dispones de la custodia, instala los binarios a mano con esas versiones y hashes antes de seguir).

Si no hay `rclone.conf`, autorízalo en un equipo con navegador y pega el token en la VM (remote llamado `gdrive`, scope `drive.file`):

```bash
# En el equipo con navegador (misma cuenta drive.tutoria@unas.edu.pe):
rclone authorize "drive"                          # cliente OAuth compartido de rclone
# o, con cliente propio de la UNAS:
rclone authorize "drive" "<CLIENT_ID>" "<CLIENT_SECRET>"

# En la VM: rclone config -> n (nuevo remote) -> nombre 'gdrive' -> type 'drive'
#   client_id y client_secret: vacíos para el cliente compartido (o los propios)
#   scope: drive.file -> root_folder_id vacío -> service_account vacío
#   auto config: n (sin navegador) -> pegar el token JSON copiado
# Comprobar:
rclone lsd gdrive:UNAS-TUTORIA-BACKUPS
chmod 600 ~/.config/rclone/rclone.conf
```

### B.2 Abrir el repo con la custodia

```bash
install -d -m 700 ~/.config/tutoria-backup
# Leer la frase sin dejarla en el historial ni en la pantalla:
( umask 077; read -rsp 'Frase de custodia: ' p; echo; printf '%s' "$p" > "$HOME/.config/tutoria-backup/restore.pass"; unset p )
chmod 600 "$HOME/.config/tutoria-backup/restore.pass"
export RESTIC_REPOSITORY='rclone:gdrive:UNAS-TUTORIA-BACKUPS/production/restic'
export RESTIC_PASSWORD_FILE="$HOME/.config/tutoria-backup/restore.pass"
restic snapshots --no-lock
```

La frase de custodia es una clave restic más del repo remoto; sirve para todas las operaciones (`snapshots`, `restore`, `check`, `key`). Si usas la primaria, apunta `RESTIC_PASSWORD_FILE` a su archivo. `--no-lock` evita dejar locks al solo leer.

### B.3 Elegir snapshot, verificar y restaurar

```bash
restic snapshots --no-lock --json --host cert-qr | jq -r '.[] | [.short_id, .time, (.tags|join(","))] | @tsv'
restic check --no-lock                 # estructura; --read-data-subset=5% para una muestra de datos
export RESTORE="$HOME/recuperacion-tutoria"
mkdir -p "$RESTORE"
restic restore latest --target "$RESTORE" --no-lock
# o un snapshot concreto: restic restore <short_id> --target "$RESTORE" --no-lock
SNAP_ROOT="$(dirname "$(find "$RESTORE" -name manifest.json -print -quit)")"
ls -la "$SNAP_ROOT" "$SNAP_ROOT/payload"
```

El snapshot restaurado contiene `manifest.json` y `payload/`. `restic restore latest` sin `--host`/`--tag` toma el último snapshot del repo; si hay snapshots de pruebas, indicar el `short_id` elegido de la lista.

### B.4 Verificar el payload

```bash
cd "$SNAP_ROOT"
# Cada archivo de payload/ debe coincidir con su SHA-256 del manifiesto
# (files[].path ya incluye el prefijo payload/; hay 6 archivos):
jq -r '.files[] | "\(.sha256)  \(.path)"' manifest.json | sha256sum -c -
jq '{run_id, created_at, database: .database.counts}' manifest.json
ls -la payload
```

Si algún archivo no coincide, **detente**: prueba con otro snapshot o ejecuta `tutoria-backup check --read-data`; no restaures una copia dañada encima de producción. (Si el manifiesto usa otra clave para la ruta, ajústala: el SHA-256 es `files[].sha256`.)

### B.5 Montar la aplicación

Sigue desde [A.3](#a3-recrear-el-proyecto-y-los-archivos-de-la-aplicación): colocar `source.tar.gz` en `~/tutoria`, `.env` con `600`, restaurar `tutoria_keys` y `tutoria_caddy_data`, levantar `db`, cargar `globals.sql` + `database.dump`, y `docker compose up -d --build`. Verifica `/health/ready` y el login.

Al terminar, borra la copia temporal de la frase de custodia de la VM (`shred -u ~/.config/tutoria-backup/restore.pass` si no es la primaria) y el directorio `~/recuperacion-tutoria` cuando ya no lo necesites.

Para comprobar un snapshot concreto sin restaurar a mano, `tutoria-restore-test --snapshot <id>` (acepta prefijo hexadecimal de 4–64 caracteres) hace el mismo recorrido aislado y deja el resultado en `restore-status.json`.

## 3. Pérdida o rotación de credenciales OAuth (rclone)

Síntomas: `tutoria-backup` sale con código 8, `rclone` responde `invalid_grant`, `token expired` o `401`. El refresh token de rclone puede caducar si se revocó el acceso, cambió la contraseña de la cuenta o se modificó el cliente OAuth.

```bash
# 1) Reautorizar el remote 'gdrive'. En un equipo con navegador:
rclone authorize "drive"                       # cliente compartido de rclone
# o: rclone authorize "drive" "<CLIENT_ID>" "<CLIENT_SECRET>"
# 2) En la VM, actualizar el token sin recrear el remote:
rclone config reconnect gdrive:                # pegar el token cuando lo pida
# Alternativa: rclone config -> e (editar remote) -> reemplazar el token
# 3) Probar y reintentar:
rclone lsd gdrive:UNAS-TUTORIA-BACKUPS/production
tutoria-backup sync && tutoria-backup status
```

- Si se revocó el acceso en la cuenta de Google: volver a autorizar (arriba) y, si se sospecha fuga, revocar el token antiguo en la seguridad de la cuenta.
- Si el cliente compartido de rclone empieza a limitar peticiones (aviso de rate-limit fuerte desde 2027-04-01), crear un **cliente OAuth propio de la UNAS**: proyecto en la organización, habilitar Google Drive API, crear credencial OAuth de tipo «Aplicación de escritorio» y actualizar el remote:

```bash
rclone config update gdrive client_id "<CLIENT_ID>" client_secret "<CLIENT_SECRET>" scope drive.file
rclone config reconnect gdrive:
rclone lsd gdrive:UNAS-TUTORIA-BACKUPS/production
```

El intento anterior de crear un proyecto en la organización UNAS quedó creado pero la cuenta no tenía `resourcemanager.projects.get`; TI debe habilitar el proyecto o crear el cliente. Mientras tanto se usa el cliente compartido. El scope debe seguir siendo `drive.file`.

## 4. Rotación de claves restic y de la custodia

Reglas: **añadir y probar la clave nueva antes de retirar la vieja**; no retirar la única clave que se conoce; no escribir frases en el historial ni en argumentos de línea de comandos (usar archivos `600`). La rotación no borra snapshots.

### 4.1 Rotar la contraseña primaria (repo remoto y local)

```bash
export RESTIC_REPOSITORY='rclone:gdrive:UNAS-TUTORIA-BACKUPS/production/restic'
export RESTIC_PASSWORD_FILE="$HOME/.config/tutoria-backup/restic-password"   # clave actual
install -m 600 /dev/null "$HOME/.config/tutoria-backup/restic-password.new"
( umask 077; read -rsp 'Nueva frase primaria: ' p; echo; printf '%s' "$p" > "$HOME/.config/tutoria-backup/restic-password.new"; unset p )

# 1) Añadir la clave nueva al remoto y probarla:
restic key add --new-password-file "$HOME/.config/tutoria-backup/restic-password.new" --user viceacademico --host cert-qr
RESTIC_PASSWORD_FILE="$HOME/.config/tutoria-backup/restic-password.new" restic snapshots --no-lock | head
RESTIC_PASSWORD_FILE="$HOME/.config/tutoria-backup/restic-password.new" restic key list
# 2) Con la clave nueva, retirar la vieja (restic no permite retirar la clave en uso):
RESTIC_PASSWORD_FILE="$HOME/.config/tutoria-backup/restic-password.new" restic key remove <ID_CLAVE_VIEJA>

# 3) Si el repo local usa la misma contraseña, rotarlo también (por defecto sí):
RESTIC_REPOSITORY="$HOME/tutoria-backup-repo" restic key add --new-password-file "$HOME/.config/tutoria-backup/restic-password.new" --user viceacademico --host cert-qr
RESTIC_REPOSITORY="$HOME/tutoria-backup-repo" RESTIC_PASSWORD_FILE="$HOME/.config/tutoria-backup/restic-password.new" restic snapshots --no-lock | head
RESTIC_REPOSITORY="$HOME/tutoria-backup-repo" RESTIC_PASSWORD_FILE="$HOME/.config/tutoria-backup/restic-password.new" restic key remove <ID_CLAVE_VIEJA_LOCAL>

# 4) Sustituir el archivo y comprobar que el respaldo sigue funcionando:
mv "$HOME/.config/tutoria-backup/restic-password.new" "$HOME/.config/tutoria-backup/restic-password"
chmod 600 "$HOME/.config/tutoria-backup/restic-password"
tutoria-backup sync && tutoria-backup check --quick
```

Si el repo local y el remoto usan archivos de contraseña distintos en `backup.env`, rota cada uno con su archivo. `restic key passwd --new-password-file <archivo>` hace el alta y la baja de la clave en un solo paso para un repo; el procedimiento en dos pasos de arriba permite verificar antes de retirar la vieja.

### 4.2 Rotar o retirar la clave de custodia

La custodia debe rotarse **desde un equipo de confianza**, no desde la VM (la frase nueva no debe tocar el disco de la VM). Con restic y rclone instalados y el remote `gdrive` autorizado en ese equipo:

```bash
export RESTIC_REPOSITORY='rclone:gdrive:UNAS-TUTORIA-BACKUPS/production/restic'
export RESTIC_PASSWORD_FILE="$HOME/.config/tutoria-backup/restic-password"   # primaria o custodia actual
install -m 600 /dev/null ~/custodia-nueva.pass
( umask 077; read -rsp 'Nueva frase de custodia: ' p; echo; printf '%s' "$p" > ~/custodia-nueva.pass; unset p )
restic key add --new-password-file ~/custodia-nueva.pass --user custodia-otic --host custodia-externa
# Probar la custodia nueva y listar claves (ahora con la nueva):
RESTIC_PASSWORD_FILE=~/custodia-nueva.pass restic snapshots --no-lock | head
RESTIC_PASSWORD_FILE=~/custodia-nueva.pass restic key list
# Retirar la custodia vieja usando la nueva:
RESTIC_PASSWORD_FILE=~/custodia-nueva.pass restic key remove <ID_CUSTODIA_VIEJA>
shred -u ~/custodia-nueva.pass     # tras guardar la frase en el sobre/gestor
```

Guardar la frase nueva en el gestor de contraseñas institucional y/o sobre sellado fuera de la VM y de Drive. Si se pierde la custodia, la primaria sigue sirviendo; si se pierden ambas, los datos no se pueden recuperar aunque los blobs sigan en Drive.

## 5. Rollback del backup a una versión anterior

### 5.1 Rollback de datos (snapshot anterior de restic)

Úsalo si un cambio o borrado reciente dejó la base mal y quieres volver al estado de un backup previo. **Es destructivo** para los datos posteriores al snapshot: primero congela escrituras y guarda el estado actual.

```bash
cd ~/tutoria
docker compose stop api
docker compose exec -T db pg_dump -U tutoria_app -d tutoria_unas -Fc > "$HOME/pre-rollback-$(date +%Y%m%d-%H%M).dump"
```

1. Localiza el snapshot deseado (`tutoria-backup status` o `restic -r ~/tutoria-backup-repo snapshots --no-lock`, o el remoto con la primaria/custodia; ver B.2–B.3). Los locales se conservan 7 días; los remotos 14 diarios, 8 semanales y 12 mensuales.
2. Restaura el snapshot a un directorio temporal y localiza `payload/database.dump`:

```bash
RESTORE="$HOME/rollback-tutoria"; mkdir -p "$RESTORE"
restic -r "$HOME/tutoria-backup-repo" restore <SHORT_ID> --target "$RESTORE" --no-lock
# o contra el remoto: RESTIC_REPOSITORY=rclone:gdrive:... RESTIC_PASSWORD_FILE=... restic restore <SHORT_ID> ...
SNAP_ROOT="$(dirname "$(find "$RESTORE" -name manifest.json -print -quit)")"
ls -l "$SNAP_ROOT/payload/database.dump"
```

3. Carga ese dump en la base (los pasos 2–4 son los mismos de A.5; `globals.sql` no hace falta si los roles no cambiaron), comprueba y vuelve a arrancar la API:

```bash
docker compose exec -T db pg_restore -U tutoria_app -d tutoria_unas --clean --if-exists --no-owner < "$SNAP_ROOT/payload/database.dump"
docker compose start api
curl -sk https://localhost:8443/health/ready
```

Si lo que se perdió fue un archivo de configuración o un volumen, restaura solo esa parte del payload; no reemplaces `keys` por una versión vieja salvo que sea imprescindible (invalidaría sesiones y códigos emitidos después).

### 5.2 Rollback rápido solo de la base con los dumps locales existentes

El contenedor `backup` conserva 14 días en `~/tutoria/backups/tutoria_*.dump` (copia local, misma VM). Si la VM está viva y solo hay un problema de datos reciente:

```bash
cd ~/tutoria
ls -lh backups/tutoria_*.dump
docker compose stop api
docker compose exec -T db pg_dump -U tutoria_app -d tutoria_unas -Fc > "$HOME/pre-rollback-$(date +%Y%m%d-%H%M).dump"
docker compose exec -T db pg_restore -U tutoria_app -d tutoria_unas --clean --if-exists --no-owner < backups/<ARCHIVO>.dump
docker compose start api
curl -sk https://localhost:8443/health/ready
```

### 5.3 Rollback de las herramientas de backup

Si una versión nueva de los scripts falla y hay que volver a la anterior: recuperar la versión previa de `deploy/backups/` (del repositorio o del backup) y reejecutar `./deploy/backups/install.sh`; después `systemctl --user daemon-reload` y probar `tutoria-backup status`. El repo restic y los snapshots no se modifican al reinstalar. No bajar la versión de restic sin comprobar que sigue pudiendo abrir el repo.

## 6. Qué NO hacer

- **No** ejecutar `docker compose down -v`, `docker volume rm` ni borrar `~/tutoria/backups`, `~/tutoria-backup-repo` o la carpeta de Drive durante la recuperación. Tampoco uses `restic unlock` a ciegas: puede haber otro proceso trabajando.
- **No** ejecutar `restic forget --prune` ni `rclone delete`/`purge` en el remoto hasta que la recuperación esté verificada; primero se restaura, después se poda.
- **No** copiar `pgdata` en caliente ni restaurar un directorio `pgdata` de otro servidor: la base se restaura con `database.dump` (y `globals.sql`).
- **No** restaurar el dump sobre producción sin detener la API y sin un dump de seguridad previo; no ignorar errores de `pg_restore` (revisar la salida y conteos).
- **No** cambiar `CUENTAS_CODIGO_KEY` ni `POSTGRES_PASSWORD` en `.env` durante la recuperación; si se cambia la contraseña de la base, hay que cambiarla también en PostgreSQL (`ALTER ROLE`) y en el resto de configuración.
- **No** guardar la frase de custodia en la VM, en Drive, en git, en logs ni en el repo de backup; no dejarla en el historial de shell.
- **No** compartir `rclone.conf`, el refresh token, `backup.env` ni archivos de contraseña: son secretos con permisos `600`.
- **No** asumir que el backup local (`~/tutoria/backups`) es offsite: está en la misma VM y desaparece con ella; para pérdida de VM se usa Drive.
- **No** levantar la API antes de restaurar la base y los volúmenes: el login fallaría, `migrate` podría correr sobre una base vacía y las claves de Data Protection no coincidirían.

## 7. Lista de verificación tras recuperar

1. `docker compose ps`: `db`, `api` y `web` en `healthy`; `migrate` completado; `proxy` arriba.
2. `curl -sk https://localhost:8443/health/ready` → `Healthy`; login real y una lectura de `/api`.
3. Conteos de la base: comparar unas tablas clave con `database.counts` del `manifest.json` (o al menos `SELECT count(*)` de usuarios/tutores).
4. `tutoria-backup status`: estado del último backup, cuota y pendientes.
5. `tutoria-backup run` manual (o esperar al timer) y comprobar que aparece un snapshot nuevo en local y en el remoto (`restic snapshots --no-lock`).
6. `tutoria-backup check --quick` y `systemctl --user list-timers --all | grep tutoria`; verificar `linger`.
7. Revisar que llegan los reportes a `production/reports/` y que el Apps Script puede leerlos (el monitor alerta si no hay éxito en 26 h).
8. Si hubo compromiso, rotar OAuth, clave primaria y custodia (secciones 3 y 4) y revisar la papelera de Drive (30 días) por si se borró algo.

## 8. Documentos relacionados

- [README](../README.md): instalación, operación y pruebas.
- [architecture.md](architecture.md): diseño, retención, seguridad y riesgos.
- [configuration.md](configuration.md): claves, timers y códigos de salida.
- [troubleshooting.md](troubleshooting.md): diagnóstico de fallos.
- [storage-projection.md](storage-projection.md): dimensionamiento con medidas reales.
