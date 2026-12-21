# Monitor externo en Google Apps Script (`deploy/backups/monitor/`)

Vigila en Google Drive los reportes publicados por la VM (`production/reports/status.json` y `restore-status.json`) y envía alertas por correo cuando:
- El respaldo falla (`backup_failed` / `backup_unreadable`).
- No hay respaldo exitoso reciente en más de 26 horas (`backup_stale`: detecta VM caída, corte de red o token OAuth expirado).
- La cuota de Drive alcanza el 80 % (`quota_warn`) o 90 % (`quota_crit`).
- La prueba semanal de restauración falla, falta o supera 8 días (`restore_test`).

## Archivos
- `Code.gs`: lógica del monitor (`setup`, `checkBackups`, `testAlert`, `clearAlertLedger`).
- `appsscript.json`: zona horaria `America/Lima`, runtime V8 y scopes mínimos (`drive.readonly`, `script.send_mail`, `script.scriptapp`).

## Despliegue rápido

### Con `clasp` (si está autenticado con `drive.tutoria@unas.edu.pe`)
```bash
clasp create --type standalone --title "SGT UNAS - Monitor de Respaldos"
clasp push --force
clasp open-script
```

### Manual en `script.google.com`
1. Ingresar a [script.google.com](https://script.google.com) con la cuenta `drive.tutoria@unas.edu.pe`.
2. Crear un **Nuevo proyecto** independiente.
3. Reemplazar el contenido de `Código.gs` por `Code.gs`.
4. En **Configuración del proyecto**, habilitar *Mostrar el archivo de manifiesto `appsscript.json`* y pegar `appsscript.json`.
5. Ejecutar la función **`setup()`** desde el editor y aceptar los permisos solicitados (crea las propiedades por defecto y un disparador cada hora para `checkBackups`).
6. Ejecutar **`testAlert()`** para confirmar la recepción del correo de prueba en `drive.tutoria@unas.edu.pe`, y **`checkBackups()`** para validar la lectura de `status.json` y `restore-status.json`.

## Propiedades configurables (`ScriptProperties`)
| Propiedad | Valor por defecto | Uso |
| --- | --- | --- |
| `ALERT_EMAIL` | `drive.tutoria@unas.edu.pe` | Destinatario de alertas |
| `STATUS_FILE_NAME` | `status.json` | Reporte diario de respaldo |
| `RESTORE_STATUS_FILE_NAME` | `restore-status.json` | Reporte semanal de restauración |
| `STALE_HOURS` | `26` | Horas máximas sin éxito |
| `RESTORE_STALE_DAYS` | `8` | Días máximos sin restore-test OK |
| `QUOTA_WARN` / `QUOTA_CRIT` | `80` / `90` | Umbrales de cuota (%) |
| `QUOTA_LIMIT_OVERRIDE_BYTES` | *(vacío)* | Límite manual en bytes (p. ej. `16106127360` para 15 GiB si `rclone about` reporta el pool de organización) |
| `INITIAL_GRACE_HOURS` | `0` | Gracia inicial tras `setup()` para archivo ausente |
