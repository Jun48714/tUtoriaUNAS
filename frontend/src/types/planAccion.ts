import type { AlcanceActividad } from './domain';

/** Contrato del Plan de Acción Tutorial (`/api/plan-accion`). */
export interface SeccionPat {
  clave: string;
  titulo: string;
  /** "## " subtítulo numerado, "- " viñeta, "  - " viñeta de segundo nivel; lo demás es párrafo. */
  texto: string;
  editada: boolean;
}

export interface ActividadPat {
  semestre: 'I' | 'II';
  actividad: string;
  responsable: string;
  detalle: string;
  meses: number[];
  /** «tutor»: la programó un docente tutor con sus tutorados; sus meses siguen sus fechas. */
  origen: 'institucional' | 'escuela' | 'tutor';
  /** i0, i1… las institucionales; act-{id} las programadas: es la clave para editar sus meses. */
  clave?: string | null;
}

export interface TutorPat {
  id: string;
  nombre: string;
  correo: string;
  dni: string | null;
  horasSemanales: number | null;
  dia: string | null;
  horario: string | null;
  lugar: string | null;
  tutorados: number;
  completo: boolean;
}

export interface TutoradoPat {
  codigo: string;
  nombre: string;
  tca: number | null;
  tutor: string | null;
}

export interface GrupoTutoradosPat {
  titulo: string;
  estudiantes: TutoradoPat[];
}

export interface PendientePat {
  id: string;
  titulo: string;
  detalle: string;
  responsable: 'comision' | 'tutores' | 'coordinacion' | 'tutor';
  completo: boolean;
  avance: number;
  total: number;
}

export interface PlanAccion {
  escuelaId: string;
  unidad: string;
  facultad: string;
  anio: number;
  version: number;
  actualizado: string | null;
  secciones: SeccionPat[];
  actividades: ActividadPat[];
  tutores: TutorPat[];
  tutorados: GrupoTutoradosPat[];
  ingresantes: string;
  /** Relación de estudiantes con riesgo de retiro definitivo (art. 33 b); la escribe la Comisión. */
  riesgo: string;
  riesgoEditado: boolean;
  pendientes: PendientePat[];
  puedeEditar: boolean;
}

export interface AportePat {
  anio: number;
  unidad: string;
  dni: string | null;
  horasSemanales: number | null;
  dia: string | null;
  horaInicio: string | null;
  horaFin: string | null;
  lugar: string | null;
  version: number;
  tutorados: TutoradoPat[];
}

export interface DatosAportePat {
  dni: string;
  horasSemanales: number;
  dia: string;
  horaInicio: string;
  horaFin: string;
  lugar: string;
}

export interface AvisoPat {
  id: string;
  anio: number;
  titulo: string;
  descripcion: string;
  ruta: string;
  pendientes: PendientePat[];
  aporte: AportePat | null;
  /** Alcance de las actividades que se programan desde el aviso, si corresponde. */
  actividades?: AlcanceActividad | null;
}

export const DIAS_ATENCION = [
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
] as const;
