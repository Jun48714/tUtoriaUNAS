/**
 * Monitor de respaldos de Tutoría UNAS — Apps Script independiente (V8).
 *
 * DESPLIEGUE (una vez):
 *   1. En script.google.com cree un proyecto independiente (no vinculado a una hoja)
 *      con la cuenta dueña del Drive donde rclone publica production/reports/.
 *   2. Pegue este archivo en Code.gs y el contenido de appsscript.json en
 *      "Configuración del proyecto → Mostrar el archivo de manifiesto appsscript.json".
 *      El manifiesto fija timeZone America/Lima, runtime V8 y los oauthScopes
 *      drive.readonly, script.send_mail y script.scriptapp (este último lo exige
 *      ScriptApp para crear el disparador horario; userinfo.email no hace falta).
 *   3. Edite las Script Properties (Configuración del proyecto → Propiedades de la
 *      secuencia de comandos) si desea cambiar: ALERT_EMAIL (por defecto
 *      drive.tutoria@unas.edu.pe), STATUS_FILE_NAME (status.json),
 *      RESTORE_STATUS_FILE_NAME (restore-status.json), STALE_HOURS (26),
 *      RESTORE_STALE_DAYS (8), QUOTA_WARN (80), QUOTA_CRIT (90).
 *      Opcional: INITIAL_GRACE_HOURS (0) para silenciar durante N horas las alertas
 *      por archivo AUSENTE tras el primer setup (nunca silencia JSON corrupto ni
 *      errores de lectura). No guarde secretos: este script no los necesita.
 *   4. Ejecute setup() desde el editor y autorice los permisos. setup() instala /
 *      repara las propiedades, crea UN disparador time-driven cada hora para
 *      checkBackups() si no existe (idempotente; no duplica ni lo recrea) y guarda
 *      SETUP_AT_ISO. Después ejecute checkBackups() manualmente para comprobar y
 *      testAlert() para verificar el correo. El monitor se ejecuta cada hora.
 *
 * QUÉ HACE checkBackups():
 *   - Busca en Drive por nombre (DriveApp.getFilesByName) el archivo más reciente
 *     por lastUpdated de status.json y restore-status.json (los publica rclone en
 *     production/reports/; la cuenta dueña puede verlos). No usa la API de Drive
 *     para escribir ni necesita tokens: sólo lee.
 *   - Alerta a ALERT_EMAIL, como máximo UNA VEZ POR DÍA (fecha America/Lima) por
 *     cada condición, guardando el registro en ALERT_LEDGER_V1 (ScriptProperties).
 *     La marca se persiste justo antes de enviar: si el envío falla se registra en
 *     el log pero no se reintenta ese día (así nunca se duplica). El registro se
 *     compacta a las claves del día en curso.
 *   - Condiciones (clave / asunto):
 *       1 backup_failed / backup_unreadable: status.json con result != 'OK' o
 *         error presente; o status.json existente con JSON inválido.
 *       2 backup_stale: last_success_at ausente, inválido o con antigüedad
 *         > STALE_HOURS; o no existe status.json en Drive (posible VM caída, sin
 *         internet, token rclone inválido, monitor aún sin datos). Si el archivo
 *         está corrupto se alerta por (1) y no se evalúa antigüedad.
 *       3 quota_warn / quota_crit: quota.percent (o used_bytes/limit_bytes si
 *         percent falta) >= QUOTA_WARN / >= QUOTA_CRIT. Si quota es null no se
 *         alerta. Al alcanzar el umbral crítico se envía sólo la alerta crítica.
 *       4 restore_test: restore-status.json con result != 'OK' o error presente;
 *         archivo ausente, ilegible o JSON inválido; o última ejecución OK con
 *         antigüedad > RESTORE_STALE_DAYS (se toma la fecha más reciente entre
 *         finished_at y last_success_at). Es una sola condición diaria: si falla
 *         y además está vencida se envía un único correo con ambos datos.
 *   - Cualquier excepción inesperada se registra y se alerta por la condición
 *     monitor_error (una vez al día); nunca falla en silencio. Con archivos
 *     ausentes/corruptos checkBackups() NO lanza: alerta por la condición que
 *     corresponda. El cuerpo del correo es breve, en español, sin secretos ni
 *     datos personales: timestamp, hostname, run_id y campos de estado útiles.
 *
 * FUNCIONES PÚBLICAS: setup(), checkBackups(), testAlert(), clearAlertLedger().
 *   - testAlert(): envía inmediatamente un correo de prueba a ALERT_EMAIL; no toca
 *     el registro de alertas. Si MailApp falla, lo registra y relanza el error.
 *   - clearAlertLedger(): borra ALERT_LEDGER_V1 (permite volver a alertar hoy).
 *   - checkBackups() devuelve un resumen (útil al ejecutar a mano desde el editor).
 *
 * Este archivo no incluye tokens, contraseñas ni datos personales. El envío usa
 * MailApp.sendEmail (cuota diaria de Gmail) y el lock evita solapamientos.
 */

