import { escuelas, facultades, semestreVigente } from '../data/catalogos';
import { instrumentos as instrumentosDemo } from '../data/instrumentos';
import { docentes } from '../data/personas';
import { asignaciones as asignacionesDemo, sesiones as sesionesDemo } from '../data/tutoria';
import type {
  AnularConstanciaInput,
  Constancia,
  ElegibleConstancia,
  EmitirConstanciaInput,
  GuardarPlantillaConstanciaInput,
  PanelConstancias,
  PlantillaConstancia,
  RequisitoConstancia,
  VerificacionConstancia,
} from '../types/constancias';
import { HOY_ISO } from '../utils/fechas';
import { apiJson } from './apiClient';
import { API_MODE } from './apiConfig';

const BASE = '/api/constancias';

export function plantillaConstanciaBase(ambito = 'INSTITUCIONAL'): PlantillaConstancia {
  return {
    ambito,
    decenio: 'Decenio de la igualdad de oportunidades para mujeres y hombres',
    nombreAnio: 'Año de la esperanza y fortalecimiento de la democracia',
    resolucion: 'Resolución N.° 500-2022-CU-R-UNAS',
    ciudadEmision: 'Tingo María',
    cargoSuscribe: 'DECANO DE LA {FACULTAD} DE LA UNIVERSIDAD NACIONAL AGRARIA DE LA SELVA',
    textoActividadesBase: 'Actividades de tutoría individual y grupal',
    logoDerechoUrl: null,
    firmantes: [
      {
        orden: 1,
        nombre: '',
        cargo: 'Vicerrector Académico – UNAS',
        subtitulo: null,
        tipoFirma: 'digital',
      },
      { orden: 2, nombre: '', cargo: 'Decano de la Facultad', subtitulo: null, tipoFirma: 'sello' },
      {
        orden: 3,
        nombre: '',
        cargo: 'Presidente(a) de la Comisión Permanente de Tutoría',
        subtitulo: null,
        tipoFirma: 'sello',
      },
    ],
    version: 0,
    actualizado: null,
    heredada: true,
  };
}

let plantillaDemo: PlantillaConstancia = plantillaConstanciaBase();
let constanciasDemo: Constancia[] = [];

function resolverFacultadDeEscuela(escuelaId: string) {
  const escuela = escuelas.find((e) => e.id === escuelaId);
  const facultad = facultades.find((f) => f.id === escuela?.facultadId);
  return {
    escuelaNombre: escuela?.nombre ?? escuelaId,
    escuelaAbrev: escuela?.abreviatura ? `EP${escuela.abreviatura.toUpperCase()}` : 'EP',
    facultadId: facultad?.id ?? '',
    facultadNombre: facultad?.nombre ?? 'Facultad correspondiente',
    facultadAbrev: facultad?.abreviatura ?? 'UNAS',
  };
}

