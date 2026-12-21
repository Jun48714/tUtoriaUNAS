import { apiJson } from './apiClient';
import { API_MODE } from './apiConfig';

export interface HorarioRespaldo {
  cron_label: string;
  timezone: string;
  hour_lima: string | number;
  next_run_at: string | null;
  retention_local_days: number;
  retention_remote: string;
}

export interface TiemposRestauracion {
  safety_backup_seconds: number;
  download_drive_seconds: number;
  download_local_seconds: number;
  verify_seconds: number;
  restore_db_seconds: number;
  verify_counts_seconds: number;
  total_drive_seconds: number;
  total_local_seconds: number;
}

export interface SnapshotRespaldo {
  id: string;
  short_id: string;
  time: string;
  date_lima: string;
  date_key: string;
  size_bytes: number;
  tags: string[];
  is_latest: boolean;
  in_local: boolean;
  estimated_seconds: number;
}

export interface UltimoRespaldoInfo {
  run_id?: string | null;
  result?: string | null;
  finished_at?: string | null;
  snapshot_id?: string | null;
  total_seconds?: number | null;
  database_dump_bytes?: number | null;
}

export interface UltimaPruebaRestauracionInfo {
  run_id?: string | null;
  result?: string | null;
  finished_at?: string | null;
  snapshot_id?: string | null;
  rto_seconds?: number | null;
  total_seconds?: number | null;
  counts_match?: boolean | null;
}

export interface CatalogoRespaldos {
  schema_version: number;
  updated_at: string;
  schedule: HorarioRespaldo;
  timings: TiemposRestauracion;
  last_backup: UltimoRespaldoInfo | null;
  last_restore_test: UltimaPruebaRestauracionInfo | null;
  snapshots: SnapshotRespaldo[];
}

export interface PasoTareaRespaldo {
  key: string;
  label: string;
  status: 'pending' | 'running' | 'done' | 'failed';
  estimated_seconds?: number;
  actual_seconds?: number | null;
}

export interface ConteosBd {
  tables: number;
  rows: number;
  foreign_keys: number;
  indexes: number;
  views: number;
  functions: number;
  triggers: number;
  sequences: number;
}

export interface TareaRespaldo {
  schema_version: number;
  request_id: string;
  action: 'refresh' | 'backup' | 'restore';
  snapshot_id?: string | null;
  snapshot_label?: string | null;
  requested_by?: string | null;
  status: 'running' | 'succeeded' | 'failed';
  phase?: string | null;
  phase_label?: string | null;
  phase_index?: number;
  total_phases?: number;
  percent?: number;
  started_at?: string | null;
  updated_at?: string | null;
  finished_at?: string | null;
  elapsed_seconds?: number;
  estimated_total_seconds?: number;
  estimated_remaining_seconds?: number;
  steps?: PasoTareaRespaldo[];
  safety_dump_file?: string | null;
  counts?: ConteosBd | null;
  error?: string | null;
}

export interface EstadoRespaldosDto {
  disponible: boolean;
  catalogo: CatalogoRespaldos | null;
  tareaActual: TareaRespaldo | null;
  mensaje?: string | null;
}

export interface SolicitarRestauracionInput {
  snapshotId: string;
  password: string;
  confirmacion: string;
}

export interface TareaRespaldoAceptadaDto {
  requestId: string;
  accion: string;
  snapshotId?: string | null;
  tiempoEstimadoSegundos?: number | null;
}

export function formatearDuracion(segundos: number | null | undefined): string {
  if (segundos === null || segundos === undefined || !Number.isFinite(segundos)) return '—';
  const redondeado = Math.max(0, Math.round(segundos));
  const min = Math.floor(redondeado / 60);
  const seg = redondeado % 60;
  if (min === 0) return `${seg} s`;
  if (seg === 0) return `${min} min`;
  return `${min} min ${seg} s`;
}