var TZ = 'America/Lima';
var ALERT_PREFIX = '[SGT Respaldos] ';
var SENDER_NAME = 'SGT Respaldos';
var LEDGER_PROPERTY = 'ALERT_LEDGER_V1';
var SETUP_PROPERTY = 'SETUP_AT_ISO';
var DEFAULTS = {
  ALERT_EMAIL: 'drive.tutoria@unas.edu.pe',
  STATUS_FILE_NAME: 'status.json',
  RESTORE_STATUS_FILE_NAME: 'restore-status.json',
  STALE_HOURS: '26',
  RESTORE_STALE_DAYS: '8',
  QUOTA_WARN: '80',
  QUOTA_CRIT: '90',
  QUOTA_LIMIT_OVERRIDE_BYTES: ''
};
var NUMERIC_KEYS = ['STALE_HOURS', 'RESTORE_STALE_DAYS', 'QUOTA_WARN', 'QUOTA_CRIT'];

/** Instala/actualiza propiedades y el disparador horario. Idempotente. */
function setup() {
  var props = PropertiesService.getScriptProperties();
  var updated = [];

  Object.keys(DEFAULTS).forEach(function (key) {
    var current = props.getProperty(key);
    if (current === null || String(current).trim() === '') {
      props.setProperty(key, DEFAULTS[key]);
      updated.push(key);
    }
  });
  NUMERIC_KEYS.forEach(function (key) {
    var n = asFiniteNumber_(props.getProperty(key));
    if (n === null || n < 0) {
      props.setProperty(key, DEFAULTS[key]);
      updated.push(key);
    }
  });
  if (props.getProperty(SETUP_PROPERTY) === null) {
    props.setProperty(SETUP_PROPERTY, new Date().toISOString());
  }

  var ours = ScriptApp.getProjectTriggers().filter(function (t) {
    return t.getHandlerFunction() === 'checkBackups';
  });
  var removed = 0;
  var created = false;
  for (var i = 1; i < ours.length; i++) {
    ScriptApp.deleteTrigger(ours[i]);
    removed++;
  }
  if (ours.length === 0) {
    ScriptApp.newTrigger('checkBackups').timeBased().everyHours(1).create();
    created = true;
  }

  var summary = {
    ok: true,
    updated_properties: updated,
    trigger_created: created,
    duplicate_triggers_removed: removed,
    hourly_trigger_present: created || ours.length > 0,
    alert_email: cleanProp_(props, 'ALERT_EMAIL', DEFAULTS.ALERT_EMAIL)
  };
  log_('info', 'setup', summary);
  return summary;
}