function construirRequisitosDemo(params: {
  semestre: string;
  estudiantesAsignados: number;
  individuales: number;
  grupales: number;
  atendidos: number;
  estadoInforme: string;
  informeEnviado: string | null;
  informeRevisadoPor: string | null;
  vigente?: Constancia;
  esPropio: boolean;
  puedeGestionar: boolean;
}): { requisitos: RequisitoConstancia[]; faltantes: string[] } {
  const tieneAsignados = params.estudiantesAsignados > 0;
  const totalSesiones = params.individuales + params.grupales;
  const tieneSesiones = totalSesiones > 0;
  const informeEnviadoOk =
    params.estadoInforme === 'enviado' || params.estadoInforme === 'aprobado';
  const informeAprobadoOk = params.estadoInforme === 'aprobado';
  const emitidaOk = Boolean(params.vigente);

  const reqAsignaciones: RequisitoConstancia = {
    clave: 'asignaciones',
    titulo: 'Tutorados asignados en el semestre',
    cumplido: tieneAsignados,
    estado: tieneAsignados ? 'cumplido' : 'pendiente',
    detalle: tieneAsignados
      ? `${params.estudiantesAsignados} estudiante${params.estudiantesAsignados === 1 ? '' : 's'} asignado${params.estudiantesAsignados === 1 ? '' : 's'} en ${params.semestre}.`
      : `Aún no registra estudiantes asignados en ${params.semestre}.`,
    accionRuta: params.esPropio && !tieneAsignados ? '/tutor/tutorados' : null,
  };

  const reqSesiones: RequisitoConstancia = {
    clave: 'sesiones',
    titulo: 'Sesiones de tutoría con asistencia confirmada',
    cumplido: tieneSesiones,
    estado: tieneSesiones ? 'cumplido' : 'pendiente',
    detalle: tieneSesiones
      ? `${totalSesiones} sesi${totalSesiones === 1 ? 'ón' : 'ones'} confirmada${totalSesiones === 1 ? '' : 's'} (${params.individuales} ind. · ${params.grupales} grup. · ${params.atendidos} atendido${params.atendidos === 1 ? '' : 's'}).`
      : 'Falta finalizar al menos una sesión y confirmar su asistencia.',
    accionRuta: params.esPropio && !tieneSesiones ? '/tutor/sesiones' : null,
  };

  const reqEnvio: RequisitoConstancia = {
    clave: 'informe-enviado',
    titulo: 'Presentación del Informe Semestral (F02)',
    cumplido: informeEnviadoOk,
    estado: informeEnviadoOk
      ? 'cumplido'
      : params.estadoInforme === 'observado'
        ? 'observado'
        : params.estadoInforme === 'borrador' || params.estadoInforme === 'no-iniciado'
          ? 'en-curso'
          : 'pendiente',
    detalle: informeEnviadoOk
      ? params.informeEnviado
        ? `Informe F02 presentado el ${params.informeEnviado}.`
        : 'Informe F02 presentado.'
      : params.estadoInforme === 'observado'
        ? 'El informe F02 fue observado. Debe subsanarse y volver a enviarse.'
        : params.estadoInforme === 'borrador' || params.estadoInforme === 'no-iniciado'
          ? 'Informe F02 iniciado en borrador; falta completarlo y enviarlo.'
          : 'Falta completar y presentar el Informe Semestral de Tutoría (F02).',
    accionRuta: params.esPropio && !informeEnviadoOk ? '/tutor/instrumentos?ambito=propios' : null,
  };

  const reqAprobacion: RequisitoConstancia = {
    clave: 'informe-aprobado',
    titulo: 'Aprobación del Informe F02 por Administración',
    cumplido: informeAprobadoOk,
    estado: informeAprobadoOk
      ? 'cumplido'
      : params.estadoInforme === 'enviado'
        ? 'en-curso'
        : params.estadoInforme === 'observado'
          ? 'observado'
          : 'pendiente',
    detalle: informeAprobadoOk
      ? `Validado y aprobado por ${params.informeRevisadoPor ?? 'Administración'}.`
      : params.estadoInforme === 'enviado'
        ? 'En revisión: falta la validación y aprobación por parte de Administración.'
        : params.estadoInforme === 'observado'
          ? 'En espera de que el docente subsane las observaciones del F02.'
          : 'Se habilita una vez presentado el informe F02.',
    accionRuta:
      params.puedeGestionar && params.estadoInforme === 'enviado'
        ? '/coordinacion/revisiones'
        : null,
  };

  const reqEmision: RequisitoConstancia = {
    clave: 'emision',
    titulo: 'Emisión oficial de la constancia',
    cumplido: emitidaOk,
    estado: emitidaOk ? 'cumplido' : informeAprobadoOk ? 'en-curso' : 'pendiente',
    detalle: emitidaOk
      ? `Constancia N.° ${params.vigente!.numeroConstancia} emitida el ${params.vigente!.fechaEmision}.`
      : informeAprobadoOk
        ? 'Requisitos cumplidos. Lista para emisión oficial por Administración.'
        : 'Se habilita tras la aprobación del informe F02.',
    accionRuta: null,
  };

  const faltantes: string[] = [];
  if (!emitidaOk) {
    if (!tieneAsignados) faltantes.push('Contar con tutorados asignados');
    if (!tieneSesiones) faltantes.push('Confirmar asistencia de sesiones');
    if (!informeEnviadoOk) {
      faltantes.push(
        params.estadoInforme === 'observado'
          ? 'Subsanar observaciones del informe F02'
          : 'Presentar informe semestral F02',
      );
    } else if (!informeAprobadoOk) {
      faltantes.push('Aprobación del informe F02 por Administración');
    } else {
      faltantes.push('Emisión de constancia por Administración');
    }
  }

  return {
    requisitos: [reqAsignaciones, reqSesiones, reqEnvio, reqAprobacion, reqEmision],
    faltantes,
  };
}

