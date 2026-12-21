import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../services/apiClient';
import * as apiRespaldos from '../../services/apiRespaldos';
import type { EstadoRespaldosDto } from '../../services/apiRespaldos';
import { CoordBackups } from './CoordBackups';

const prototipo = HTMLDialogElement.prototype;
const showModalOriginal = Object.getOwnPropertyDescriptor(prototipo, 'showModal');
const closeOriginal = Object.getOwnPropertyDescriptor(prototipo, 'close');

beforeAll(() => {
  Object.defineProperty(prototipo, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = true;
    },
  });
  Object.defineProperty(prototipo, 'close', {
    configurable: true,
    value(this: HTMLDialogElement) {
      if (!this.open) return;
      this.open = false;
      queueMicrotask(() => this.dispatchEvent(new Event('close')));
    },
  });
});

afterAll(() => {
  if (showModalOriginal) Object.defineProperty(prototipo, 'showModal', showModalOriginal);
  else Reflect.deleteProperty(prototipo, 'showModal');
  if (closeOriginal) Object.defineProperty(prototipo, 'close', closeOriginal);
  else Reflect.deleteProperty(prototipo, 'close');
});

const estadoInicial: EstadoRespaldosDto = {
  disponible: true,
  catalogo: {
    schema_version: 1,
    updated_at: '2026-12-18T23:05:00Z',
    schedule: {
      cron_label: 'Todos los días a las 18:00 (America/Lima)',
      timezone: 'America/Lima',
      hour_lima: 18,
      next_run_at: '2026-12-19T23:00:00Z',
      retention_local_days: 7,
      retention_remote: '14 días / 8 semanas / 12 meses',
    },
    timings: {
      safety_backup_seconds: 4,
      download_drive_seconds: 36,
      download_local_seconds: 4,
      verify_seconds: 2,
      restore_db_seconds: 45,
      verify_counts_seconds: 2,
      total_drive_seconds: 89,
      total_local_seconds: 57,
    },
    last_backup: {
      run_id: 'run-20261218',
      result: 'OK',
      finished_at: '2026-12-18T23:02:52Z',
      snapshot_id: 'dc618972',
      total_seconds: 172,
      database_dump_bytes: 48648811,
    },
    last_restore_test: {
      run_id: 'restore-test-20261218',
      result: 'OK',
      finished_at: '2026-12-18T16:12:00Z',
      snapshot_id: 'dc618972',
      rto_seconds: 91.23,
      total_seconds: 98.16,
      counts_match: true,
    },
    snapshots: [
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
        estimated_seconds: 89,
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
    ],
  },
  tareaActual: null,
};

function renderizar() {
  return render(
    <MemoryRouter>
      <CoordBackups />
    </MemoryRouter>,
  );
}

