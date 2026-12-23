import { beforeEach, describe, expect, it, vi } from 'vitest';
import { instrumentos as instrumentosIniciales } from '../data/instrumentos';
import { docentes } from '../data/personas';
import { asignaciones } from '../data/tutoria';
import { semestreVigente } from '../data/catalogos';
import type { Constancia } from '../types/constancias';
import type * as ApiConstancias from './apiConstancias';

const modo = vi.hoisted(() => ({ api: false }));
const apiJson = vi.hoisted(() => vi.fn());
vi.mock('./apiConfig', () => ({
  get API_MODE() {
    return modo.api;
  },
}));
vi.mock('./apiClient', () => ({ apiJson }));

type Servicio = typeof ApiConstancias;
let servicio: Servicio;
let instrumentos = instrumentosIniciales;
const semestreId = semestreVigente.id;
const informeDe = (tutorId: string) =>
  instrumentos.find(
    (i) => i.formato === 'F02' && i.tutorId === tutorId && i.semestreId === semestreId,
  );
const tutor = docentes.find(
  (d) =>
    informeDe(d.id) &&
    asignaciones.some(
      (a) => a.tutorId === d.id && a.semestreId === semestreId && a.estado === 'activa',
    ),
)!;
const emision = { tutorId: tutor.id, semestreId, numeroOficio: ' 015-2026 ' };

beforeEach(async () => {
  modo.api = false;
  apiJson.mockReset().mockResolvedValue({});
  // Las constancias de demostración viven en el módulo: cada prueba parte de uno limpio y de sus mismos datos.
  vi.resetModules();
  servicio = await import('./apiConstancias');
  ({ instrumentos } = await import('../data/instrumentos'));
});

async function seguimiento(estado: string) {
  const informe = informeDe(tutor.id)!;
  const anterior = { ...informe };
  Object.assign(informe, {
    estado,
    enviado: estado === 'enviado' || estado === 'aprobado' ? '2026-10-12' : null,
    revisadoPor: estado === 'aprobado' ? 'Revisión ficticia' : null,
  });
  try {
    const panel = await servicio.obtenerPanelConstancias({ role: 'tutor', tutorId: tutor.id });
    return panel.miSeguimiento!;
  } finally {
    Object.assign(informe, anterior);
  }
}

describe('panel de constancias en demostración', () => {
  it.each([
    ['no-iniciado', 'en-borrador', 'en-curso', 'Presentar informe semestral F02'],
    ['borrador', 'en-borrador', 'en-curso', 'Presentar informe semestral F02'],
    ['observado', 'observado', 'observado', 'Subsanar observaciones del informe F02'],
    [
      'enviado',
      'pendiente-validacion',
      'cumplido',
      'Aprobación del informe F02 por Administración',
    ],
    ['aprobado', 'elegible', 'cumplido', 'Emisión de constancia por Administración'],
  ])(
    'con el informe %s el docente queda %s',
    async (estado, elegibilidad, estadoEnvio, faltante) => {
      const fila = await seguimiento(estado);
      expect(fila.estadoElegibilidad).toBe(elegibilidad);
      expect(fila.requisitos.map((r) => r.clave)).toEqual([
        'asignaciones',
        'sesiones',
        'informe-enviado',
        'informe-aprobado',
        'emision',
      ]);
      expect(fila.requisitos[2]!.estado).toBe(estadoEnvio);
      expect(fila.requisitos[3]!.cumplido).toBe(estado === 'aprobado');
      expect(fila.faltantes).toContain(faltante);
    },
  );

  it('limita la vista según el rol', async () => {
    const propio = await servicio.obtenerPanelConstancias({ role: 'tutor', tutorId: tutor.id });
    expect(propio.elegibles.map((e) => e.tutorId)).toEqual([tutor.id]);
    expect(propio.puedeEmitir).toBe(false);

    const escuela = await servicio.obtenerPanelConstancias({
      role: 'tutor',
      tutorId: tutor.id,
      coordinadorEscuela: true,
    });
    expect(new Set(escuela.elegibles.map((e) => e.escuelaId))).toEqual(new Set([tutor.escuelaId]));
    expect(escuela.esSeguimientoEscuela).toBe(true);
    expect(escuela.puedeEmitir).toBe(false);

    const admin = await servicio.obtenerPanelConstancias({ role: 'coordinacion' });
    expect(admin.elegibles).toHaveLength(docentes.length);
    expect(admin.puedeEmitir && admin.puedeConfigurar).toBe(true);

    const lectura = await servicio.obtenerPanelConstancias({
      role: 'coordinacion',
      adminInstitucional: false,
    });
    expect(lectura.puedeEmitir).toBe(false);
  });

  it('sin asignaciones ni informe explica todo lo que falta', async () => {
    const panel = await servicio.obtenerPanelConstancias({
      role: 'tutor',
      tutorId: tutor.id,
      semestreId: '1999-I',
    });
    expect(panel.miSeguimiento).toMatchObject({
      estadoElegibilidad: 'sin-informe',
      estudiantesAsignados: 0,
      faltantes: [
        'Contar con tutorados asignados',
        'Confirmar asistencia de sesiones',
        'Presentar informe semestral F02',
      ],
    });
    expect(panel.miSeguimiento!.requisitos[0]!.accionRuta).toBe('/tutor/tutorados');
  });
});