function construirPanelDemo(opciones: {
  role: 'tutor' | 'coordinacion';
  tutorId?: string;
  semestreId?: string;
  adminInstitucional?: boolean;
  coordinadorEscuela?: boolean;
}): PanelConstancias {
  const semestre = opciones.semestreId || semestreVigente.id;
  // En demo, el usuario de coordinación actúa como administración salvo que se indique explícitamente lo contrario.
  const esAdmin = opciones.role === 'coordinacion' && opciones.adminInstitucional !== false;
  const esSeguimientoEscuela =
    opciones.role === 'coordinacion' || Boolean(opciones.coordinadorEscuela);
  const docentePropio = opciones.tutorId
    ? docentes.find((d) => d.id === opciones.tutorId)
    : undefined;
  const listaDocentes =
    opciones.role === 'tutor' && !opciones.coordinadorEscuela && opciones.tutorId
      ? docentes.filter((d) => d.id === opciones.tutorId)
      : opciones.role === 'tutor' && opciones.coordinadorEscuela && docentePropio
        ? docentes.filter((d) => d.escuelaId === docentePropio.escuelaId)
        : docentes;

  const elegibles: ElegibleConstancia[] = listaDocentes.map((doc) => {
    const info = resolverFacultadDeEscuela(doc.escuelaId);
    const informe = instrumentosDemo.find(
      (i) => i.formato === 'F02' && i.tutorId === doc.id && i.semestreId === semestre,
    );
    const estudiantesAsignados = new Set(
      asignacionesDemo
        .filter((a) => a.tutorId === doc.id && a.semestreId === semestre && a.estado === 'activa')
        .map((a) => a.estudianteId),
    ).size;
    const sesionesTutor = sesionesDemo.filter(
      (s) => s.tutorId === doc.id && s.semestreId === semestre && s.estado === 'realizada',
    );
    const individuales = sesionesTutor.filter((s) => s.tipo === 'individual').length;
    const grupales = sesionesTutor.filter((s) => s.tipo === 'grupal').length;
    const atendidos = new Set(
      sesionesTutor
        .flatMap((s) => s.asistentes)
        .filter((a) => a.estado === 'asistio' || a.estado === 'tarde')
        .map((a) => a.estudianteId),
    ).size;
    const vigente = constanciasDemo.find(
      (c) => c.tutorId === doc.id && c.semestreId === semestre && c.estado === 'vigente',
    );
    const estadoInforme = informe?.estado ?? 'sin-informe';
    const estadoElegibilidad = vigente
      ? 'emitida'
      : estadoInforme === 'aprobado'
        ? 'elegible'
        : estadoInforme === 'enviado'
          ? 'pendiente-validacion'
          : estadoInforme === 'observado'
            ? 'observado'
            : estadoInforme === 'borrador' || estadoInforme === 'no-iniciado'
              ? 'en-borrador'
              : 'sin-informe';

    const esPropio = opciones.role === 'tutor' && doc.id === opciones.tutorId;
    const { requisitos, faltantes } = construirRequisitosDemo({
      semestre,
      estudiantesAsignados,
      individuales,
      grupales,
      atendidos,
      estadoInforme,
      informeEnviado: informe?.enviado ?? null,
      informeRevisadoPor: informe?.revisadoPor ?? null,
      vigente,
      esPropio,
      puedeGestionar: esAdmin,
    });

    return {
      tutorId: doc.id,
      docenteNombre: `${doc.nombres} ${doc.apellidos}`,
      docenteCodigo: doc.codigo,
      correo: doc.correo,
      escuelaId: doc.escuelaId,
      escuelaNombre: info.escuelaNombre,
      facultadNombre: info.facultadNombre,
      semestreId: semestre,
      estudiantesAsignados,
      informeId: informe?.id ?? null,
      estadoInforme,
      informeEnviado: informe?.enviado ?? null,
      informeRevisadoPor: informe?.revisadoPor ?? null,
      sesionesIndividuales: individuales,
      sesionesGrupales: grupales,
      estudiantesAtendidos: atendidos,
      estadoElegibilidad,
      actividadesSugeridas:
        individuales > 0 && grupales === 0
          ? 'Actividades de tutoría individual'
          : grupales > 0 && individuales === 0
            ? 'Actividades de tutoría grupal'
            : plantillaDemo.textoActividadesBase,
      constanciaVigenteId: vigente?.id ?? null,
      numeroConstancia: vigente?.numeroConstancia ?? null,
      requisitos,
      faltantes,
    };
  });

  const misConstancias =
    opciones.role === 'tutor' && opciones.tutorId
      ? constanciasDemo.filter((c) => c.tutorId === opciones.tutorId)
      : [];

  const constanciasVisibles = esSeguimientoEscuela
    ? constanciasDemo.filter((c) => c.semestreId === semestre)
    : misConstancias;

  const miSeguimiento =
    opciones.role === 'tutor'
      ? (elegibles.find((e) => e.tutorId === opciones.tutorId) ?? null)
      : null;

  return {
    semestreId: semestre,
    escuelaId: docentePropio?.escuelaId ?? null,
    plantilla: plantillaDemo,
    elegibles,
    constancias: constanciasVisibles,
    miSeguimiento,
    misConstancias,
    esSeguimientoEscuela,
    puedeEmitir: esAdmin,
    puedeConfigurar: esAdmin,
  };
}