describe('CoordBackups', () => {
  beforeEach(() => {
    vi.spyOn(apiRespaldos, 'obtenerEstadoRespaldos').mockResolvedValue(estadoInicial);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('muestra KPIs sin saturación, barra visual de fases y oculta refresh ya completado', async () => {
    vi.spyOn(apiRespaldos, 'obtenerEstadoRespaldos').mockResolvedValue({
      ...estadoInicial,
      tareaActual: {
        schema_version: 1,
        request_id: 'smoke-ipc-03',
        action: 'refresh',
        status: 'succeeded',
        phase_label: 'Lista actualizada desde Google Drive',
      },
    });

    renderizar();

    expect(
      await screen.findByRole('heading', { name: 'Respaldos y restauración' }),
    ).toBeInTheDocument();
    expect(screen.getByText('18:00')).toBeInTheDocument();
    expect(screen.getByText('1m 29s')).toBeInTheDocument();
    expect(screen.getByText('1m 31s')).toBeInTheDocument();
    expect(screen.getByText('Último respaldo disponible')).toBeInTheDocument();
    expect(screen.getByText('2026-12-10 18:00:14')).toBeInTheDocument();
    expect(screen.queryByText('smoke-ipc-03')).not.toBeInTheDocument();
    expect(screen.queryByText('Lista actualizada desde Google Drive')).not.toBeInTheDocument();
    // Consistencia entre Hero y fila actual (`in_local: true` => 57 s en ambos).
    expect(screen.getAllByText('57 s').length).toBeGreaterThanOrEqual(2);
  });

  it('filtra respaldos por fecha y muestra estado vacío cuando no hay coincidencias', async () => {
    renderizar();
    await screen.findByText('2026-12-10 18:00:14');

    const selectorFecha = screen.getByLabelText('Filtrar por fecha');
    fireEvent.change(selectorFecha, { target: { value: '2026-12-10' } });

    expect(screen.getByText('2026-12-10 18:00:14')).toBeInTheDocument();
    expect(screen.queryByRole('cell', { name: /2026-12-18 18:00:08/ })).not.toBeInTheDocument();

    fireEvent.change(selectorFecha, { target: { value: '2026-11-01' } });
    expect(screen.getByText('Sin respaldos el 2026-11-01')).toBeVisible();
  });

  it('exige RESTAURAR y contraseña, envía la fecha elegida y muestra el progreso en vivo', async () => {
    const estadoEnCurso: EstadoRespaldosDto = {
      ...estadoInicial,
      tareaActual: {
        schema_version: 1,
        request_id: 'req-123',
        action: 'restore',
        snapshot_id: estadoInicial.catalogo!.snapshots[1]!.id,
        snapshot_label: '7d993218',
        status: 'running',
        phase: 'download_snapshot',
        phase_label: 'Descarga desde Google Drive',
        phase_index: 2,
        total_phases: 5,
        percent: 38,
        started_at: new Date().toISOString(),
        elapsed_seconds: 12,
        estimated_total_seconds: 89,
        estimated_remaining_seconds: 77,
        steps: [
          {
            key: 'safety_backup',
            label: 'Copia previa',
            status: 'done',
            estimated_seconds: 4,
            actual_seconds: 3,
          },
          {
            key: 'download_snapshot',
            label: 'Descarga desde Drive',
            status: 'running',
            estimated_seconds: 36,
          },
        ],
      },
    };

    const obtenerMock = vi
      .spyOn(apiRespaldos, 'obtenerEstadoRespaldos')
      .mockResolvedValueOnce(estadoInicial)
      .mockResolvedValue(estadoEnCurso);

    const restaurarMock = vi.spyOn(apiRespaldos, 'solicitarRestauracionBd').mockResolvedValue({
      requestId: 'req-123',
      accion: 'restore',
      snapshotId: estadoInicial.catalogo!.snapshots[1]!.id,
      tiempoEstimadoSegundos: 89,
    });

    renderizar();
    await screen.findByText('2026-12-10 18:00:14');

    const botonesRestaurar = screen.getAllByRole('button', { name: /^Restaurar$/i });
    fireEvent.click(botonesRestaurar[1]!);

    const dialogo = await screen.findByRole('dialog', { name: 'Confirmar restauración' });
    expect(within(dialogo).getByText('7d993218')).toBeInTheDocument();
    expect(within(dialogo).getAllByText('1 min 29 s').length).toBeGreaterThanOrEqual(1);

    const enviar = within(dialogo).getByRole('button', { name: /Restaurar BD/i });
    expect(enviar).toBeDisabled();

    fireEvent.change(within(dialogo).getByLabelText(/Escribe/i), {
      target: { value: 'RESTAURAR' },
    });
    fireEvent.change(within(dialogo).getByLabelText(/Contraseña de administrador/i), {
      target: { value: 'ClaveAdmin2026!' },
    });
    expect(enviar).toBeEnabled();

    fireEvent.click(enviar);

    await waitFor(() => {
      expect(restaurarMock).toHaveBeenCalledWith({
        snapshotId: estadoInicial.catalogo!.snapshots[1]!.id,
        password: 'ClaveAdmin2026!',
        confirmacion: 'RESTAURAR',
      });
    });

    await waitFor(() => {
      expect(obtenerMock.mock.calls.length).toBeGreaterThanOrEqual(2);
    });
    expect(await screen.findByText('Restaurando base de datos')).toBeInTheDocument();
    const pasos = screen.getByRole('list', { name: 'Fases de la operación' });
    expect(within(pasos).getByText('1. Copia previa')).toBeInTheDocument();
    expect(within(pasos).getByText('2. Descarga desde Drive')).toBeInTheDocument();
  });

  it('muestra error de contraseña incorrecta dentro del modal sin cerrarlo', async () => {
    vi.spyOn(apiRespaldos, 'solicitarRestauracionBd').mockRejectedValue(
      new ApiError('La contraseña actual es incorrecta.', 401),
    );

    renderizar();
    await screen.findByRole('button', { name: /Restaurar último respaldo/i });
    fireEvent.click(screen.getByRole('button', { name: /Restaurar último respaldo/i }));

    const dialogo = await screen.findByRole('dialog', { name: 'Confirmar restauración' });
    fireEvent.change(within(dialogo).getByLabelText(/Escribe/i), {
      target: { value: 'RESTAURAR' },
    });
    fireEvent.change(within(dialogo).getByLabelText(/Contraseña de administrador/i), {
      target: { value: 'incorrecta' },
    });
    fireEvent.click(within(dialogo).getByRole('button', { name: /Restaurar BD/i }));

    expect(await within(dialogo).findByText('La contraseña actual es incorrecta.')).toBeVisible();
    expect(dialogo).toBeInTheDocument();
  });
});
