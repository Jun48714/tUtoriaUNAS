import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  construirDesgloseRestauracion,
  formatearBytes,
  formatearDuracion,
  formatearFechaHoraLima,
  obtenerEstadoRespaldos,
  solicitarActualizacionRespaldos,
  solicitarRespaldoAhora,
  solicitarRestauracionBd,
} from './apiRespaldos';

const modo = vi.hoisted(() => ({ api: false }));
const apiJson = vi.hoisted(() => vi.fn());
vi.mock('./apiConfig', () => ({
  get API_MODE() {
    return modo.api;
  },
}));
vi.mock('./apiClient', () => ({ apiJson }));

const restauracion = { snapshotId: 'NO-EXISTE', password: 'ficticia', confirmacion: 'RESTAURAR' };

beforeEach(() => {
  modo.api = false;
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe('formatos de los respaldos', () => {
  it.each([
    [null, '—'],
    [Number.NaN, '—'],
    [-3, '0 s'],
    [45, '45 s'],
    [120, '2 min'],
    [89, '1 min 29 s'],
  ])('duración %s → %s', (segundos, texto) => expect(formatearDuracion(segundos)).toBe(texto));

  it.each([
    [undefined, '—'],
    [-1, '—'],
    [512, '512 B'],
    [1536, '1.5 KB'],
    [5 * 1024 ** 2, '5.0 MB'],
    [2 * 1024 ** 3, '2.00 GB'],
  ])('tamaño %s → %s', (bytes, texto) => expect(formatearBytes(bytes)).toBe(texto));

  it('la fecha se muestra en hora de Lima y conserva un texto que no es fecha', () => {
    expect(formatearFechaHoraLima('2026-12-18T23:00:00Z')).toMatch(/18 dic.*2026.*6:00/);
    expect(formatearFechaHoraLima('sin fecha')).toBe('sin fecha');
    expect(formatearFechaHoraLima(null)).toBe('—');
  });
});

it('el desglose usa la descarga y el total que corresponden al origen de la copia', async () => {
  const { timings } = (await obtenerEstadoRespaldos()).catalogo!;
  const local = construirDesgloseRestauracion(timings, true);
  const drive = construirDesgloseRestauracion(timings, false);
  expect(local.totalSegundos).toBe(timings.total_local_seconds);
  expect(drive.totalSegundos).toBe(timings.total_drive_seconds);
  expect(local.fases[1]!.seconds).toBe(timings.download_local_seconds);
  expect(drive.fases[1]!.seconds).toBe(timings.download_drive_seconds);
});

describe('tareas en demostración', () => {
  it('la restauración avanza por fases y termina con los conteos de la base', async () => {
    const aceptada = await solicitarRestauracionBd(restauracion);
    expect(aceptada).toMatchObject({ accion: 'restore', tiempoEstimadoSegundos: 57 });

    vi.advanceTimersByTime(2000);
    const enCurso = (await obtenerEstadoRespaldos()).tareaActual!;
    expect(enCurso).toMatchObject({ status: 'running', phase_index: 2, percent: 50 });
    expect(enCurso.steps!.map((s) => s.status)).toEqual([
      'done',
      'running',
      'pending',
      'pending',
      'pending',
    ]);

    vi.advanceTimersByTime(3000);
    const lista = (await obtenerEstadoRespaldos()).tareaActual!;
    expect(lista).toMatchObject({ status: 'succeeded', percent: 100 });
    expect(lista.steps!.every((s) => s.status === 'done')).toBe(true);
    expect(lista.counts).not.toBeNull();
  });

  it.each([
    ['refresh', solicitarActualizacionRespaldos, 4],
    ['backup', solicitarRespaldoAhora, 172],
  ] as const)('%s termina sin conteos de restauración', async (accion, solicitar, segundos) => {
    expect(await solicitar()).toMatchObject({ accion, tiempoEstimadoSegundos: segundos });
    vi.advanceTimersByTime(5000);
    expect((await obtenerEstadoRespaldos()).tareaActual).toMatchObject({
      action: accion,
      status: 'succeeded',
      counts: null,
    });
  });
});

it('con la API activa cada operación usa su ruta', async () => {
  modo.api = true;
  apiJson.mockResolvedValue({});
  const { signal } = new AbortController();
  await obtenerEstadoRespaldos(signal);
  await solicitarActualizacionRespaldos();
  await solicitarRespaldoAhora();
  await solicitarRestauracionBd(restauracion);
  expect(apiJson.mock.calls).toEqual([
    ['/api/respaldos/estado', 'GET', undefined, signal],
    ['/api/respaldos/actualizar', 'POST'],
    ['/api/respaldos/respaldar', 'POST'],
    ['/api/respaldos/restaurar', 'POST', restauracion],
  ]);
});