/** Punto de entrada del disparador horario (también ejecutable a mano). */
function checkBackups() {
  var now = new Date();
  var lock = null;
  var summary = {
    ok: true,
    evaluated_at: now.toISOString(),
    date_lima: null,
    files: {},
    conditions_fired: [],
    alerts_sent: [],
    alerts_failed: [],
    deduped: []
  };

  try {
    lock = LockService.getScriptLock();
    if (!lock.tryLock(15000)) {
      log_('warn', 'lock_busy', { message: 'Otra ejecución del monitor sigue en curso; se omite esta.' });
      summary.ok = false;
      summary.skipped = 'lock_busy';
      return summary;
    }

    var cfg = getConfig_();
    var todayKey = Utilities.formatDate(now, TZ, 'yyyy-MM-dd');
    summary.date_lima = todayKey;
    var ledger = loadLedger_(todayKey);
    var ctx = { now: now, todayKey: todayKey, cfg: cfg, ledger: ledger, summary: summary };

    var backupReport = readReport_(cfg.statusFile);
    var restoreReport = readReport_(cfg.restoreFile);
    summary.files[cfg.statusFile] = reportSummary_(backupReport);
    summary.files[cfg.restoreFile] = reportSummary_(restoreReport);

    var backup = (backupReport.exists && !backupReport.corrupt) ? backupReport.data : null;
    var restore = (restoreReport.exists && !restoreReport.corrupt) ? restoreReport.data : null;
    var grace = initialGraceActive_(cfg, now);

    // --- Condición 1: respaldo fallido o status.json ilegible ----------------
    if (backupReport.corrupt) {
      fire_(ctx, 'backup_unreadable', 'status.json corrupto o ilegible', [
        'El archivo ' + cfg.statusFile + ' existe en Drive pero no se pudo interpretar como JSON.',
        'Detalle: ' + safeText_(backupReport.error || 'sin detalle', 300),
        'No se puede confirmar el estado ni la antigüedad del último respaldo hasta que se publique un reporte válido.',
        ''
      ].concat(headerLines_(now, '', '')));
    } else if (backup && (backup.result !== 'OK' || errorPresent_(backup))) {
      var failedLines = [
        'El último respaldo no terminó OK o registró un error.',
        '',
        'result: ' + safeText_(backup.result === undefined ? 'desconocido' : backup.result, 30),
        'exit_code: ' + safeText_(backup.exit_code === undefined ? 'desconocido' : backup.exit_code, 20),
        'finished_at: ' + safeText_(backup.finished_at || 'desconocido', 40),
        'last_success_at: ' + safeText_(backup.last_success_at || 'desconocido', 40)
      ].concat(describeError_(backup)).concat(['']).concat(headerLines_(now, backup.hostname, backup.run_id));
      fire_(ctx, 'backup_failed', 'Respaldo fallido' + runSuffix_(backup.run_id), failedLines);
    }

    // --- Condición 2: sin respaldo exitoso reciente -------------------------
    var backupStale = false;
    var backupStaleReason = '';
    var backupAgeHours = null;
    if (backup) {
      var lastSuccessMs = parseDateMs_(backup.last_success_at);
      if (lastSuccessMs === null) {
        backupStale = true;
        backupStaleReason = 'last_success_at ausente o inválido en ' + cfg.statusFile + '.';
      } else {
        backupAgeHours = (now.getTime() - lastSuccessMs) / 3600000;
        if (backupAgeHours > cfg.staleHours) {
          backupStale = true;
          backupStaleReason = 'el último éxito tiene ' + backupAgeHours.toFixed(1) + ' h y el umbral es ' + cfg.staleHours + ' h.';
        }
      }
    } else if (!backupReport.corrupt) {
      if (backupReport.readError) {
        backupStale = true;
        backupStaleReason = 'no se pudo leer ' + cfg.statusFile + ' en Drive: ' + safeText_(backupReport.error || 'error de acceso', 200);
      } else if (grace) {
        log_('info', 'initial_grace_skip', { condition: 'backup_stale', file: cfg.statusFile });
      } else {
        backupStale = true;
        backupStaleReason = 'no se encontró ' + cfg.statusFile + ' en Drive (posible VM caída, sin internet, token de rclone inválido o monitor aún sin datos).';
      }
    }
    if (backupStale) {
      var staleLines = [
        'No hay un respaldo exitoso reciente: ' + backupStaleReason,
        '',
        'Umbral: STALE_HOURS=' + cfg.staleHours + ' h.'
      ];
      if (backup) {
        staleLines.push('last_success_at: ' + safeText_(backup.last_success_at === undefined ? 'desconocido' : backup.last_success_at, 40));
        staleLines.push('result actual: ' + safeText_(backup.result === undefined ? 'desconocido' : backup.result, 30) + ' · exit_code: ' + safeText_(backup.exit_code === undefined ? 'desconocido' : backup.exit_code, 20));
        staleLines.push('run_id actual: ' + safeText_(backup.run_id || 'desconocido', 100));
      }
      staleLines = staleLines.concat([
        '',
        'Revise la VM, el timer tutoria-backup, la red y las credenciales de rclone/Google Drive.',
        ''
      ]).concat(headerLines_(now, backup ? backup.hostname : '', backup ? backup.run_id : ''));
      fire_(ctx, 'backup_stale', 'Sin respaldo exitoso reciente (>' + cfg.staleHours + ' h)', staleLines);
    }

    // --- Condición 3: cuota de Google Drive (sólo con status válido) ---------
    if (backup) {
      evaluateQuota_(ctx, backup);
    }

    // --- Condición 4: prueba de restauración fallida, ausente o vencida ------
    evaluateRestore_(ctx, restore, restoreReport, grace);

    summary.ok = true;
    summary.finished_at = new Date().toISOString();
    log_('info', 'check_done', summary);
    return summary;
  } catch (e) {
    log_('error', 'check_error', { error: errorText_(e, 800) });
    summary.ok = false;
    summary.error = errorText_(e, 300);
    try {
      sendMonitorError_(e, now);
    } catch (ignored) {
      log_('error', 'monitor_error_failed', { error: errorText_(ignored, 300) });
    }
    return summary;
  } finally {
    if (lock !== null) {
      try { lock.releaseLock(); } catch (ignoredRelease) {}
    }
  }
}