describe('emisión, anulación y verificación en demostración', () => {
  it('emite con la plantilla guardada y numera de forma correlativa', async () => {
    const base = servicio.plantillaConstanciaBase();
    const plantilla = await servicio.guardarPlantillaConstancia({
      ...base,
      cargoSuscribe: 'DECANO DE LA {FACULTAD}, {ESCUELA}',
      textoActividadesBase: 'Actividades de prueba',
    });
    expect(plantilla).toMatchObject({ version: 1, heredada: false });

    const primera = await servicio.emitirConstancia(emision);
    const segunda = await servicio.emitirConstancia({
      ...emision,
      actividadesAcreditadas: ' Tutoría grupal ',
      tratamientoDocente: ' la Dra. ',
    });
    expect(primera).toMatchObject({
      correlativo: 1,
      numeroOficio: '015-2026',
      actividadesAcreditadas: 'Actividades de prueba',
      tratamientoDocente: 'el/la Docente',
    });
    expect(primera.numeroConstancia).toMatch(/^001-2026-EP.*-UNAS$/);
    expect(primera.documento.cargoSuscribe).not.toMatch(/\{(FACULTAD|ESCUELA)\}/);
    expect(segunda).toMatchObject({
      correlativo: 2,
      actividadesAcreditadas: 'Tutoría grupal',
      tratamientoDocente: 'la Dra.',
    });

    const panel = await servicio.obtenerPanelConstancias({ role: 'tutor', tutorId: tutor.id });
    expect(panel.misConstancias).toHaveLength(2);
    expect(panel.miSeguimiento).toMatchObject({ estadoElegibilidad: 'emitida', faltantes: [] });
  });

  it('verifica por código o número, y una anulada deja de ser válida', async () => {
    const emitida = await servicio.emitirConstancia(emision);
    const porCodigo = await servicio.verificarConstanciaPublica(
      ` ${emitida.codigoVerificacion.toLowerCase()} `,
    );
    expect(porCodigo).toMatchObject({ valida: true, estado: 'vigente' });

    const anulada = await servicio.anularConstancia(emitida.id, {
      version: 1,
      motivo: ' Error en los datos ',
    });
    expect(anulada).toMatchObject({
      estado: 'anulada',
      motivoAnulacion: 'Error en los datos',
      version: 2,
    });
    expect(await servicio.verificarConstanciaPublica(emitida.numeroConstancia)).toMatchObject({
      valida: false,
      motivoAnulacion: 'Error en los datos',
    });
  });

  it('rechaza docentes, constancias y códigos inexistentes', async () => {
    await expect(servicio.emitirConstancia({ ...emision, tutorId: 'NO-EXISTE' })).rejects.toThrow(
      'Docente tutor no encontrado.',
    );
    await expect(
      servicio.anularConstancia('NO-EXISTE', { version: 1, motivo: 'x' }),
    ).rejects.toThrow('Constancia no encontrada.');
    await expect(servicio.verificarConstanciaPublica('NO-EXISTE')).rejects.toThrow(
      'No se encontró ninguna constancia',
    );
  });
});

it('con la API activa cada operación usa su ruta y no toca la demostración', async () => {
  modo.api = true;
  const { signal } = new AbortController();
  const plantilla = servicio.plantillaConstanciaBase();
  const anulacion = { version: 3, motivo: 'Duplicada' };
  apiJson.mockResolvedValue({ id: 'C/1' } as Constancia);

  await servicio.obtenerPanelConstancias({ role: 'coordinacion' }, signal);
  await servicio.obtenerPanelConstancias({ role: 'tutor', semestreId: '2026-II' }, signal);
  await servicio.guardarPlantillaConstancia(plantilla);
  await servicio.emitirConstancia(emision);
  await servicio.anularConstancia('C/1', anulacion);
  await servicio.verificarConstanciaPublica(' abc/1 ', signal);

  expect(apiJson.mock.calls).toEqual([
    ['/api/constancias', 'GET', undefined, signal],
    ['/api/constancias?semestreId=2026-II', 'GET', undefined, signal],
    ['/api/constancias/plantilla', 'PUT', plantilla],
    ['/api/constancias', 'POST', emision],
    ['/api/constancias/C%2F1/anular', 'POST', anulacion],
    ['/api/constancias/verificar/ABC%2F1', 'GET', undefined, signal],
  ]);
});
