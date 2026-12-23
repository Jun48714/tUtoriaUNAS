import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Sheet } from '../ui/Sheet';
import { Alert } from '../ui/Alert';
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

/** Solo informa si ya hay actividades programadas; se programan en la página del plan. */
function MensajeActividades({ aviso }: { aviso: AvisoPat }) {
  const actividades = aviso.pendientes.find((p) => p.id === 'actividades');
  if (!actividades) return null;
  return (
    <Alert
      tone={actividades.completo ? 'ok' : 'alerta'}
      title={
        aviso.actividades === 'escuela'
          ? 'Cronograma de la escuela'
          : 'Actividades con tus tutorados'
      }
    >
      {actividades.detalle}
      {!actividades.completo && ' Prográmalas en el plan.'}
    </Alert>
  );
}

/**
 * Aviso al ingresar: mientras al tutor o a la Comisión le falte su parte del Plan de Acción Tutorial,
 * muestra lo que falta. Los datos del tutor se completan ahí mismo; de las actividades solo avisa si hay o no y
 * lleva al plan para programarlas. «Más tarde» lo oculta hasta la próxima sesión.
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
  const faltanActividades = visibles.some((a) =>
    a.pendientes.some((p) => p.id === 'actividades' && !p.completo),
  );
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
              void navigate(principal.ruta);
            }}
          >
            {faltanActividades ? 'Programar actividades' : 'Ir al plan'}
          </button>
        </div>
      }
    >
      <div className="stack">
        {visibles.map((aviso) => (
          <section key={aviso.id} className="stack pat-aviso__bloque" aria-label={aviso.titulo}>
            {aviso !== principal && <h3 className="pat-aviso__subtitulo">{aviso.titulo}</h3>}
            {aviso.pendientes.some((p) => p.id !== 'actividades') && (
              <ListaPendientes
                pendientes={aviso.pendientes.filter((p) => p.id !== 'actividades')}
              />
            )}
            {aviso.aporte && <FormAporteTutor aporte={aviso.aporte} />}
            <MensajeActividades aviso={aviso} />
          </section>
        ))}
      </div>
    </Sheet>
  );
}