/** Envía una alerta de prueba inmediata (no toca el registro de alertas). */
function testAlert() {
  var cfg = getConfig_();
  var now = new Date();
  var subject = ALERT_PREFIX + 'Alerta de prueba — ' + Utilities.formatDate(now, TZ, 'yyyy-MM-dd HH:mm');
  var lines = [
    'Correo de prueba del monitor de respaldos de Tutoría UNAS.',
    '',
    'Fecha: ' + fmtLima_(now) + ' America/Lima · ' + now.toISOString(),
    'Destinatario configurado (ALERT_EMAIL): ' + cfg.alertEmail,
    'Archivos que vigila: ' + cfg.statusFile + ', ' + cfg.restoreFile,
    'Umbrales: respaldo > ' + cfg.staleHours + ' h sin éxito; restauración > ' + cfg.restoreStaleDays + ' días; cuota aviso ' + cfg.quotaWarn + ' % / crítico ' + cfg.quotaCrit + ' %.',
    '',
    'Si recibe este mensaje, MailApp y el correo configurado funcionan. Esta prueba no modifica el registro de alertas ni los umbrales.'
  ];
  try {
    MailApp.sendEmail({ to: cfg.alertEmail, subject: subject, body: lines.join('\n'), name: SENDER_NAME });
    log_('info', 'test_alert_sent', { to: cfg.alertEmail });
    return { ok: true, to: cfg.alertEmail };
  } catch (e) {
    log_('error', 'test_alert_failed', { error: errorText_(e, 300) });
    throw e;
  }
}

/** Borra el registro diario de alertas (opcional; tras esto se puede volver a alertar hoy). */
function clearAlertLedger() {
  var props = PropertiesService.getScriptProperties();
  props.deleteProperty(LEDGER_PROPERTY);
  log_('info', 'ledger_cleared', {});
  return { ok: true, cleared: LEDGER_PROPERTY };
}

/** Envía una alerta si no se envió ya hoy para esa condición; marca antes de enviar. */
function fire_(ctx, condition, subject, lines) {
  var key = ctx.todayKey + '|' + condition;
  if (ctx.ledger[key]) {
    ctx.summary.deduped.push(condition);
    log_('info', 'alert_deduped', { condition: condition, key: key });
    return false;
  }
  ctx.ledger[key] = ctx.now.toISOString();
  saveLedger_(ctx.ledger, ctx.todayKey);
  ctx.summary.conditions_fired.push(condition);
  var footer = [
    '',
    '— Monitor automático de respaldos de Tutoría UNAS. No responda a este mensaje.',
    'Archivos revisados en Drive: ' + ctx.cfg.statusFile + ' y ' + ctx.cfg.restoreFile + '.'
  ];
  var body = lines.concat(footer).join('\n');
  try {
    MailApp.sendEmail({ to: ctx.cfg.alertEmail, subject: ALERT_PREFIX + subject, body: body, name: SENDER_NAME });
    ctx.summary.alerts_sent.push(condition);
    log_('info', 'alert_sent', { condition: condition, subject: ALERT_PREFIX + subject });
    return true;
  } catch (e) {
    ctx.summary.alerts_failed.push(condition);
    log_('error', 'alert_send_failed', { condition: condition, error: errorText_(e, 300) });
    return false;
  }
}

