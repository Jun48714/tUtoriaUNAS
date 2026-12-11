import type { AportePat, AvisoPat, DatosAportePat, PlanAccion } from '../types/planAccion';
import { apiJson } from './apiClient';
import { descargarArchivo } from './archivos';
import type { ArchivoBase64 } from './archivos';

const BASE = '/api/plan-accion';
const conAnio = (ruta: string, anio?: number) => (anio ? `${ruta}?anio=${anio}` : ruta);

export const obtenerPlanAccion = (anio?: number, signal?: AbortSignal) =>
  apiJson<PlanAccion>(conAnio(BASE, anio), 'GET', undefined, signal);

export const guardarTextosPlan = (anio: number, version: number, textos: Record<string, string>) =>
  apiJson<PlanAccion>(conAnio(`${BASE}/textos`, anio), 'PUT', { version, textos });

export const guardarMesesPlan = (anio: number, version: number, meses: Record<string, number[]>) =>
  apiJson<PlanAccion>(conAnio(`${BASE}/meses`, anio), 'PUT', { version, meses });

export const obtenerMiAporte = (anio?: number, signal?: AbortSignal) =>
  apiJson<AportePat>(conAnio(`${BASE}/mi-aporte`, anio), 'GET', undefined, signal);

export const guardarMiAporte = (anio: number, version: number, datos: DatosAportePat) =>
  apiJson<AportePat>(conAnio(`${BASE}/mi-aporte`, anio), 'PUT', { version, ...datos });

export const obtenerAvisosPlan = (signal?: AbortSignal) =>
  apiJson<AvisoPat[]>(`${BASE}/avisos`, 'GET', undefined, signal);

export async function descargarWordPlan(anio: number) {
  descargarArchivo(await apiJson<ArchivoBase64>(conAnio(`${BASE}/word`, anio)));
}
