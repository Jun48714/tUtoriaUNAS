import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from './useAuth';
import { obtenerPanelConstancias } from '../services/apiConstancias';

const CLAVE_BASE = ['constancias'] as const;

export function usePanelConstancias(semestreId?: string) {
  const { user } = useAuth();
  const role = user?.role === 'coordinacion' ? 'coordinacion' : 'tutor';
  const habilitado = user?.role === 'coordinacion' || user?.role === 'tutor';

  return useQuery({
    queryKey: [
      ...CLAVE_BASE,
      role,
      user?.personaId ?? user?.id ?? '',
      Boolean(user?.adminInstitucional),
      Boolean(user?.coordinadorEscuela),
      semestreId ?? '',
    ],
    queryFn: ({ signal }) =>
      obtenerPanelConstancias(
        {
          semestreId,
          role,
          tutorId: user?.personaId ?? user?.id,
          adminInstitucional: user?.adminInstitucional,
          coordinadorEscuela: user?.coordinadorEscuela,
        },
        signal,
      ),
    enabled: habilitado,
  });
}

export function useRefrescarConstancias() {
  const cliente = useQueryClient();
  return () => cliente.invalidateQueries({ queryKey: CLAVE_BASE });
}
