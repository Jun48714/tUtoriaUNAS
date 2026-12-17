import { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { Alert } from '../../components/ui/Alert';
import { Card, CardBody, CardHead } from '../../components/ui/Card';
import { DataTable } from '../../components/ui/DataTable';
import type { Column } from '../../components/ui/DataTable';
import { DirectoryPage } from '../../components/ui/DirectoryPage';
import { Download, FileText, Printer, Save, UserCheck, Users } from '../../components/ui/icons';
import { MetricGroup } from '../../components/ui/MetricGroup';
import { PageHeading } from '../../components/ui/PageHeading';
import { PageLoading } from '../../components/ui/PageLoading';
import { PersonCell } from '../../components/ui/PersonCell';
import { Stat } from '../../components/ui/Stat';
import { Badge } from '../../components/ui/StatusBadge';
import { Tabs } from '../../components/ui/Tabs';
import { ActividadesPropias } from '../../components/planAccion/ActividadesPropias';
import { DocumentoPlan } from '../../components/planAccion/DocumentoPlan';
import { CronogramaActividades } from '../../components/planAccion/CronogramaActividades';
import { FormAporteTutor } from '../../components/planAccion/FormAporteTutor';
import { useAuth } from '../../hooks/useAuth';
import { useMiAportePlan, usePlanAccion, useRefrescarPlan } from '../../hooks/usePlanAccion';
import { descargarWordPlan, guardarTextosPlan } from '../../services/apiPlanAccion';
import { notifySaved } from '../../utils/operationFeedback';
import type { PlanAccion, TutoradoPat, TutorPat } from '../../types/planAccion';
import '../../styles/plan-accion.css';

const NO_EDITABLES = new Set(['horario', 'tutorados']);

function ErrorCarga({
  titulo,
  error,
  reintentar,
  ayuda,
}: {
  titulo: string;
  error: Error | null;
  reintentar(): void;
  ayuda?: string;
}) {
  return (
    <Alert tone="riesgo" title={titulo}>
      <p>{error?.message ?? 'Inténtalo nuevamente.'}</p>
      {ayuda && <p>{ayuda}</p>}
      <button type="button" className="btn btn-falcon-default" onClick={reintentar}>
        Reintentar
      </button>
    </Alert>
  );
}

const inicialesDe = (nombre: string) =>
  nombre
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((parte) => parte[0])
    .join('');

const columnasTutores: Column<TutorPat>[] = [
  {
    key: 'docente',
    header: 'Docente tutor',
    sortable: true,
    sortValue: (t) => t.nombre,
    render: (t) => (
      <PersonCell nombres={t.nombre} iniciales={inicialesDe(t.nombre)} detalle={t.correo} />
    ),
  },
  {
    key: 'tutorados',
    header: 'Tutorados',
    align: 'right',
    sortable: true,
    sortValue: (t) => t.tutorados,
    render: (t) => t.tutorados,
  },
  {
    key: 'horario',
    header: 'Horario de atención',
    render: (t) => (t.horario ? `${t.dia} ${t.horario}` : '—'),
  },
  { key: 'lugar', header: 'Lugar', render: (t) => t.lugar ?? '—' },
  {
    key: 'estado',
    header: 'Estado',
    sortable: true,
    sortValue: (t) => (t.completo ? 1 : 0),
    render: (t) => (
      <Badge tone={t.completo ? 'ok' : 'alerta'}>{t.completo ? 'Registrado' : 'Pendiente'}</Badge>
    ),
  },
];

const columnasTutorados: Column<TutoradoPat>[] = [
  {
    key: 'codigo',
    header: 'Código',
    sortable: true,
    sortValue: (t) => t.codigo,
    render: (t) => <span className="pat-mono">{t.codigo}</span>,
  },
  {
    key: 'nombre',
    header: 'Estudiante',
    sortable: true,
    sortValue: (t) => t.nombre,
    render: (t) => t.nombre,
  },
  {
    key: 'tca',
    header: 'TCA',
    align: 'right',
    sortable: true,
    sortValue: (t) => t.tca,
    render: (t) => t.tca ?? '—',
  },
];

function MisDatos() {
  const aporte = useMiAportePlan();
  if (aporte.isPending) return <PageLoading />;
  if (aporte.isError || !aporte.data)
    return (
      <ErrorCarga
        titulo="No se cargaron tus datos"
        error={aporte.error}
        reintentar={() => void aporte.refetch()}
      />
    );
  const datos = aporte.data;
  return (
    <div className="stack">
      <ActividadesPropias anio={datos.anio} />
      <div className="pat-columnas">
        <Card>
          <CardHead
            title={`Mis datos · Plan ${datos.anio}`}
            actions={
              <Badge tone={datos.version > 0 ? 'ok' : 'alerta'}>
                {datos.version > 0 ? 'Registrado' : 'Pendiente'}
              </Badge>
            }
          />
          <CardBody>
            <FormAporteTutor key={datos.version} aporte={datos} />
          </CardBody>
        </Card>
        <Card>
          <CardHead title="Mis tutorados" description={`${datos.tutorados.length} en el plan`} />
          <CardBody flush>
            <DataTable
              caption="Tutorados que figuran a tu cargo en el plan"
              rows={datos.tutorados}
              columns={columnasTutorados}
              rowKey={(t) => t.codigo}
              pageSize={8}
              pagination="auto"
              compact
              emptyTitle="Sin tutorados asignados"
            />
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

function EditorTextos({ plan }: { plan: PlanAccion }) {
  const id = useId();
  const refrescar = useRefrescarPlan();
  // La relación del art. 33 b se edita como una sección más, aunque en el documento va dentro de los tutorados.
  const editables = [
    ...plan.secciones.filter((s) => !NO_EDITABLES.has(s.clave)),
    {
      clave: 'riesgo',
      titulo: 'Estudiantes con riesgo de retiro definitivo (art. 33 b)',
      texto: plan.riesgo,
      editada: plan.riesgoEditado,
    },
  ];
  const [borrador, setBorrador] = useState<Record<string, string>>(() => ({
    unidad: plan.unidad,
    facultad: plan.facultad,
    ...Object.fromEntries(editables.map((s) => [s.clave, s.texto])),
  }));
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const originales: Record<string, string> = {
    unidad: plan.unidad,
    facultad: plan.facultad,
    ...Object.fromEntries(editables.map((s) => [s.clave, s.texto])),
  };
  const cambios = Object.fromEntries(
    Object.entries(borrador).filter(([clave, texto]) => texto !== originales[clave]),
  );
  const hayCambios = Object.keys(cambios).length > 0;

  async function guardar(textos: Record<string, string>, mensaje: string) {
    setOcupado(true);
    setError('');
    try {
      await guardarTextosPlan(plan.anio, plan.version, textos);
      await refrescar();
      notifySaved(mensaje);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se guardaron los textos.');
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Card>
      <CardHead
        title="Textos"
        actions={
          <button
            type="button"
            className="btn btn-primary pat-boton"
            disabled={ocupado || (!hayCambios && plan.version > 0)}
            onClick={() =>
              void guardar(
                hayCambios ? cambios : { unidad: plan.unidad },
                plan.version > 0 ? 'Textos guardados.' : 'Plan revisado.',
              )
            }
          >
            <Save aria-hidden="true" />
            {ocupado ? 'Guardando…' : plan.version > 0 ? 'Guardar' : 'Marcar como revisado'}
          </button>
        }
      />
      <CardBody>
        <fieldset className="pat-textos" disabled={ocupado || !plan.puedeEditar}>
          <legend className="sr-only">Textos editables del plan</legend>
          <div className="stack">
            <div className="field">
              <label htmlFor={`${id}-unidad`}>Unidad</label>
              <input
                id={`${id}-unidad`}
                className="input"
                maxLength={200}
                value={borrador.unidad}
                onChange={(e) => setBorrador((b) => ({ ...b, unidad: e.target.value }))}
              />
            </div>
            <div className="field">
              <label htmlFor={`${id}-facultad`}>Facultad</label>
              <input
                id={`${id}-facultad`}
                className="input"
                maxLength={200}
                placeholder="Facultad de…"
                value={borrador.facultad}
                onChange={(e) => setBorrador((b) => ({ ...b, facultad: e.target.value }))}
              />
            </div>
            <div className="pat-textos__lista">
              {editables.map((s) => (
                <details key={s.clave} className="pat-textos__seccion">
                  <summary>
                    <span>{s.titulo}</span>
                    {cambios[s.clave] !== undefined ? (
                      <Badge tone="alerta">Sin guardar</Badge>
                    ) : (
                      s.editada && <Badge tone="info">Editado</Badge>
                    )}
                  </summary>
                  <div className="field">
                    <label htmlFor={`${id}-${s.clave}`} className="sr-only">
                      {s.titulo}
                    </label>
                    <textarea
                      id={`${id}-${s.clave}`}
                      className="textarea"
                      rows={Math.min(
                        14,
                        Math.max(4, (borrador[s.clave] ?? '').split('\n').length + 1),
                      )}
                      maxLength={8000}
                      value={borrador[s.clave] ?? ''}
                      onChange={(e) => setBorrador((b) => ({ ...b, [s.clave]: e.target.value }))}
                    />
                    {s.editada && (
                      <button
                        type="button"
                        className="btn btn-link pat-textos__restaurar"
                        onClick={() => void guardar({ [s.clave]: '' }, 'Texto restaurado.')}
                      >
                        Restaurar plantilla
                      </button>
                    )}
                  </div>
                </details>
              ))}
            </div>
          </div>
        </fieldset>
        {error && (
          <Alert tone="riesgo" title="No se guardó">
            {error}
          </Alert>
        )}
      </CardBody>
    </Card>
  );
}

function PlanEscuela({ plan }: { plan: PlanAccion }) {
  const horarios = plan.pendientes.find((p) => p.id === 'horarios');
  const asignaciones = plan.pendientes.find((p) => p.id === 'asignaciones');
  const faltantes = plan.pendientes.filter((p) => !p.completo);
  const porcentaje = (p?: { avance: number; total: number }) =>
    p && p.total > 0 ? Math.round((p.avance / p.total) * 100) : 0;
  return (
    <div className="stack">
      <MetricGroup label="Avance del plan">
        <Stat
          label="Tutores con horario"
          value={`${horarios?.avance ?? 0}/${horarios?.total ?? 0}`}
          icon={<UserCheck aria-hidden="true" />}
          ratio={porcentaje(horarios)}
        />
        <Stat
          label="Estudiantes con tutor"
          value={`${asignaciones?.avance ?? 0}/${asignaciones?.total ?? 0}`}
          icon={<Users aria-hidden="true" />}
          ratio={porcentaje(asignaciones)}
          tone="info"
        />
        <Stat
          label="Textos"
          value={plan.version > 0 ? 'Revisados' : 'Sin revisar'}
          icon={<FileText aria-hidden="true" />}
          tone={plan.version > 0 ? 'verde' : 'dorado'}
        />
      </MetricGroup>
      {faltantes.length > 0 && (
        <Alert tone="alerta" title="Falta completar">
          <ul className="pat-faltantes">
            {faltantes.map((p) => (
              <li key={p.id}>{p.detalle}</li>
            ))}
          </ul>
        </Alert>
      )}
      <Card>
        <CardHead title="Docentes tutores" />
        <CardBody flush>
          <DataTable
            caption="Docentes tutores del plan y su horario de atención"
            rows={plan.tutores}
            columns={columnasTutores}
            rowKey={(t) => t.id}
            pageSize={8}
            pagination="auto"
            initialSort={{ key: 'estado', direction: 'asc' }}
            emptyTitle="Sin tutores con estudiantes asignados"
          />
        </CardBody>
      </Card>
      {plan.puedeEditar && <CronogramaActividades key={`cronograma-${plan.version}`} plan={plan} />}
      {plan.puedeEditar && <EditorTextos key={`textos-${plan.version}`} plan={plan} />}
      <Card>
        <CardHead title="Vista previa" />
        <CardBody>
          <DocumentoPlan plan={plan} />
        </CardBody>
      </Card>
    </div>
  );
}

/**
 * El PDF sale del diálogo de impresión con solo la hoja del plan: se monta una copia directamente en
 * el body mientras se imprime, porque ocultar el resto con visibility deja su espacio (hojas en blanco).
 */
function useImpresion() {
  const [imprimiendo, setImprimiendo] = useState(false);
  useEffect(() => {
    if (!imprimiendo) return undefined;
    const terminar = () => setImprimiendo(false);
    window.addEventListener('afterprint', terminar);
    const cuadro = window.requestAnimationFrame(() => window.print());
    return () => {
      window.cancelAnimationFrame(cuadro);
      window.removeEventListener('afterprint', terminar);
    };
  }, [imprimiendo]);
  return { imprimiendo, imprimir: () => setImprimiendo(true) };
}

function AccionesPlan({ plan }: { plan: PlanAccion }) {
  const anio = plan.anio;
  const [descargando, setDescargando] = useState(false);
  const [error, setError] = useState('');
  const impresion = useImpresion();
  return (
    <div className="portal-button-group pat-plan-acciones">
      <button
        type="button"
        className="btn btn-primary"
        disabled={descargando}
        onClick={() => {
          setDescargando(true);
          setError('');
          descargarWordPlan(anio)
            .catch((e: unknown) =>
              setError(e instanceof Error ? e.message : 'No se generó el documento.'),
            )
            .finally(() => setDescargando(false));
        }}
      >
        <Download aria-hidden="true" />
        {descargando ? 'Generando…' : 'Word'}
      </button>
      <button
        type="button"
        className="btn btn-falcon-default"
        disabled={impresion.imprimiendo}
        onClick={impresion.imprimir}
      >
        <Printer aria-hidden="true" />
        PDF
      </button>
      {impresion.imprimiendo &&
        createPortal(
          <div className="pat-impresion">
            <DocumentoPlan plan={plan} />
          </div>,
          document.body,
        )}
      {error && (
        <span className="field__error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

/**
 * Plan de Acción Tutorial anual. La Comisión (docente coordinador o administración con escuela elegida)
 * revisa y exporta el plan; cada tutor registra su DNI y horario de atención.
 */
export function PlanAccionPage() {
  const { user } = useAuth();
  const esTutor = user?.role === 'tutor';
  const esComision =
    (esTutor && Boolean(user?.coordinadorEscuela)) ||
    (user?.role === 'coordinacion' && Boolean(user.adminInstitucional));
  const [vista, setVista] = useState<'plan' | 'mis-datos'>(esComision ? 'plan' : 'mis-datos');
  const plan = usePlanAccion(undefined, esComision);
  const verPlan = esComision && vista === 'plan';
  return (
    <DirectoryPage>
      <PageHeading
        eyebrow="Plan de Acción Tutorial"
        title={plan.data ? `Plan de acción tutorial ${plan.data.anio}` : 'Plan de acción tutorial'}
        description={esComision ? plan.data?.unidad : undefined}
        actions={verPlan && plan.data ? <AccionesPlan plan={plan.data} /> : undefined}
      />
      {esTutor && esComision && (
        <Tabs
          etiqueta="Vistas del plan"
          activo={vista}
          onChange={(id) => setVista(id as 'plan' | 'mis-datos')}
          items={[
            { id: 'plan', label: 'Plan de la escuela' },
            { id: 'mis-datos', label: 'Mis datos' },
          ]}
        />
      )}
      {verPlan ? (
        plan.isPending ? (
          <PageLoading />
        ) : plan.isError || !plan.data ? (
          <ErrorCarga
            titulo="No se cargó el plan"
            error={plan.error}
            reintentar={() => void plan.refetch()}
            ayuda={
              user?.adminInstitucional
                ? 'Elige la escuela en el selector «Escuela» de la barra superior: el plan es de una escuela a la vez.'
                : undefined
            }
          />
        ) : (
          <PlanEscuela plan={plan.data} />
        )
      ) : esTutor ? (
        <MisDatos />
      ) : !esComision ? (
        <Alert tone="alerta" title="Sin acceso al plan">
          <p>
            El plan lo elabora la Comisión de Tutoría de la escuela: el docente designado
            coordinador de escuela o la administración institucional.
          </p>
        </Alert>
      ) : null}
    </DirectoryPage>
  );
}