export async function obtenerPanelConstancias(
  opciones: {
    semestreId?: string;
    role: 'tutor' | 'coordinacion';
    tutorId?: string;
    adminInstitucional?: boolean;
    coordinadorEscuela?: boolean;
  },
  signal?: AbortSignal,
): Promise<PanelConstancias> {
  if (!API_MODE) return construirPanelDemo(opciones);
  const ruta = opciones.semestreId
    ? `${BASE}?${new URLSearchParams({ semestreId: opciones.semestreId })}`
    : BASE;
  return apiJson<PanelConstancias>(ruta, 'GET', undefined, signal);
}

export async function guardarPlantillaConstancia(
  input: GuardarPlantillaConstanciaInput,
): Promise<PlantillaConstancia> {
  if (!API_MODE) {
    plantillaDemo = {
      ...plantillaDemo,
      ...input,
      version: plantillaDemo.version + 1,
      actualizado: HOY_ISO,
      heredada: false,
    };
    return plantillaDemo;
  }
  return apiJson<PlantillaConstancia>(`${BASE}/plantilla`, 'PUT', input);
}

export async function emitirConstancia(input: EmitirConstanciaInput): Promise<Constancia> {
  if (!API_MODE) {
    const doc = docentes.find((d) => d.id === input.tutorId);
    if (!doc) throw new Error('Docente tutor no encontrado.');
    const info = resolverFacultadDeEscuela(doc.escuelaId);
    const correlativo = constanciasDemo.length + 1;
    const anio = Number(HOY_ISO.slice(0, 4)) || 2026;
    const numeroConstancia = `${String(correlativo).padStart(3, '0')}-${anio}-${info.escuelaAbrev}-${info.facultadAbrev}-UNAS`;
    const codigoVerificacion = `UNAS-DEMO-${String(correlativo).padStart(4, '0')}-2026`;
    const actividades = input.actividadesAcreditadas?.trim() || plantillaDemo.textoActividadesBase;
    const tratamiento = input.tratamientoDocente?.trim() || 'el/la Docente';
    const nueva: Constancia = {
      id: `CONST-${anio}-${correlativo}`,
      codigoVerificacion,
      numeroConstancia,
      correlativo,
      anio,
      semestreId: input.semestreId,
      escuelaId: doc.escuelaId,
      facultadId: info.facultadId,
      tutorId: doc.id,
      informeId: `INST-F02-${input.semestreId}-${doc.id}`,
      numeroOficio: input.numeroOficio.trim(),
      actividadesAcreditadas: actividades,
      tratamientoDocente: tratamiento,
      estado: 'vigente',
      motivoAnulacion: null,
      fechaEmision: HOY_ISO,
      emitidoPor: 'Administración Institucional',
      anuladoPor: null,
      anuladoEn: null,
      version: 1,
      documento: {
        institucion: 'UNIVERSIDAD NACIONAL AGRARIA DE LA SELVA',
        facultadNombre: info.facultadNombre,
        facultadAbreviatura: info.facultadAbrev,
        escuelaNombre: info.escuelaNombre,
        escuelaAbreviatura: info.escuelaAbrev,
        decenio: plantillaDemo.decenio,
        nombreAnio: plantillaDemo.nombreAnio,
        resolucion: plantillaDemo.resolucion,
        ciudadEmision: plantillaDemo.ciudadEmision,
        cargoSuscribe: plantillaDemo.cargoSuscribe
          .replace(/\{FACULTAD\}/gi, info.facultadNombre.toUpperCase())
          .replace(/\{ESCUELA\}/gi, info.escuelaNombre.toUpperCase()),
        tratamientoDocente: tratamiento,
        docenteNombre: `${doc.nombres} ${doc.apellidos}`,
        docenteCodigo: doc.codigo,
        semestreId: input.semestreId,
        numeroOficio: input.numeroOficio.trim(),
        actividadesAcreditadas: actividades,
        logoDerechoUrl: plantillaDemo.logoDerechoUrl,
        firmantes: plantillaDemo.firmantes,
        sesionesIndividuales: 3,
        sesionesGrupales: 2,
        estudiantesAtendidos: 14,
        informeAprobadoPor: 'Administración Institucional',
        informeFechaAprobacion: HOY_ISO,
      },
    };
    constanciasDemo = [nueva, ...constanciasDemo];
    return nueva;
  }
  return apiJson<Constancia>(BASE, 'POST', input);
}