/** Evalúa la cuota de Google Drive y alerta por aviso o crítico. */
function evaluateQuota_(ctx, backup) {
  var quota = backup.quota;
  if (quota === null || quota === undefined) {
    log_('info', 'quota_null', { message: 'quota es null; no se alerta por cuota.' });
    return;
  }
  if (typeof quota !== 'object' || Array.isArray(quota)) {
    log_('warn', 'quota_invalid', { message: 'quota no es un objeto; no se alerta por cuota.' });
    return;
  }
  var percent = asFiniteNumber_(quota.percent);
  var used = asFiniteNumber_(quota.used_bytes);
  var rawLimit = asFiniteNumber_(quota.limit_bytes);
  var limit = rawLimit;
  var limitSource = 'rclone_about';

  if (ctx.cfg.quotaLimitOverrideBytes !== null && ctx.cfg.quotaLimitOverrideBytes > 0) {
    limit = ctx.cfg.quotaLimitOverrideBytes;
    limitSource = 'override';
  } else if (typeof DriveApp !== 'undefined' && typeof DriveApp.getStorageLimit === 'function') {
    try {
      var driveLimit = asFiniteNumber_(DriveApp.getStorageLimit());
      if (driveLimit !== null && driveLimit > 0 && (limit === null || driveLimit < limit)) {
        limit = driveLimit;
        limitSource = 'drive_app';
      }
    } catch (eDriveLimit) {
      log_('warn', 'drive_storage_limit_error', { error: errorText_(eDriveLimit, 200) });
    }
  }

  if (used !== null && limit !== null && limit > 0) {
    if (limitSource !== 'rclone_about' || percent === null) {
      percent = (used / limit) * 100;
    }
  }
  if (percent === null) {
    log_('warn', 'quota_unreadable', { message: 'quota sin percent ni used_bytes/limit_bytes válidos; no se alerta.' });
    return;
  }
  ctx.summary.quota_percent = Math.round(percent * 100) / 100;
  ctx.summary.quota_limit_source = limitSource;
  var critical = percent >= ctx.cfg.quotaCrit;
  var warning = percent >= ctx.cfg.quotaWarn;
  if (!warning && !critical) return;

  var level = critical ? 'crítico' : 'aviso';
  var threshold = critical ? ctx.cfg.quotaCrit : ctx.cfg.quotaWarn;
  var condition = critical ? 'quota_crit' : 'quota_warn';
  var pctText = (Math.round(percent * 100) / 100).toString();
  var lines = [
    'La cuota de Google Drive está en ' + pctText + ' % (umbral ' + level + ': ' + threshold + ' %).',
    ''
  ];
  if (used !== null && limit !== null) {
    lines.push('Uso: ' + formatBytes_(used) + ' de ' + formatBytes_(limit) + ' (' + used + ' / ' + limit + ' bytes; fuente límite: ' + limitSource + ').');
  } else if (used !== null) {
    lines.push('Usado: ' + formatBytes_(used) + ' (' + used + ' bytes).');
  } else if (limit !== null) {
    lines.push('Límite: ' + formatBytes_(limit) + ' (' + limit + ' bytes; fuente: ' + limitSource + ').');
  }
  if (rawLimit !== null && limit !== null && rawLimit !== limit) {
    lines.push('Límite reportado por rclone about: ' + formatBytes_(rawLimit) + ' (' + rawLimit + ' bytes).');
  }
  if (quota.checked_at !== undefined && quota.checked_at !== null && quota.checked_at !== '') {
    lines.push('Cuota medida en: ' + safeText_(quota.checked_at, 40) + '.');
  }
  lines.push(critical
    ? 'Queda poco espacio: los respaldos pueden fallar. Revise ya la retención, los snapshots antiguos y la papelera de Drive.'
    : 'Planifique liberar espacio o revisar la retención antes de alcanzar el umbral crítico (' + ctx.cfg.quotaCrit + ' %).');
  lines = lines.concat(['']).concat(headerLines_(ctx.now, backup.hostname, backup.run_id));
  lines.push('last_success_at: ' + safeText_(backup.last_success_at || 'desconocido', 40));
  fire_(ctx, condition, 'Cuota de Google Drive al ' + pctText + ' % — ' + level, lines);
}

