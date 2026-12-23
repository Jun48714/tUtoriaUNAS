import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Alert } from '../../components/ui/Alert';
import { Card, CardBody } from '../../components/ui/Card';
import type { Column } from '../../components/ui/DataTable';
import { DataTable } from '../../components/ui/DataTable';
import { DirectoryPage } from '../../components/ui/DirectoryPage';
import { EmptyState } from '../../components/ui/EmptyState';
import {
  CalendarClock,
  Check,
  CircleAlert,
  CircleCheck,
  Clock,
  Database,
  Download,
  Eye,
  EyeOff,
  History,
  Hourglass,
  KeyRound,
  LoaderCircle,
  Save,
  Server,
  ShieldAlert,
  ShieldCheck,
  X,
} from '../../components/ui/icons';
import { MetricGroup } from '../../components/ui/MetricGroup';
import { PageHeading } from '../../components/ui/PageHeading';
import { Progress } from '../../components/ui/Progress';
import { Sheet } from '../../components/ui/Sheet';
import { Stat } from '../../components/ui/Stat';
import { Badge } from '../../components/ui/StatusBadge';
import { SuccessNotice } from '../../components/ui/SuccessNotice';
import { ApiError } from '../../services/apiClient';
import { API_MODE } from '../../services/apiConfig';
import {
  construirDesgloseRestauracion,
  formatearBytes,
  formatearDuracion,
  formatearFechaHoraLima,
  obtenerEstadoRespaldos,
  solicitarActualizacionRespaldos,
  solicitarRespaldoAhora,
  solicitarRestauracionBd,
} from '../../services/apiRespaldos';
import type {
  DesgloseFase,
  EstadoRespaldosDto,
  SnapshotRespaldo,
  TareaRespaldo,
} from '../../services/apiRespaldos';
import { refrescarApi } from '../../services/apiTutoria';
import '../../styles/coord-backups.css';

function formatearDuracionCorta(segundos: number | null | undefined): string {
  if (segundos === null || segundos === undefined || !Number.isFinite(segundos)) return '—';
  const r = Math.max(0, Math.round(segundos));
  const min = Math.floor(r / 60);
  const seg = r % 60;
  if (min === 0) return `${seg} s`;
  if (seg === 0) return `${min} min`;
  return `${min}m ${seg}s`;
}

function formatearFechaCorta(dateKey: string): string {
  const partes = dateKey.split('-');
  if (partes.length !== 3) return dateKey;
  const fecha = new Date(Number(partes[0]), Number(partes[1]) - 1, Number(partes[2]));
  if (Number.isNaN(fecha.getTime())) return dateKey;
  return new Intl.DateTimeFormat('es-PE', { day: 'numeric', month: 'short' }).format(fecha);
}

function etiquetaHoraLima(hourLima: string | number): string {
  if (typeof hourLima === 'number') return `${String(hourLima).padStart(2, '0')}:00`;
  return hourLima.includes(':') ? hourLima : `${hourLima}:00`;
}

function etiquetaAccion(accion: TareaRespaldo['action']): string {
  if (accion === 'restore') return 'Restaurando base de datos';
  if (accion === 'backup') return 'Respaldo hacia Google Drive';
  return 'Sincronizando Google Drive';
}

function claseSegmento(key: string): string {
  if (key === 'safety_backup') return 'safety';
  if (key === 'download_snapshot') return 'download';
  if (key === 'verify_integrity') return 'verify';
  if (key === 'restore_database') return 'restore';
  return 'counts';
}

function etiquetaCortaFase(key: string, inLocal: boolean): string {
  if (key === 'safety_backup') return 'Copia previa';
  if (key === 'download_snapshot') return inLocal ? 'Local' : 'Drive';
  if (key === 'verify_integrity') return 'SHA-256';
  if (key === 'restore_database') return 'PostgreSQL';
  return 'Conteos';
}

function iconoPaso(estado: 'pending' | 'running' | 'done' | 'failed') {
  if (estado === 'done') return <CircleCheck aria-hidden="true" />;
  if (estado === 'running')
    return <LoaderCircle className="coord-backups__spin" aria-hidden="true" />;
  if (estado === 'failed') return <CircleAlert aria-hidden="true" />;
  return <Clock aria-hidden="true" />;
}

