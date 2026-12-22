export type TipoFirmaConstancia = 'digital' | 'sello';

export interface FirmanteConstancia {
  orden: number;
  nombre: string;
  cargo: string;
  subtitulo?: string | null;
  tipoFirma: TipoFirmaConstancia;
}

export interface PlantillaConstancia {
  ambito: string;
  decenio: string;
  nombreAnio: string;
  resolucion: string;
  ciudadEmision: string;
  cargoSuscribe: string;
  textoActividadesBase: string;
  logoDerechoUrl: string | null;
  firmantes: FirmanteConstancia[];
  version: number;
  actualizado: string | null;
  heredada: boolean;
}

export interface GuardarPlantillaConstanciaInput {
  version: number;
  decenio: string;
  nombreAnio: string;
  resolucion: string;
  ciudadEmision: string;
  cargoSuscribe: string;
  textoActividadesBase: string;
  logoDerechoUrl: string | null;
  firmantes: FirmanteConstancia[];
}

export interface ConstanciaInstantanea {
  institucion: string;
  facultadNombre: string;
  facultadAbreviatura: string;
  escuelaNombre: string;
  escuelaAbreviatura: string;
  decenio: string;
  nombreAnio: string;
  resolucion: string;
  ciudadEmision: string;
  cargoSuscribe: string;
  tratamientoDocente: string;
  docenteNombre: string;
  docenteCodigo: string;
  semestreId: string;
  numeroOficio: string;
  actividadesAcreditadas: string;
  logoDerechoUrl: string | null;
  firmantes: FirmanteConstancia[];
  sesionesIndividuales: number;
  sesionesGrupales: number;
  estudiantesAtendidos: number;
  informeAprobadoPor: string | null;
  informeFechaAprobacion: string | null;
}

export type EstadoConstancia = 'vigente' | 'anulada';

export interface Constancia {
  id: string;
  codigoVerificacion: string;
  numeroConstancia: string;
  correlativo: number;
  anio: number;
  semestreId: string;
  escuelaId: string;
  facultadId: string;
  tutorId: string;
  informeId: string;
  numeroOficio: string;
  actividadesAcreditadas: string;
  tratamientoDocente: string;
  estado: EstadoConstancia;
  motivoAnulacion: string | null;
  fechaEmision: string;
  emitidoPor: string;
  anuladoPor: string | null;
  anuladoEn: string | null;
  version: number;
  documento: ConstanciaInstantanea;
}

export type EstadoRequisitoConstancia = 'cumplido' | 'en-curso' | 'observado' | 'pendiente';

export interface RequisitoConstancia {
  clave: string;
  titulo: string;
  cumplido: boolean;
  estado: EstadoRequisitoConstancia;
  detalle: string;
  accionRuta?: string | null;
}

export type EstadoElegibilidadConstancia =
  'elegible' | 'emitida' | 'pendiente-validacion' | 'observado' | 'en-borrador' | 'sin-informe';

export interface ElegibleConstancia {
  tutorId: string;
  docenteNombre: string;
  docenteCodigo: string;
  correo: string;
  escuelaId: string;
  escuelaNombre: string;
  facultadNombre: string;
  semestreId: string;
  estudiantesAsignados: number;
  informeId: string | null;
  estadoInforme: string;
  informeEnviado: string | null;
  informeRevisadoPor: string | null;
  sesionesIndividuales: number;
  sesionesGrupales: number;
  estudiantesAtendidos: number;
  estadoElegibilidad: EstadoElegibilidadConstancia;
  actividadesSugeridas: string;
  constanciaVigenteId: string | null;
  numeroConstancia: string | null;
  requisitos: RequisitoConstancia[];
  faltantes: string[];
}

export interface PanelConstancias {
  semestreId: string;
  escuelaId: string | null;
  plantilla: PlantillaConstancia;
  elegibles: ElegibleConstancia[];
  constancias: Constancia[];
  miSeguimiento: ElegibleConstancia | null;
  misConstancias: Constancia[];
  esSeguimientoEscuela: boolean;
  puedeEmitir: boolean;
  puedeConfigurar: boolean;
}

export interface EmitirConstanciaInput {
  tutorId: string;
  semestreId: string;
  numeroOficio: string;
  actividadesAcreditadas?: string;
  tratamientoDocente?: string;
}

export interface AnularConstanciaInput {
  version: number;
  motivo: string;
}

export interface VerificacionConstancia {
  valida: boolean;
  estado: EstadoConstancia;
  numeroConstancia: string;
  codigoVerificacion: string;
  institucion: string;
  facultadNombre: string;
  escuelaNombre: string;
  docenteNombre: string;
  semestreId: string;
  numeroOficio: string;
  actividadesAcreditadas: string;
  fechaEmision: string;
  motivoAnulacion: string | null;
  anuladoEn: string | null;
}
