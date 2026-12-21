# Proyección de almacenamiento a 36 meses — Respaldos del SGT

> **Fecha de corte de las mediciones:** 18 de diciembre de 2026 (`cert-qr`, `192.168.10.122`).
> Los escenarios de crecimiento a 1, 6, 12, 24 y 36 meses son **estimaciones** basadas en la fotografía actual del sistema y en el comportamiento esperado de PostgreSQL + `restic`.

---

## 1. Línea base medida en producción (18-12-2026)

| Métrica | Valor medido (exacto) | Equivalente | Fuente |
| --- | ---: | ---: | --- |
| Base de datos `tutoria_unas` (PostgreSQL 17.12) | 63 682 227 B | 60,73 MiB | `counts.sql` / `status.json` |
| Tablas / filas / FKs / índices | 37 / 62 079 / 35 / 85 | — | `status.json` |
| `pg_dump -Fc -Z0` (sin comprimir) | 48 641 638 B | 46,39 MiB | `status.json` |
| `source.tar.gz` (código fuente sin build artifacts) | 5 185 639 B | 4,95 MiB | `status.json` |
| Otros archivos (`globals.sql`, `keys`, `caddy_data`, `.env`, `manifest.json`) | 7 799 B | 7,6 KiB | `status.json` |
| Total sin comprimir en 1 snapshot (`restore-size`) | 53 835 079 B | 51,34 MiB | `restic stats --mode restore-size` |
| **1 snapshot comprimido + cifrado en repo local (`restic`)** | **9 122 190 B** | **8,70 MiB** (9,12 MB) | `restic stats --mode raw-data` |
| Ratio de compresión `zstd` en `restic` | 5,90× | 83,06 % ahorro | `restic stats --mode raw-data` |
| Repo local completo (`~/tutoria-backup-repo`) | 9 127 538 B | 8,70 MiB | `du -sb` |
| Repo remoto en Drive (`production/restic`, 7 archivos) | 9 128 072 B | 8,71 MiB | `rclone size` |
| Reportes en Drive (`production/reports`, 2 JSON) | 3 127 B | 3,1 KiB | `rclone size` |
| Uso total reportado en Drive (`rclone about`: incluye ~8,45 MiB en papelera tras e2e) | 17 989 974 B | 17,16 MiB | `rclone about gdrive:` |
| Tiempo / velocidad promedio de subida (`restic copy`) | 25,77 s | ≈ 0,34 MiB/s | `backup.log` (`copy_ok`) |
| Espacio libre en disco de la VM (`/home/viceacademico`) | 107 168 MiB | 104,66 GiB (38 % usado) | `df -BM` |

### Crecimiento histórico observado (muestra corta de 14 días)

En `~/tutoria/backups/tutoria_*.dump` (copias diarias comprimidas con zlib del contenedor antiguo):

- **03-12-2026:** `4 994 710` B
- **17-12-2026:** `5 016 895` B
- **Diferencia en 14 días:** `+22 185` B (**+0,44 %** en 14 días ≈ **+0,96 % mensual**) en periodo de baja actividad (sin matrículas masivas ni carga intensiva de evidencias en `bytea`).

> Durante el ciclo académico regular, las evidencias de sesiones (`EvidenciasSesion`, almacenadas como `bytea` dentro de PostgreSQL) y los registros de asistencia/auditoría pueden elevar ese ritmo por encima del 1 % mensual observado en diciembre; por eso la proyección evalúa **2 %, 5 % y 10 % mensual**.

---

## 2. Supuestos del modelo de proyección

- **Base inicial comprimida (`B₀`):** `8,70 MiB` (`9,13 MB`) por snapshot.
- **Política de retención configurada:**
  - **Local (VM):** 7 diarios (`N_local = 7`).
  - **Remoto (Google Drive):** 14 diarios + 8 semanales + 12 mensuales → máximo **`34` snapshots** simultáneos en régimen estacionario (mes 1 ≈ 18 snapshots; mes 6 ≈ 27; meses 12–36 = 34).