export function formatearBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function formatearFechaHoraLima(iso: string | null | undefined): string {
  if (!iso) return '—';
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return iso;
  return new Intl.DateTimeFormat('es-PE', {
    timeZone: 'America/Lima',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(fecha);
}

export interface DesgloseFase {
  key: string;
  label: string;
  seconds: number;
  detail: string;
}

export function construirDesgloseRestauracion(
  timings: TiemposRestauracion,
  inLocal: boolean,
): { fases: DesgloseFase[]; totalSegundos: number } {
  const descargaSegundos = inLocal
    ? timings.download_local_seconds
    : timings.download_drive_seconds;
  const fases: DesgloseFase[] = [
    {
      key: 'safety_backup',
      label: 'Respaldo de seguridad previo',
      seconds: timings.safety_backup_seconds,
      detail: 'Volcado preventivo de la base actual antes de modificar datos',
    },
    {
      key: 'download_snapshot',
      label: inLocal ? 'Extracción desde copia local' : 'Descarga cifrada desde Google Drive',
      seconds: descargaSegundos,
      detail: inLocal
        ? 'Lectura directa del repositorio cifrado en el servidor'
        : 'Transferencia OAuth cifrada y descompresión desde drive.tutoria@unas.edu.pe',
    },
    {
      key: 'verify_integrity',
      label: 'Verificación de integridad',
      seconds: timings.verify_seconds,
      detail: 'Validación de firma SHA-256 y estructura interna pg_restore --list',
    },
    {
      key: 'restore_database',
      label: 'Restauración en PostgreSQL 17',
      seconds: timings.restore_db_seconds,
      detail: 'Limpieza transaccional y recarga de esquemas, tablas y evidencias',
    },
    {
      key: 'verify_counts',
      label: 'Validación de tablas y conteos',
      seconds: timings.verify_counts_seconds,
      detail: 'Comprobación de filas, claves foráneas e índices restaurados',
    },
  ];
  const totalSegundos = inLocal ? timings.total_local_seconds : timings.total_drive_seconds;
  return { fases, totalSegundos };
}

/* ==========================================================================
   Modo demostración (solo cuando VITE_DATA_SOURCE=demo)
   ========================================================================== */

const DEMO_TIMINGS: TiemposRestauracion = {
  safety_backup_seconds: 3,
  download_drive_seconds: 36,
  download_local_seconds: 4,
  verify_seconds: 1,
  restore_db_seconds: 45,
  verify_counts_seconds: 4,
  total_drive_seconds: 89,
  total_local_seconds: 57,
};

const demoSnapshotsBase: SnapshotRespaldo[] = [
  {
    id: 'dc618972c5e3a42a1d9b0047a1c08d3c9f15a94a0e7b1102a74f0e1122334455',
    short_id: 'dc618972',
    time: '2026-12-18T23:00:08Z',
    date_lima: '2026-12-18 18:00:08',
    date_key: '2026-12-18',
    size_bytes: 53657807,
    tags: ['daily', 'production'],
    is_latest: true,
    in_local: true,
    estimated_seconds: 57,
  },
  {
    id: 'b8120c3194e1f6aa20124d5e9971c0ab183e544c9b223344556677889900aabb',
    short_id: 'b8120c31',
    time: '2026-12-17T23:00:11Z',
    date_lima: '2026-12-17 18:00:11',
    date_key: '2026-12-17',
    size_bytes: 53412190,
    tags: ['daily', 'production'],
    is_latest: false,
    in_local: true,
    estimated_seconds: 57,
  },
  {
    id: '7d993218b50c4e12fa98001bc34721ee4901aabbccddeeff0011223344556677',
    short_id: '7d993218',
    time: '2026-12-10T23:00:14Z',
    date_lima: '2026-12-10 18:00:14',
    date_key: '2026-12-10',
    size_bytes: 52108900,
    tags: ['weekly', 'production'],
    is_latest: false,
    in_local: false,
    estimated_seconds: 89,
  },
];

let demoTarea: TareaRespaldo | null = null;
let demoInicioMs = 0;

function construirEstadoDemo(): EstadoRespaldosDto {
  if (demoTarea && demoTarea.status === 'running') {
    const transcurrido = Math.max(1, Math.round((Date.now() - demoInicioMs) / 1000));
    const total = demoTarea.estimated_total_seconds ?? 6;
    if (transcurrido >= 4) {
      demoTarea = {
        ...demoTarea,
        status: 'succeeded',
        phase: 'done',
        phase_label: 'Completado en modo demostración',
        phase_index: demoTarea.steps?.length ?? 5,
        total_phases: demoTarea.steps?.length ?? 5,
        percent: 100,
        finished_at: new Date().toISOString(),
        elapsed_seconds: transcurrido,
        estimated_remaining_seconds: 0,
        steps: demoTarea.steps?.map((step) => ({
          ...step,
          status: 'done',
          actual_seconds: step.estimated_seconds ?? 1,
        })),
        counts:
          demoTarea.action === 'restore'
            ? {
                tables: 37,
                rows: 62079,
                foreign_keys: 35,
                indexes: 85,
                views: 6,
                functions: 3,
                triggers: 2,
                sequences: 1,
              }
            : null,
      };
    } else {
      const idx = Math.min(transcurrido, demoTarea.steps?.length ?? 5);
      demoTarea = {
        ...demoTarea,
        phase_index: idx,
        percent: Math.min(92, Math.round((transcurrido / 4) * 100)),
        elapsed_seconds: transcurrido,
        estimated_remaining_seconds: Math.max(1, total - transcurrido),
        steps: demoTarea.steps?.map((step, i) => ({
          ...step,
          status: i + 1 < idx ? 'done' : i + 1 === idx ? 'running' : 'pending',
        })),
      };
    }
  }

  return {
    disponible: true,
    catalogo: {
      schema_version: 1,
      updated_at: '2026-12-18T23:05:00Z',
      schedule: {
        cron_label: 'Todos los días a las 18:00 (America/Lima)',
        timezone: 'America/Lima',
        hour_lima: '18:00',
        next_run_at: '2026-12-19T23:00:00Z',
        retention_local_days: 7,
        retention_remote: '14 días / 8 semanas / 12 meses',
      },
      timings: DEMO_TIMINGS,
      last_backup: {
        run_id: 'demo-run-20261218',
        result: 'OK',
        finished_at: '2026-12-18T23:02:52Z',
        snapshot_id: 'dc618972',
        total_seconds: 172,
        database_dump_bytes: 48648811,
      },
      last_restore_test: {
        run_id: 'demo-restore-test-20261218',
        result: 'OK',
        finished_at: '2026-12-18T16:12:00Z',
        snapshot_id: 'dc618972',
        rto_seconds: 91.23,
        total_seconds: 98.16,
        counts_match: true,
      },
      snapshots: demoSnapshotsBase,
    },
    tareaActual: demoTarea,
  };
}

export async function obtenerEstadoRespaldos(signal?: AbortSignal): Promise<EstadoRespaldosDto> {
  if (!API_MODE) return construirEstadoDemo();
  return apiJson<EstadoRespaldosDto>('/api/respaldos/estado', 'GET', undefined, signal);
}

export async function solicitarActualizacionRespaldos(): Promise<TareaRespaldoAceptadaDto> {
  if (!API_MODE) {
    demoInicioMs = Date.now();
    demoTarea = {
      schema_version: 1,
      request_id: `demo-refresh-${demoInicioMs}`,
      action: 'refresh',
      status: 'running',
      phase: 'catalog',
      phase_label: 'Consultando snapshots en Google Drive',
      phase_index: 1,
      total_phases: 1,
      percent: 45,
      started_at: new Date().toISOString(),
      elapsed_seconds: 0,
      estimated_total_seconds: 4,
      estimated_remaining_seconds: 4,
      steps: [
        {
          key: 'catalog',
          label: 'Consultar Google Drive',
          status: 'running',
          estimated_seconds: 4,
        },
      ],
    };
    return { requestId: demoTarea.request_id, accion: 'refresh', tiempoEstimadoSegundos: 4 };
  }
  return apiJson<TareaRespaldoAceptadaDto>('/api/respaldos/actualizar', 'POST');
}

export async function solicitarRespaldoAhora(): Promise<TareaRespaldoAceptadaDto> {
  if (!API_MODE) {
    demoInicioMs = Date.now();
    demoTarea = {
      schema_version: 1,
      request_id: `demo-backup-${demoInicioMs}`,
      action: 'backup',
      status: 'running',
      phase: 'backup_run',
      phase_label: 'Ejecutando respaldo cifrado hacia Google Drive',
      phase_index: 1,
      total_phases: 1,
      percent: 30,
      started_at: new Date().toISOString(),
      elapsed_seconds: 0,
      estimated_total_seconds: 172,
      estimated_remaining_seconds: 172,
      steps: [
        {
          key: 'backup_run',
          label: 'Respaldo y copia en Drive',
          status: 'running',
          estimated_seconds: 172,
        },
      ],
    };
    return { requestId: demoTarea.request_id, accion: 'backup', tiempoEstimadoSegundos: 172 };
  }
  return apiJson<TareaRespaldoAceptadaDto>('/api/respaldos/respaldar', 'POST');
}

export async function solicitarRestauracionBd(
  input: SolicitarRestauracionInput,
): Promise<TareaRespaldoAceptadaDto> {
  if (!API_MODE) {
    const snap = demoSnapshotsBase.find((s) => s.id === input.snapshotId) ?? demoSnapshotsBase[0]!;
    const { fases, totalSegundos } = construirDesgloseRestauracion(DEMO_TIMINGS, snap.in_local);
    demoInicioMs = Date.now();
    demoTarea = {
      schema_version: 1,
      request_id: `demo-restore-${demoInicioMs}`,
      action: 'restore',
      snapshot_id: snap.id,
      snapshot_label: snap.short_id,
      status: 'running',
      phase: fases[0]!.key,
      phase_label: fases[0]!.label,
      phase_index: 1,
      total_phases: fases.length,
      percent: 12,
      started_at: new Date().toISOString(),
      elapsed_seconds: 0,
      estimated_total_seconds: totalSegundos,
      estimated_remaining_seconds: totalSegundos,
      safety_dump_file: 'pre_restore_demo.dump',
      steps: fases.map((f, index) => ({
        key: f.key,
        label: f.label,
        status: index === 0 ? 'running' : 'pending',
        estimated_seconds: f.seconds,
      })),
    };
    return {
      requestId: demoTarea.request_id,
      accion: 'restore',
      snapshotId: snap.id,
      tiempoEstimadoSegundos: totalSegundos,
    };
  }
  return apiJson<TareaRespaldoAceptadaDto>('/api/respaldos/restaurar', 'POST', input);
}