/** Evalúa restore-status.json: fallo, ausencia/ilegible o antigüedad > RESTORE_STALE_DAYS. */
function evaluateRestore_(ctx, restore, report, grace) {
  var cfg = ctx.cfg;
  var lines = [];
  var subject = '';
  var problem = false;

  if (report.readError) {
    problem = true;
    subject = 'Prueba de restauración: no se pudo leer restore-status.json';
    lines = [
      'No se pudo leer ' + cfg.restoreFile + ' en Drive: ' + safeText_(report.error || 'error de acceso', 300),
      'No se puede verificar si la prueba de restauración reciente sirve para recuperar.',
      ''
    ].concat(headerLines_(ctx.now, '', ''));
  } else if (report.corrupt) {
    problem = true;
    subject = 'restore-status.json corrupto o ilegible';
    lines = [
      cfg.restoreFile + ' existe en Drive pero no se pudo interpretar como JSON.',
      'Detalle: ' + safeText_(report.error || 'sin detalle', 300),
      'No se puede confirmar el resultado de la última prueba de restauración.',
      ''
    ].concat(headerLines_(ctx.now, '', ''));
  } else if (!restore) {
    if (grace) {
      log_('info', 'initial_grace_skip', { condition: 'restore_test', file: cfg.restoreFile });
      return;
    }
    problem = true;
    subject = 'Prueba de restauración sin reporte en Drive';
    lines = [
      'No se encontró ' + cfg.restoreFile + ' en Drive.',
      'La prueba de restauración no ha publicado su reporte (posible VM caída, error de rclone/cuota o que aún no se haya ejecutado).',
      'Sin este reporte no se sabe si el último snapshot remoto se puede restaurar.',
      ''
    ].concat(headerLines_(ctx.now, '', ''));
  } else {
    var failed = (restore.result !== 'OK') || errorPresent_(restore);
    var finishedMs = parseDateMs_(restore.finished_at);
    var lastSuccessMs = parseDateMs_(restore.last_success_at);
    var refMs = maxDateMs_([finishedMs, lastSuccessMs]);
    var ageDays = refMs === null ? null : (ctx.now.getTime() - refMs) / 86400000;
    var stale = (ageDays === null) || (ageDays > cfg.restoreStaleDays);
    if (!failed && !stale) return;
    problem = true;
    var detail = [
      'result: ' + safeText_(restore.result === undefined ? 'desconocido' : restore.result, 30),
      'exit_code: ' + safeText_(restore.exit_code === undefined ? 'desconocido' : restore.exit_code, 20),
      'snapshot_id: ' + safeText_(restore.snapshot_id || 'desconocido', 100),
      'finished_at: ' + safeText_(restore.finished_at || 'desconocido', 40),
      'last_success_at: ' + safeText_(restore.last_success_at || 'desconocido', 40)
    ].concat(describeError_(restore));
    var host = restore.hostname || (restore.hostname === undefined ? '' : restore.hostname);
    if (failed) {
      subject = 'Prueba de restauración fallida' + runSuffix_(restore.run_id) + (stale ? ' y vencida' : '');
      lines = ['La última prueba de restauración no terminó OK o registró un error.'];
      if (stale) {
        lines.push(ageDays === null
          ? 'Además no hay fecha de éxito reciente legible (umbral ' + cfg.restoreStaleDays + ' días).'
          : 'Además el último resultado OK tiene ' + ageDays.toFixed(1) + ' días (umbral ' + cfg.restoreStaleDays + ' días).');
      }
      lines.push('').push.apply(lines, detail);
    } else {
      subject = 'Prueba de restauración vencida (>' + cfg.restoreStaleDays + ' días)';
      lines = [
        'La última prueba de restauración OK tiene ' + (ageDays === null ? 'una antigüedad desconocida' : ageDays.toFixed(1) + ' días') + ' (umbral ' + cfg.restoreStaleDays + ' días).',
        'No hay evidencia reciente de que la copia remota se pueda restaurar.'
      ];
      lines.push('').push.apply(lines, detail);
    }
    lines.push('', 'Revise el timer tutoria-restore-test, restore-test.log y el snapshot remoto restic.').push('');
    lines = lines.concat(headerLines_(ctx.now, host, restore.run_id));
  }

  if (!problem) return;
  fire_(ctx, 'restore_test', subject, lines);
}

/** Alerta por error interno inesperado del monitor (condición monitor_error, 1/día). */
function sendMonitorError_(e, now) {
  try {
    var cfg = getConfig_();
    var day = Utilities.formatDate(now, TZ, 'yyyy-MM-dd');
    var ledger = loadLedger_(day);
    var key = day + '|monitor_error';
    if (ledger[key]) {
      log_('info', 'monitor_error_deduped', {});
      return;
    }
    ledger[key] = now.toISOString();
    saveLedger_(ledger, day);
    var lines = [
      'El monitor de respaldos encontró un error interno inesperado al revisar los reportes.',
      'Revise las ejecuciones del Apps Script (registro de ejecuciones) y los archivos status.json / restore-status.json en Drive.',
      '',
      'Error: ' + errorText_(e, 600),
      ''
    ].concat(headerLines_(now, '', ''));
    MailApp.sendEmail({
      to: cfg.alertEmail,
      subject: ALERT_PREFIX + 'Error interno del monitor',
      body: lines.join('\n'),
      name: SENDER_NAME
    });
    log_('error', 'monitor_error_sent', { error: errorText_(e, 300) });
  } catch (e2) {
    log_('error', 'monitor_error_failed', { error: errorText_(e2, 300) });
  }
}

// ---------------------------------------------------------------------------
// Lectura de Drive / propiedades / configuración
// ---------------------------------------------------------------------------