- **Cómo se distinguen los componentes:**
  1. **1 snapshot completo al mes `m` (`datos actuales`):** `B(m) = B₀ × (1 + r)^m`.
  2. **Historial retenido con deduplicación (`restic`):** el código (`source.tar.gz`) y las tablas catálogo cambian poco entre días; solo los bloques nuevos/modificados suman espacio en los snapshots retenidos. El modelo conservador asume `B(m) × [1 + 0,15 × (N − 1)]`.
  3. **Cota superior sin deduplicación (peor caso teórico):** `N × B(m)` (como si el 100 % de los datos cambiara en cada snapshot retenido).
  4. **Papelera de Google Drive (30 días):** los packs eliminados por `forget --prune` permanecen 30 días en la papelera de Drive (~15 % adicional sobre el historial deduplicado; ~25 % en la cota sin deduplicación).
  5. **Margen de seguridad:** **+30 %** sobre `(historial + papelera)`.

---

## 3. Tablas de proyección a 1, 6, 12, 24 y 36 meses *(estimaciones)*

### Escenario A — Crecimiento bajo: **2 % mensual** (uso moderado, pocas evidencias pesadas)

| Horizonte | Snapshots en Drive | 1 snapshot `B(m)` | Historial deduplicado | Con papelera + 30 % margen | Cota sin deduplicación (+papelera +30 %) |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 mes | 18 | 8,88 MiB | 31,52 MiB | **47,12 MiB** (0,046 GiB) | 259,70 MiB (0,254 GiB) |
| 6 meses | 27 | 9,80 MiB | 48,03 MiB | **71,81 MiB** (0,070 GiB) | 430,10 MiB (0,420 GiB) |
| 12 meses | 34 | 11,04 MiB | 65,69 MiB | **98,20 MiB** (0,096 GiB) | 609,94 MiB (0,596 GiB) |
| 24 meses | 34 | 14,00 MiB | 83,31 MiB | **124,54 MiB** (0,122 GiB) | 773,55 MiB (0,755 GiB) |
| 36 meses | 34 | 17,76 MiB | 105,65 MiB | **157,95 MiB** (0,154 GiB) | 981,05 MiB (0,958 GiB) |

### Escenario B — Crecimiento esperado: **5 % mensual** (carga regular de sesiones y evidencias PDF/imagen)

| Horizonte | Snapshots en Drive | 1 snapshot `B(m)` | Historial deduplicado | Con papelera + 30 % margen | Cota sin deduplicación (+papelera +30 %) |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 mes | 18 | 9,14 MiB | 32,45 MiB | **48,51 MiB** (0,047 GiB) | 267,34 MiB (0,261 GiB) |
| 6 meses | 27 | 11,67 MiB | 57,16 MiB | **85,45 MiB** (0,083 GiB) | 511,81 MiB (0,500 GiB) |
| 12 meses | 34 | 15,63 MiB | 93,01 MiB | **139,05 MiB** (0,136 GiB) | 863,69 MiB (0,843 GiB) |
| 24 meses | 34 | 28,07 MiB | 167,04 MiB | **249,72 MiB** (0,244 GiB) | 1 551,06 MiB (1,515 GiB) |
| 36 meses | 34 | 50,42 MiB | 299,98 MiB | **448,46 MiB** (0,438 GiB) | 2 785,48 MiB (2,720 GiB) |

### Escenario C — Crecimiento alto: **10 % mensual** (adopción masiva de evidencias en `bytea` cada ciclo)

| Horizonte | Snapshots en Drive | 1 snapshot `B(m)` | Historial deduplicado | Con papelera + 30 % margen | Cota sin deduplicación (+papelera +30 %) |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 mes | 18 | 9,58 MiB | 33,99 MiB | **50,82 MiB** (0,050 GiB) | 280,07 MiB (0,274 GiB) |
| 6 meses | 27 | 15,42 MiB | 75,56 MiB | **112,97 MiB** (0,110 GiB) | 676,59 MiB (0,661 GiB) |
| 12 meses | 34 | 27,32 MiB | 162,55 MiB | **243,01 MiB** (0,237 GiB) | 1 509,38 MiB (1,474 GiB) |
| 24 meses | 34 | 85,74 MiB | 510,15 MiB | **762,67 MiB** (0,745 GiB) | 4 737,08 MiB (4,626 GiB) |
| 36 meses | 34 | 269,09 MiB | 1 601,06 MiB | **2 393,58 MiB** (2,337 GiB) | 14 866,98 MiB (14,519 GiB) |