export async function anularConstancia(
  id: string,
  input: AnularConstanciaInput,
): Promise<Constancia> {
  if (!API_MODE) {
    let actualizada: Constancia | undefined;
    constanciasDemo = constanciasDemo.map((c) => {
      if (c.id !== id) return c;
      actualizada = {
        ...c,
        estado: 'anulada',
        motivoAnulacion: input.motivo.trim(),
        anuladoPor: 'Administración Institucional',
        anuladoEn: HOY_ISO,
        version: c.version + 1,
      };
      return actualizada;
    });
    if (!actualizada) throw new Error('Constancia no encontrada.');
    return actualizada;
  }
  return apiJson<Constancia>(`${BASE}/${encodeURIComponent(id)}/anular`, 'POST', input);
}

export async function verificarConstanciaPublica(
  codigo: string,
  signal?: AbortSignal,
): Promise<VerificacionConstancia> {
  const limpio = codigo.trim().toUpperCase();
  if (!API_MODE) {
    const encontrada = constanciasDemo.find(
      (c) =>
        c.codigoVerificacion.toUpperCase() === limpio ||
        c.numeroConstancia.toUpperCase() === limpio,
    );
    if (!encontrada)
      throw new Error('No se encontró ninguna constancia registrada con ese código.');
    return {
      valida: encontrada.estado === 'vigente',
      estado: encontrada.estado,
      numeroConstancia: encontrada.numeroConstancia,
      codigoVerificacion: encontrada.codigoVerificacion,
      institucion: encontrada.documento.institucion,
      facultadNombre: encontrada.documento.facultadNombre,
      escuelaNombre: encontrada.documento.escuelaNombre,
      docenteNombre: encontrada.documento.docenteNombre,
      semestreId: encontrada.semestreId,
      numeroOficio: encontrada.numeroOficio,
      actividadesAcreditadas: encontrada.actividadesAcreditadas,
      fechaEmision: encontrada.fechaEmision,
      motivoAnulacion: encontrada.motivoAnulacion,
      anuladoEn: encontrada.anuladoEn,
    };
  }
  return apiJson<VerificacionConstancia>(
    `${BASE}/verificar/${encodeURIComponent(limpio)}`,
    'GET',
    undefined,
    signal,
  );
}