/** Lee el archivo de Drive por nombre; usa el más reciente por lastUpdated. */
function readReport_(name) {
  var out = {
    exists: false, corrupt: false, data: null, lastUpdated: null,
    candidates: 0, error: null, readError: false
  };
  var files = null;
  try {
    files = DriveApp.getFilesByName(name);
  } catch (e) {
    out.readError = true;
    out.error = 'DriveApp.getFilesByName falló: ' + errorText_(e, 300);
    return out;
  }
  var best = null;
  var bestMs = -1;
  var count = 0;
  try {
    while (files.hasNext()) {
      var f = files.next();
      var trashed = false;
      if (typeof f.isTrashed === 'function') {
        try { trashed = f.isTrashed(); } catch (ignoreTrash) {}
      }
      if (trashed) continue;
      count++;
      var updated = null;
      try { updated = f.getLastUpdated(); } catch (ignoreUpdated) {}
      var ms = (updated && typeof updated.getTime === 'function') ? updated.getTime() : 0;
      if (best === null || ms > bestMs) { best = f; bestMs = ms; }
    }
  } catch (e2) {
    out.readError = true;
    out.error = 'error iterando archivos de Drive: ' + errorText_(e2, 300);
    out.candidates = count;
    return out;
  }
  out.candidates = count;
  if (best === null) return out;
  out.exists = true;
  try {
    var updated2 = best.getLastUpdated();
    if (updated2 && typeof updated2.toISOString === 'function') out.lastUpdated = updated2.toISOString();
  } catch (ignoreUpdated2) {}

  var text = '';
  try {
    var blob = best.getBlob();
    text = blob.getDataAsString('UTF-8');
  } catch (e3) {
    out.corrupt = true;
    out.error = 'no se pudo leer el contenido: ' + errorText_(e3, 300);
    return out;
  }
  if (typeof text !== 'string') text = String(text);
  if (text.length > 0 && text.charCodeAt(0) === 0xFEFF) text = text.substring(1);
  var parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch (e4) {
    out.corrupt = true;
    out.error = 'JSON inválido: ' + errorText_(e4, 200);
    return out;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    out.corrupt = true;
    out.error = 'el JSON no es un objeto';
    return out;
  }
  out.data = parsed;
  return out;
}

function reportSummary_(report) {
  return {
    exists: report.exists,
    corrupt: report.corrupt,
    candidates: report.candidates,
    last_updated: report.lastUpdated,
    read_error: report.readError,
    error: report.error
  };
}

function getConfig_() {
  var props = PropertiesService.getScriptProperties();
  return {
    alertEmail: cleanProp_(props, 'ALERT_EMAIL', DEFAULTS.ALERT_EMAIL),
    statusFile: cleanProp_(props, 'STATUS_FILE_NAME', DEFAULTS.STATUS_FILE_NAME),
    restoreFile: cleanProp_(props, 'RESTORE_STATUS_FILE_NAME', DEFAULTS.RESTORE_STATUS_FILE_NAME),
    staleHours: readNumberProp_(props, 'STALE_HOURS', DEFAULTS.STALE_HOURS),
    restoreStaleDays: readNumberProp_(props, 'RESTORE_STALE_DAYS', DEFAULTS.RESTORE_STALE_DAYS),
    quotaWarn: readNumberProp_(props, 'QUOTA_WARN', DEFAULTS.QUOTA_WARN),
    quotaCrit: readNumberProp_(props, 'QUOTA_CRIT', DEFAULTS.QUOTA_CRIT),
    quotaLimitOverrideBytes: readOptionalPositiveNumberProp_(props, 'QUOTA_LIMIT_OVERRIDE_BYTES'),
    initialGraceHours: readNumberProp_(props, 'INITIAL_GRACE_HOURS', '0')
  };
}

function readOptionalPositiveNumberProp_(props, key) {
  var raw = props.getProperty(key);
  if (raw === null || raw === undefined || String(raw).trim() === '') return null;
  var n = asFiniteNumber_(raw);
  if (n === null || n <= 0) {
    log_('warn', 'config_invalid', { key: key, value: String(raw) });
    return null;
  }
  return n;
}

function cleanProp_(props, key, fallback) {
  var v = props.getProperty(key);
  if (v === null || v === undefined || String(v).trim() === '') return fallback;
  return String(v).trim();
}

function readNumberProp_(props, key, fallback) {
  var raw = props.getProperty(key);
  var n = asFiniteNumber_(raw);
  if (n === null || n < 0) {
    log_('warn', 'config_invalid', { key: key, value: raw === null ? null : String(raw) });
    return Number(fallback);
  }
  return n;
}

function initialGraceActive_(cfg, now) {
  if (!(cfg.initialGraceHours > 0)) return false;
  var iso = PropertiesService.getScriptProperties().getProperty(SETUP_PROPERTY);
  if (!iso) return false;
  var t = Date.parse(iso);
  if (!isFinite(t)) return false;
  return (now.getTime() - t) < cfg.initialGraceHours * 3600000;
}