### Almacenamiento temporal y local requerido en la VM (`cert-qr`)

- **Repositorio local (7 diarios):** bajo escenario esperado (5 %/mes) a 36 meses ocupará ~`120–450 MiB`; en escenario alto (10 %/mes) hasta ~`2,5 GiB`.
- **Staging temporal durante `run` y `restore-test`:** `MIN_FREE_MULTIPLIER=3` sobre el último dump más `MIN_FREE_MARGIN_MB=256` (mínimo `2048 MiB`). Con `104,66 GiB` libres actuales en `/`, la VM tiene margen amplio para los 36 meses.

---

## 4. Discrepancia de cuota en Google Drive (15 GB vs. 100 TiB)

Al consultar la cuenta `drive.tutoria@unas.edu.pe` se observaron dos cifras distintas:

1. **Interfaz web de Google Drive:** muestra **15 GB** disponibles para el usuario.
2. **`rclone about gdrive: --json`:** devuelve `total = 109 951 162 777 600` B (~**100 TiB**, con `20,9 TiB` en `other` compartidos), que corresponde al *pool* organizacional de Google Workspace `unas.edu.pe`, no a una cuota individual ilimitada garantizada para la cuenta.

Para evitar que `status.json` haga creer al monitor que la cuota está siempre en `0 %`:
- [`Code.gs`](../monitor/Code.gs) consulta `DriveApp.getStorageLimit()` cuando es menor que `limit_bytes`, y admite además la propiedad **`QUOTA_LIMIT_OVERRIDE_BYTES`** (por ejemplo `16106127360` para 15 GiB) para fijar el límite real asignado por TI.

---

## 5. Recomendación concreta de capacidad a 36 meses

- Con **15 GB** (límite visible hoy en Drive) quedan cubiertos los escenarios bajo y esperado (`~0,15 GiB` a `~2,72 GiB`), pero el umbral de alerta preventiva está en el **80 %** (`12 GiB`) y la cota superior sin deduplicación del escenario alto (10 %/mes) llega a **`14,52 GiB`**.
- **Recomendación para solicitar a TI:** asignar **30 GB** a `drive.tutoria@unas.edu.pe` (o confirmar por escrito que la cuenta participa en el *pool* institucional con al menos 30 GB garantizados para los próximos 36 meses). Con **30 GB** se cubren holgadamente todos los escenarios (incluida la papelera de 30 días y el margen +30 %) sin disparar alertas al 80 %.

---

## 6. Mensaje sugerido para el administrador de TI (WhatsApp)

```text
Buen día. Ya quedaron implementados y probados los respaldos diarios automáticos cifrados del Sistema de Tutoría (SGT) hacia Google Drive (drive.tutoria@unas.edu.pe), con retención de 14 diarios, 8 semanales y 12 mensuales, y prueba semanal de restauración.

Con base en las mediciones reales de producción hoy (BD 60.7 MiB; cada respaldo cifrado y comprimido ocupa ~8.7 MiB):
- Escenario esperado (5 % crecimiento mensual, 36 meses + papelera + 30 % margen): ~0.44 GiB con deduplicación (cota máxima sin deduplicación: ~2.72 GiB).
- Escenario alto (10 % mensual por evidencias PDF/imagen): ~2.34 GiB con deduplicación (cota máxima: ~14.52 GiB).

Capacidad recomendada a 36 meses: **30 GB** en `drive.tutoria@unas.edu.pe` (actualmente la web muestra 15 GB aunque la API reporta el pool institucional de Workspace). Con 30 GB operamos los 3 años sin llegar al umbral de alerta del 80 %.

Pendientes menores de TI cuando puedan apoyarnos:
1) Habilitar en GCP permisos para crear el cliente OAuth propio en el proyecto `tutoria-backups` (`psychic-heading-518113-t9`) de `drive.tutoria@unas.edu.pe` (el cliente compartido de rclone tendrá límite estricto desde abril 2027).
2) (Opcional) Si desean usar Antigravity dentro de la VM `192.168.10.122`, cambiar el tipo de CPU virtual de `qemu64` a `host` (o habilitar `pclmulqdq`).
```
