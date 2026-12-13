import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Sheet } from '../ui/Sheet';
import { FormAporteTutor } from './FormAporteTutor';
import { ListaPendientes } from './ListaPendientes';
import { useAvisosPlan } from '../../hooks/usePlanAccion';
import type { AvisoPat } from '../../types/planAccion';
import '../../styles/plan-accion.css';

const CLAVE_OCULTOS = 'unas:pat-avisos-ocultos';

function leerOcultos(): string[] {
  try {
    const valor: unknown = JSON.parse(sessionStorage.getItem(CLAVE_OCULTOS) ?? '[]');
    return Array.isArray(valor) ? valor.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Aviso al ingresar: mientras al tutor o a la Comisión le falte su parte del Plan de Acción Tutorial,
 * muestra lo que falta y deja completarlo ahí mismo. «Más tarde» lo oculta hasta la próxima sesión.
 */
export function AvisoPlanAccion({ activo }: { activo: boolean }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const avisos = useAvisosPlan(activo);
  const [ocultos, setOcultos] = useState(leerOcultos);
  const visibles = (avisos.data ?? []).filter((a) => !ocultos.includes(a.id));
  // En la propia página del plan el aviso sobra: ahí se completa todo sin ventana encima.
  const enElPlan = pathname.endsWith('/plan-accion');
  if (!activo || enElPlan || visibles.length === 0) return null;

  function ocultar(lista: AvisoPat[]) {
    const siguientes = [...new Set([...ocultos, ...lista.map((a) => a.id)])];
    setOcultos(siguientes);
    try {
      sessionStorage.setItem(CLAVE_OCULTOS, JSON.stringify(siguientes));
    } catch {
      /* Sin almacenamiento: se oculta solo en esta vista. */
    }
  }

  const principal = visibles[0]!;
  return (
    <Sheet
      title={principal.titulo}
      description={principal.descripcion}
      onClose={() => ocultar(visibles)}
      footer={
        <div className="ui-row ui-row--between ui-row--wrap pat-aviso__acciones">
          <button
            type="button"
            className="btn btn-falcon-default"
            onClick={() => ocultar(visibles)}
          >
            Más tarde
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              ocultar(visibles);
              navigate(principal.ruta);
            }}
          >
            Ir al plan
          </button>
        </div>
      }
    >
      <div className="stack">
        {visibles.map((aviso) => (
          <section key={aviso.id} className="stack pat-aviso__bloque" aria-label={aviso.titulo}>
            {aviso !== principal && <h3 className="pat-aviso__subtitulo">{aviso.titulo}</h3>}
            <ListaPendientes pendientes={aviso.pendientes} />
            {aviso.aporte && <FormAporteTutor aporte={aviso.aporte} />}
          </section>
        ))}
      </div>
    </Sheet>
  );
}
