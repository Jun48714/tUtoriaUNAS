import { apiJson } from './apiClient';

export type TipoConsultaBienestar = 'dni' | 'codigo';

export interface CampoBienestar {
  id: string;
  grupo: string;
  etiqueta: string;
  rutaPorDefecto: string;
  ruta: string;
}

export interface ConexionBienestar {
  activa: boolean;
  url: string;
  encabezado: string;
  tieneClave: boolean;
  campos: CampoBienestar[];
  prueba: string | null;
  actualizado: string | null;
  version: number;
}

export interface ConexionBienestarInput {
  activa: boolean;
  url: string;
  encabezado: string;
  clave: string;
  campos: Record<string, string>;
  prueba: string;
  version: number;
}

export interface ConsultaBienestar {
  tipo: TipoConsultaBienestar;
  valor: string;
}

export interface PostulacionBienestar {
  convocatoria: string | null;
  fecha: string | null;
  estado: string | null;
}

export interface UsoComedor {
  ciclo: string | null;
  registro: string | null;
  primeraComida: string | null;
  ultimaComida: string | null;
  retiro: string | null;
  condicion: string | null;
}

/** Una lista o un total en `null` indica que la API no envió ese dato. */
export interface HistorialBienestar {
  origen: 'prueba' | 'api';
  estudiante: {
    nombre: string | null;
    dni: string | null;
    codigo: string | null;
    escuela: string | null;
    celular: string | null;
    direccion: string | null;
    historialAl: string | null;
  };
  comedor: PostulacionBienestar[] | null;
  usosComedor: UsoComedor[] | null;
  residencia: PostulacionBienestar[] | null;
  bolsaTrabajo: PostulacionBienestar[] | null;
  atenciones: Array<{ area: string; etiqueta: string; total: number | null }>;
}

export interface PruebaConexionBienestar {
  historial: HistorialBienestar;
  faltantes: string[];
  camposRecibidos: string[];
}

export const obtenerConexionBienestar = (signal?: AbortSignal) =>
  apiJson<ConexionBienestar>('/api/bienestar/conexion', 'GET', undefined, signal);

export const guardarConexionBienestar = (conexion: ConexionBienestarInput) =>
  apiJson<ConexionBienestar>('/api/bienestar/conexion', 'PUT', conexion);

export const probarConexionBienestar = (
  conexion: ConexionBienestarInput,
  consulta: ConsultaBienestar,
) =>
  apiJson<PruebaConexionBienestar>('/api/bienestar/probar', 'POST', {
    conexion,
    consulta,
  });

export const consultarHistorialBienestar = (consulta: ConsultaBienestar) =>
  apiJson<HistorialBienestar>('/api/bienestar/consultar', 'POST', consulta);