function BarraFases({
  fases,
  totalSegundos,
  inLocal,
}: {
  fases: DesgloseFase[];
  totalSegundos: number;
  inLocal: boolean;
}) {
  const base = Math.max(
    1,
    fases.reduce((acc, f) => acc + f.seconds, 0),
  );
  return (
    <div className="coord-backups__timeline">
      <div className="coord-backups__timeline-head">
        <span>{inLocal ? 'Estimado desde copia local' : 'Estimado desde Google Drive'}</span>
        <strong>{formatearDuracion(totalSegundos)}</strong>
      </div>
      <div
        className="coord-backups__bar"
        role="img"
        aria-label={`Duración estimada por fase: ${formatearDuracion(totalSegundos)} en total`}
      >
        {fases.map((fase) => (
          <div
            key={fase.key}
            className={`coord-backups__seg coord-backups__seg--${claseSegmento(fase.key)}`}
            style={{
              flexGrow: Math.max(1, fase.seconds),
              flexBasis: `${(fase.seconds / base) * 100}%`,
            }}
            title={`${fase.label}: ${formatearDuracion(fase.seconds)}`}
          />
        ))}
      </div>
      <ul className="coord-backups__legend">
        {fases.map((fase) => (
          <li key={fase.key}>
            <span
              className={`coord-backups__dot coord-backups__dot--${claseSegmento(fase.key)}`}
              aria-hidden="true"
            />
            <span>{etiquetaCortaFase(fase.key, inLocal)}</span>
            <strong className="coord-backups__mono">{fase.seconds}s</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Panel institucional de respaldos en Google Drive y restauración de PostgreSQL.
 */
export function CoordBackups() {
  const fechaInputId = useId();
  const confirmacionId = useId();
  const passwordId = useId();

  const [estado, setEstado] = useState<EstadoRespaldosDto | null>(null);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState('');
  const [avisoOk, setAvisoOk] = useState('');
  const [enviandoAccion, setEnviandoAccion] = useState<'refresh' | 'backup' | null>(null);
  const [tareaOcultaId, setTareaOcultaId] = useState<string | null>(null);

  const [fechaFiltro, setFechaFiltro] = useState('');
  const [soloSemana, setSoloSemana] = useState(false);

  const [snapshotElegido, setSnapshotElegido] = useState<SnapshotRespaldo | null>(null);
  const [confirmacion, setConfirmacion] = useState('');
  const [password, setPassword] = useState('');
  const [verPassword, setVerPassword] = useState(false);
  const [enviandoRestaurar, setEnviandoRestaurar] = useState(false);
  const [errorModal, setErrorModal] = useState('');

  const [ahoraMs, setAhoraMs] = useState(() => Date.now());
  const prevTareaEstadoRef = useRef<string | null>(null);

  const aplicarDatosEstado = useCallback((datos: EstadoRespaldosDto) => {
    const tarea = datos.tareaActual ?? null;
    const claveActual = tarea ? `${tarea.request_id}:${tarea.status}` : null;
    const previo = prevTareaEstadoRef.current;
    prevTareaEstadoRef.current = claveActual;

    setEstado(datos);
    setErrorCarga('');
    setCargando(false);

    if (previo && previo.endsWith(':running') && tarea?.status === 'succeeded') {
      if (tarea.action === 'restore') {
        setAvisoOk(`BD restaurada al respaldo ${tarea.snapshot_label ?? ''}.`);
        if (API_MODE) void refrescarApi();
      } else if (tarea.action === 'backup') {
        setAvisoOk('Respaldo completado y guardado en Drive.');
      } else {
        setAvisoOk('Lista de Drive actualizada.');
      }
    }
  }, []);

  const cargarEstado = useCallback(async () => {
    try {
      const datos = await obtenerEstadoRespaldos();
      aplicarDatosEstado(datos);
    } catch (err) {
      setErrorCarga(
        err instanceof Error ? err.message : 'No se pudo consultar el estado de los respaldos.',
      );
      setCargando(false);
    }
  }, [aplicarDatosEstado]);

  useEffect(() => {
    const controller = new AbortController();
    obtenerEstadoRespaldos(controller.signal)
      .then((datos) => {
        if (!controller.signal.aborted) aplicarDatosEstado(datos);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setErrorCarga(
          err instanceof Error ? err.message : 'No se pudo consultar el estado de los respaldos.',
        );
        setCargando(false);
      });
    return () => controller.abort();
  }, [aplicarDatosEstado]);

  const tareaActual = estado?.tareaActual ?? null;
  const hayTareaEnCurso = tareaActual?.status === 'running';

  // Ocultar el ruido de un `refresh` ya completado; mostrar siempre tareas en curso, errores o restore/backup recientes.
  const mostrarTarjetaTarea = Boolean(
    tareaActual &&
    tareaActual.request_id !== tareaOcultaId &&
    (tareaActual.status === 'running' ||
      tareaActual.status === 'failed' ||
      tareaActual.action === 'restore' ||
      tareaActual.action === 'backup'),
  );

  useEffect(() => {
    if (!hayTareaEnCurso) return;
    const timer = window.setInterval(() => {
      void cargarEstado();
    }, 2000);
    return () => window.clearInterval(timer);
  }, [hayTareaEnCurso, cargarEstado]);

  useEffect(() => {
    if (!hayTareaEnCurso) return;
    const tick = window.setInterval(() => setAhoraMs(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [hayTareaEnCurso]);

  const catalogo = estado?.catalogo ?? null;
  const snapshots = useMemo(() => catalogo?.snapshots ?? [], [catalogo]);
  const ultimoSnapshot = useMemo(
    () => snapshots.find((s) => s.is_latest) ?? snapshots[0] ?? null,
    [snapshots],
  );

  const snapshotsFiltrados = useMemo(() => {
    let lista = snapshots;
    if (fechaFiltro) {
      lista = lista.filter((s) => s.date_key === fechaFiltro);
    } else if (soloSemana && snapshots.length > 0) {
      const base = new Date(snapshots[0]!.time).getTime();
      const limite = base - 7 * 24 * 60 * 60 * 1000;
      lista = lista.filter((s) => {
        const ms = new Date(s.time).getTime();
        return Number.isFinite(ms) ? ms >= limite : true;
      });
    }
    return lista;
  }, [snapshots, fechaFiltro, soloSemana]);

  const desgloseUltimo = useMemo(() => {
    if (!catalogo?.timings || !ultimoSnapshot) return null;
    return construirDesgloseRestauracion(catalogo.timings, ultimoSnapshot.in_local);
  }, [catalogo, ultimoSnapshot]);

  const desgloseModal = useMemo(() => {
    if (!catalogo?.timings || !snapshotElegido) return null;
    return construirDesgloseRestauracion(catalogo.timings, snapshotElegido.in_local);
  }, [catalogo, snapshotElegido]);

  const tiemposEnVivo = useMemo(() => {
    if (!tareaActual) return null;
    const inicioMs = tareaActual.started_at ? Date.parse(tareaActual.started_at) : Number.NaN;
    const transcurrido =
      tareaActual.status === 'running' && Number.isFinite(inicioMs)
        ? Math.max(tareaActual.elapsed_seconds ?? 0, Math.round((ahoraMs - inicioMs) / 1000))
        : (tareaActual.elapsed_seconds ?? 0);
    const total = tareaActual.estimated_total_seconds ?? 0;
    const restante =
      tareaActual.status === 'running'
        ? Math.max(
            0,
            total > 0 ? total - transcurrido : (tareaActual.estimated_remaining_seconds ?? 0),
          )
        : 0;
    return { transcurrido, total, restante };
  }, [tareaActual, ahoraMs]);

  function tiempoEstimadoSnapshot(s: SnapshotRespaldo): number {
    if (catalogo?.timings) {
      return s.in_local
        ? catalogo.timings.total_local_seconds
        : catalogo.timings.total_drive_seconds;
    }
    return s.estimated_seconds;
  }

  async function manejarActualizar() {
    setEnviandoAccion('refresh');
    setErrorCarga('');
    setAvisoOk('');
    try {
      await solicitarActualizacionRespaldos();
      setAhoraMs(Date.now());
      await cargarEstado();
    } catch (err) {
      setErrorCarga(err instanceof Error ? err.message : 'No se pudo actualizar la lista.');
    } finally {
      setEnviandoAccion(null);
    }
  }

  async function manejarRespaldarAhora() {
    setEnviandoAccion('backup');
    setErrorCarga('');
    setAvisoOk('');
    try {
      await solicitarRespaldoAhora();
      setAhoraMs(Date.now());
      await cargarEstado();
    } catch (err) {
      setErrorCarga(err instanceof Error ? err.message : 'No se pudo iniciar el respaldo.');
    } finally {
      setEnviandoAccion(null);
    }
  }

  function abrirModalRestauracion(snapshot: SnapshotRespaldo) {
    setSnapshotElegido(snapshot);
    setConfirmacion('');
    setPassword('');
    setVerPassword(false);
    setErrorModal('');
  }

  function cerrarModal() {
    if (enviandoRestaurar) return;
    setSnapshotElegido(null);
    setPassword('');
    setConfirmacion('');
    setErrorModal('');
  }

  async function enviarRestauracion(evento: React.FormEvent) {
    evento.preventDefault();
    if (!snapshotElegido) return;
    setEnviandoRestaurar(true);
    setErrorModal('');
    setAvisoOk('');
    try {
      const resp = await solicitarRestauracionBd({
        snapshotId: snapshotElegido.id,
        password,
        confirmacion: confirmacion.trim(),
      });
      setSnapshotElegido(null);
      setPassword('');
      setConfirmacion('');
      setAhoraMs(Date.now());
      setAvisoOk(
        `Restauración iniciada (${formatearDuracion(resp.tiempoEstimadoSegundos ?? tiempoEstimadoSnapshot(snapshotElegido))} est.).`,
      );
      await cargarEstado();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorModal(err.message);
      } else {
        setErrorModal(err instanceof Error ? err.message : 'No se pudo iniciar la restauración.');
      }
    } finally {
      setEnviandoRestaurar(false);
    }
  }

  const columnas: Column<SnapshotRespaldo>[] = [
    {
      key: 'date_lima',
      header: 'Fecha (Lima)',
      sortable: true,
      sortValue: (s) => s.time,
      render: (s) => (
        <div className="coord-backups__date-cell">
          <strong className="coord-backups__mono">{s.date_lima}</strong>
          {s.is_latest && (
            <Badge tone="ok" icon={<Check />}>
              Actual
            </Badge>
          )}
        </div>
      ),
    },
    {
      key: 'short_id',
      header: 'ID',
      sortable: true,
      sortValue: (s) => s.short_id,
      render: (s) => (
        <Badge tone="neutro" mono>
          {s.short_id}
        </Badge>
      ),
    },
    {
      key: 'origin',
      header: 'Copia',
      render: (s) =>
        s.in_local ? (
          <Badge tone="info" icon={<Server />}>
            Drive + local
          </Badge>
        ) : (
          <Badge tone="violeta" icon={<Download />}>
            Solo Drive
          </Badge>
        ),
    },
    {
      key: 'size_bytes',
      header: 'Tamaño',
      sortable: true,
      sortValue: (s) => s.size_bytes,
      align: 'right',
      render: (s) => <span className="coord-backups__mono">{formatearBytes(s.size_bytes)}</span>,
    },
    {
      key: 'estimated_seconds',
      header: 'Estimado',
      sortable: true,
      sortValue: (s) => tiempoEstimadoSnapshot(s),
      align: 'right',
      render: (s) => (
        <span className="coord-backups__mono">{formatearDuracion(tiempoEstimadoSnapshot(s))}</span>
      ),
    },
    {
      key: 'acciones',
      header: 'Acción',
      align: 'right',
      render: (s) => (
        <button
          type="button"
          className={`coord-backups__restore-btn${s.is_latest ? ' coord-backups__restore-btn--primary' : ''}`}
          disabled={hayTareaEnCurso}
          onClick={() => abrirModalRestauracion(s)}
        >
          <History aria-hidden="true" />
          <span>Restaurar</span>
        </button>
      ),
    },
  ];

  const rtoPrueba = catalogo?.last_restore_test?.rto_seconds;
  const pruebaOk = catalogo?.last_restore_test?.result === 'OK';
  const puedeEnviarModal =
    confirmacion.trim().toUpperCase() === 'RESTAURAR' &&
    password.length > 0 &&
    !enviandoRestaurar &&
    !hayTareaEnCurso;

  return (
    <DirectoryPage className="coord-backups">
      <PageHeading
        eyebrow="Administración"
        title="Respaldos y restauración"
        description="Copia diaria 18:00 · Google Drive institucional"
        actions={
          <>
            <button
              type="button"
              className="btn btn-falcon-default"
              disabled={hayTareaEnCurso || enviandoAccion !== null}
              onClick={() => void manejarActualizar()}
            >
              <History aria-hidden="true" />{' '}
              {enviandoAccion === 'refresh' ? 'Actualizando...' : 'Actualizar'}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={hayTareaEnCurso || enviandoAccion !== null || !estado?.disponible}
              onClick={() => void manejarRespaldarAhora()}
            >
              <Save aria-hidden="true" />{' '}
              {enviandoAccion === 'backup' ? 'Respaldando...' : 'Respaldar ahora'}
            </button>
          </>
        }
      />

      {errorCarga && (
        <Alert tone="riesgo" title="Error al consultar respaldos">
          {errorCarga}
        </Alert>
      )}

      {avisoOk && <SuccessNotice>{avisoOk}</SuccessNotice>}

      {!cargando && estado && !estado.disponible && (
        <Alert tone="alerta" title="Servicio pendiente de inicializar">
          {estado.mensaje ?? 'Aún no se generó el catálogo inicial en el servidor.'}
        </Alert>
      )}

      {mostrarTarjetaTarea && tareaActual && (
        <Card
          className={`coord-backups__job ${
            tareaActual.status === 'succeeded'
              ? 'coord-backups__job--succeeded'
              : tareaActual.status === 'failed'
                ? 'coord-backups__job--failed'
                : ''
          }`}
        >
          <CardBody>
            <div className="coord-backups__job-head">
              <div className="coord-backups__job-title">
                {tareaActual.status === 'running' ? (
                  <LoaderCircle className="coord-backups__spin" aria-hidden="true" />
                ) : tareaActual.status === 'succeeded' ? (
                  <CircleCheck aria-hidden="true" />
                ) : (
                  <CircleAlert aria-hidden="true" />
                )}
                <span>{etiquetaAccion(tareaActual.action)}</span>
                {tareaActual.snapshot_label && (
                  <Badge tone="neutro" mono>
                    {tareaActual.snapshot_label}
                  </Badge>
                )}
              </div>

              <div className="coord-backups__job-meta">
                <span>
                  {formatearDuracion(tiemposEnVivo?.transcurrido ?? 0)}
                  {tareaActual.status === 'running' &&
                    ` · faltan ~${formatearDuracion(tiemposEnVivo?.restante ?? 0)}`}
                </span>
                {tareaActual.status !== 'running' && (
                  <button
                    type="button"
                    className="coord-backups__dismiss"
                    aria-label="Ocultar aviso"
                    onClick={() => setTareaOcultaId(tareaActual.request_id)}
                  >
                    <X aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            <Progress
              valor={tareaActual.percent ?? (tareaActual.status === 'succeeded' ? 100 : 10)}
              etiqueta={tareaActual.phase_label ?? 'Procesando'}
              variante={
                tareaActual.status === 'failed'
                  ? 'riesgo'
                  : tareaActual.status === 'running'
                    ? 'dorado'
                    : 'verde'
              }
            />

            {!!tareaActual.steps?.length && (
              <ol className="coord-backups__steps" aria-label="Fases de la operación">
                {tareaActual.steps.map((step, index) => (
                  <li
                    key={step.key}
                    className={`coord-backups__step coord-backups__step--${step.status}`}
                  >
                    <span className="coord-backups__step-label">
                      {iconoPaso(step.status)}
                      <span>
                        {index + 1}. {step.label}
                      </span>
                    </span>
                    <span className="coord-backups__mono">
                      {step.actual_seconds !== undefined && step.actual_seconds !== null
                        ? formatearDuracion(step.actual_seconds)
                        : formatearDuracion(step.estimated_seconds ?? 0)}
                    </span>
                  </li>
                ))}
              </ol>
            )}

            {tareaActual.counts && (
              <div className="coord-backups__counts-grid">
                <Badge tone="ok" mono>
                  {tareaActual.counts.tables} tablas
                </Badge>
                <Badge tone="ok" mono>
                  {tareaActual.counts.rows.toLocaleString('es-PE')} filas
                </Badge>
                {tareaActual.safety_dump_file && (
                  <Badge tone="info" mono>
                    Copia previa guardada
                  </Badge>
                )}
              </div>
            )}

            {tareaActual.status === 'failed' && tareaActual.error && (
              <div style={{ marginTop: 10 }}>
                <Alert tone="riesgo" title="Detalle del fallo">
                  {tareaActual.error}
                </Alert>
              </div>
            )}
          </CardBody>
        </Card>
      )}

      {catalogo && (
        <>
          <MetricGroup label="Resumen de respaldos">
            <Stat
              label="Último respaldo"
              value={ultimoSnapshot ? formatearFechaCorta(ultimoSnapshot.date_key) : '—'}
              note={
                ultimoSnapshot
                  ? `${ultimoSnapshot.date_lima.slice(11, 16)} · ${formatearBytes(ultimoSnapshot.size_bytes)}`
                  : 'Sin copias aún'
              }
              icon={<Database />}
              tone="verde"
            />
            <Stat
              label="Automático"
              value={etiquetaHoraLima(catalogo.schedule.hour_lima)}
              note="Todos los días · Lima"
              icon={<CalendarClock />}
              tone="info"
            />
            <Stat
              label="Desde Drive"
              value={formatearDuracionCorta(catalogo.timings.total_drive_seconds)}
              note={`Local: ${formatearDuracionCorta(catalogo.timings.total_local_seconds)}`}
              icon={<Hourglass />}
              tone="dorado"
            />
            <Stat
              label="Última prueba"
              value={
                rtoPrueba !== null && rtoPrueba !== undefined
                  ? formatearDuracionCorta(rtoPrueba)
                  : 'Pendiente'
              }
              note={
                catalogo.last_restore_test?.finished_at
                  ? `${pruebaOk ? 'OK' : 'Revisar'} · ${formatearFechaHoraLima(catalogo.last_restore_test.finished_at)}`
                  : 'Domingos 19:30'
              }
              icon={<ShieldCheck />}
              tone={pruebaOk ? 'verde' : 'violeta'}
            />
          </MetricGroup>

          {ultimoSnapshot && desgloseUltimo && (
            <Card className="coord-backups__hero">
              <CardBody>
                <div className="coord-backups__hero-inner">
                  <div className="coord-backups__hero-main">
                    <h2 className="coord-backups__hero-title">Último respaldo disponible</h2>
                    <p className="coord-backups__hero-date">{ultimoSnapshot.date_lima}</p>
                    <div className="coord-backups__chips">
                      <Badge tone="ok" mono>
                        {ultimoSnapshot.short_id}
                      </Badge>
                      <Badge tone="neutro" mono>
                        {formatearBytes(ultimoSnapshot.size_bytes)}
                      </Badge>
                      <Badge tone="info" icon={<Server />}>
                        {ultimoSnapshot.in_local ? 'Drive + local' : 'Solo Drive'}
                      </Badge>
                    </div>
                    <div className="coord-backups__hero-actions">
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={hayTareaEnCurso}
                        onClick={() => abrirModalRestauracion(ultimoSnapshot)}
                      >
                        <History aria-hidden="true" /> Restaurar último respaldo
                      </button>
                    </div>
                  </div>

                  <BarraFases
                    fases={desgloseUltimo.fases}
                    totalSegundos={desgloseUltimo.totalSegundos}
                    inLocal={ultimoSnapshot.in_local}
                  />
                </div>
              </CardBody>
            </Card>
          )}

          <Card>
            <CardBody>
              <div className="coord-backups__table-head" style={{ marginBottom: 14 }}>
                <h2>Historial en Drive</h2>
                <div className="coord-backups__toolbar">
                  <label className="sr-only" htmlFor={fechaInputId}>
                    Filtrar por fecha
                  </label>
                  <input
                    id={fechaInputId}
                    className="coord-backups__date-input"
                    type="date"
                    aria-label="Filtrar por fecha"
                    value={fechaFiltro}
                    onChange={(e) => {
                      setFechaFiltro(e.target.value);
                      setSoloSemana(false);
                    }}
                  />
                  <div className="coord-backups__segmented" role="group" aria-label="Rango">
                    <button
                      type="button"
                      className={`coord-backups__seg-btn${!fechaFiltro && !soloSemana ? ' is-active' : ''}`}
                      onClick={() => {
                        setFechaFiltro('');
                        setSoloSemana(false);
                      }}
                    >
                      Todo
                    </button>
                    <button
                      type="button"
                      className={`coord-backups__seg-btn${soloSemana && !fechaFiltro ? ' is-active' : ''}`}
                      onClick={() => {
                        setFechaFiltro('');
                        setSoloSemana(true);
                      }}
                    >
                      7 días
                    </button>
                  </div>
                  {fechaFiltro && (
                    <button
                      type="button"
                      className="btn btn-falcon-default btn-sm"
                      onClick={() => setFechaFiltro('')}
                    >
                      Limpiar
                    </button>
                  )}
                </div>
              </div>

              {snapshots.length === 0 ? (
                <EmptyState
                  title="Sin respaldos en Drive"
                  description="Pulsa «Respaldar ahora» o espera al cierre de las 18:00."
                />
              ) : snapshotsFiltrados.length === 0 ? (
                <EmptyState
                  title={`Sin respaldos el ${fechaFiltro}`}
                  description="Limpia el filtro para ver otras fechas."
                  action={
                    <button
                      type="button"
                      className="btn btn-falcon-default"
                      onClick={() => {
                        setFechaFiltro('');
                        setSoloSemana(false);
                      }}
                    >
                      Ver todo
                    </button>
                  }
                />
              ) : (
                <DataTable
                  caption="Historial de respaldos en Google Drive"
                  rows={snapshotsFiltrados}
                  columns={columnas}
                  rowKey={(s) => s.id}
                  initialSort={{ key: 'date_lima', direction: 'desc' }}
                  pagination="auto"
                  pageSize={10}
                  inlineActions
                />
              )}
            </CardBody>
          </Card>
        </>
      )}

      {snapshotElegido && desgloseModal && (
        <Sheet
          wide
          title="Confirmar restauración"
          description="Se reemplaza la base de datos actual por este respaldo."
          onClose={cerrarModal}
          footer={
            <>
              <button
                type="button"
                className="btn btn-falcon-default"
                disabled={enviandoRestaurar}
                onClick={cerrarModal}
              >
                Cancelar
              </button>
              <button
                type="submit"
                form="form-confirmar-restauracion"
                className="btn btn-danger"
                disabled={!puedeEnviarModal}
              >
                <ShieldAlert aria-hidden="true" />{' '}
                {enviandoRestaurar ? 'Iniciando...' : 'Restaurar BD'}
              </button>
            </>
          }
        >
          <form
            id="form-confirmar-restauracion"
            className="coord-backups__sheet-body"
            onSubmit={(e) => void enviarRestauracion(e)}
          >
            <div className="coord-backups__sheet-summary">
              <strong>{snapshotElegido.date_lima}</strong>
              <div className="coord-backups__chips">
                <Badge tone="neutro" mono>
                  {snapshotElegido.short_id}
                </Badge>
                <Badge tone="info" mono>
                  {formatearDuracion(desgloseModal.totalSegundos)}
                </Badge>
              </div>
            </div>

            <BarraFases
              fases={desgloseModal.fases}
              totalSegundos={desgloseModal.totalSegundos}
              inLocal={snapshotElegido.in_local}
            />

            <Alert tone="alerta">
              Se crea una copia preventiva automática antes de restaurar y revierte si ocurre un
              fallo.
            </Alert>

            {errorModal && <Alert tone="riesgo">{errorModal}</Alert>}

            <div className="coord-backups__field">
              <label htmlFor={confirmacionId}>
                Escribe <strong>RESTAURAR</strong> para continuar
              </label>
              <input
                id={confirmacionId}
                type="text"
                autoComplete="off"
                placeholder="RESTAURAR"
                value={confirmacion}
                onChange={(e) => setConfirmacion(e.target.value)}
                required
              />
            </div>

            <div className="coord-backups__field">
              <label htmlFor={passwordId}>
                <KeyRound aria-hidden="true" /> Contraseña de administrador
              </label>
              <div className="coord-backups__password-wrap">
                <input
                  id={passwordId}
                  type={verPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Tu contraseña de acceso"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  className="coord-backups__eye-btn"
                  aria-label={verPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  onClick={() => setVerPassword((v) => !v)}
                >
                  {verPassword ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                </button>
              </div>
            </div>
          </form>
        </Sheet>
      )}
    </DirectoryPage>
  );
}
