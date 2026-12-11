import { useQuery, useQueryClient } from '@tanstack/react-query';
import { obtenerAvisosPlan, obtenerMiAporte, obtenerPlanAccion } from '../services/apiPlanAccion';

export const CLAVES_PLAN = {
  plan: (anio?: number) => ['plan-accion', anio ?? 'vigente'] as const,
  aporte: (anio?: number) => ['plan-accion-aporte', anio ?? 'vigente'] as const,
  avisos: ['plan-accion-avisos'] as const,
};

export function usePlanAccion(anio?: number, activo = true) {
  return useQuery({
    queryKey: CLAVES_PLAN.plan(anio),
    queryFn: ({ signal }) => obtenerPlanAccion(anio, signal),
    enabled: activo,
    staleTime: 30_000,
  });
}

export function useMiAportePlan(anio?: number) {
  return useQuery({
    queryKey: CLAVES_PLAN.aporte(anio),
    queryFn: ({ signal }) => obtenerMiAporte(anio, signal),
    staleTime: 30_000,
  });
}

export function useAvisosPlan(activo: boolean) {
  return useQuery({
    queryKey: CLAVES_PLAN.avisos,
    queryFn: ({ signal }) => obtenerAvisosPlan(signal),
    enabled: activo,
    staleTime: 60_000,
  });
}

/** Tras guardar, el plan, el aporte y los avisos se vuelven a pedir: los avisos dependen de ambos. */
export function useRefrescarPlan() {
  const cliente = useQueryClient();
  return () =>
    Promise.all([
      cliente.invalidateQueries({ queryKey: ['plan-accion'] }),
      cliente.invalidateQueries({ queryKey: ['plan-accion-aporte'] }),
      cliente.invalidateQueries({ queryKey: CLAVES_PLAN.avisos }),
    ]);
}