function loadLedger_(todayKey) {
  var raw = PropertiesService.getScriptProperties().getProperty(LEDGER_PROPERTY);
  var ledger = {};
  if (raw === null || raw === undefined || String(raw).trim() === '') return ledger;
  var parsed = null;
  try { parsed = JSON.parse(String(raw)); } catch (e) { parsed = null; }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    log_('warn', 'ledger_unreadable', { message: 'ALERT_LEDGER_V1 inválido; se reinicia para hoy.' });
    return ledger;
  }
  var prefix = todayKey + '|';
  Object.keys(parsed).forEach(function (k) {
    if (k.indexOf(prefix) === 0) ledger[k] = parsed[k];
  });
  return ledger;
}

function saveLedger_(ledger, todayKey) {
  var compact = {};
  var prefix = todayKey + '|';
  Object.keys(ledger).forEach(function (k) {
    if (k.indexOf(prefix) === 0) compact[k] = ledger[k];
  });
  try {
    PropertiesService.getScriptProperties().setProperty(LEDGER_PROPERTY, JSON.stringify(compact));
  } catch (e) {
    log_('error', 'ledger_save_failed', { error: errorText_(e, 200) });
  }
}

// ---------------------------------------------------------------------------
// Helpers de formato / validación (sin datos personales)
// ---------------------------------------------------------------------------

function headerLines_(now, hostname, runId) {
  return [
    'Fecha: ' + fmtLima_(now) + ' America/Lima · ' + now.toISOString(),
    'Host: ' + safeText_(hostname || 'desconocido', 100),
    'run_id: ' + safeText_(runId || 'desconocido', 100)
  ];
}

function runSuffix_(runId) {
  var s = safeText_(runId || '', 40);
  return s ? ' — run ' + s : '';
}

function fmtLima_(date) {
  return Utilities.formatDate(date, TZ, 'yyyy-MM-dd HH:mm:ss');
}

function describeError_(obj) {
  var err = obj ? obj.error : null;
  if (err === null || err === undefined || err === '') return ['error: —'];
  if (typeof err === 'object' && !Array.isArray(err)) {
    return [
      'error.code: ' + safeText_(err.code === undefined || err.code === null ? '—' : err.code, 30),
      'error.phase: ' + safeText_(err.phase === undefined || err.phase === null ? '—' : err.phase, 80),
      'error.message: ' + safeText_(err.message === undefined || err.message === null ? '—' : err.message, 500)
    ];
  }
  return ['error: ' + safeText_(err, 500)];
}

function errorPresent_(obj) {
  if (!obj) return false;
  var err = obj.error;
  if (err === null || err === undefined) return false;
  if (typeof err === 'string') return err.trim().length > 0;
  if (typeof err === 'object') return Object.keys(err).length > 0;
  return Boolean(err);
}

function asFiniteNumber_(value) {
  if (typeof value === 'number') return isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    var n = Number(value);
    return isFinite(n) ? n : null;
  }
  return null;
}

function parseDateMs_(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' && isFinite(value)) return value < 1e12 ? value * 1000 : value;
  if (typeof value === 'object' && typeof value.getTime === 'function') {
    var t = value.getTime();
    return isFinite(t) ? t : null;
  }
  var s = String(value).trim();
  if (s === '') return null;
  var ms = Date.parse(s);
  return isFinite(ms) ? ms : null;
}

function maxDateMs_(values) {
  var best = null;
  for (var i = 0; i < values.length; i++) {
    if (values[i] !== null && values[i] !== undefined && (best === null || values[i] > best)) best = values[i];
  }
  return best;
}

function safeText_(value, max) {
  var s = (value === null || value === undefined) ? '' : String(value);
  s = s.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  var limit = max || 300;
  if (s.length > limit) s = s.substring(0, limit);
  return s;
}

function errorText_(e, max) {
  var s = '';
  if (e === null || e === undefined) s = 'error desconocido';
  else if (typeof e === 'string') s = e;
  else s = String(e.message ? e.message : e);
  return safeText_(s, max || 300);
}

function formatBytes_(n) {
  var num = Number(n);
  if (!isFinite(num)) return String(n);
  var units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  var i = 0;
  var v = num;
  while (v >= 1024 && i < units.length - 1) { v = v / 1024; i++; }
  return (i === 0 ? String(num) : v.toFixed(2)) + ' ' + units[i];
}

function log_(level, event, fields) {
  var entry = { ts: new Date().toISOString(), level: level, event: event };
  if (fields && typeof fields === 'object') {
    Object.keys(fields).forEach(function (k) {
      if (k !== 'ts' && k !== 'level' && k !== 'event') entry[k] = fields[k];
    });
  }
  try { Logger.log(JSON.stringify(entry)); } catch (ignored) {}
}
