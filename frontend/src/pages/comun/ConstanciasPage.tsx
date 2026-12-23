import { useEffect, useId, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { Alert } from '../../components/ui/Alert';
import { Card, CardBody, CardHead } from '../../components/ui/Card';
import { DataTable } from '../../components/ui/DataTable';
import type { Column } from '../../components/ui/DataTable';
import { DirectoryPage } from '../../components/ui/DirectoryPage';
import {
  Award,
  Ban,
  Check,
  Clock,
  Eye,
  FileCheck,
  FileText,
  ListChecks,
  Plus,
  Printer,
  Save,
  ShieldCheck,
  Trash,
} from '../../components/ui/icons';
import { MetricGroup } from '../../components/ui/MetricGroup';
import { PageHeading } from '../../components/ui/PageHeading';
import { PageLoading } from '../../components/ui/PageLoading';
import { PersonCell } from '../../components/ui/PersonCell';
import { Sheet } from '../../components/ui/Sheet';
import { Stat } from '../../components/ui/Stat';
import { Badge } from '../../components/ui/StatusBadge';
import { Tabs, TabPanel } from '../../components/ui/Tabs';
import { ChecklistRequisitosConstancia } from '../../components/constancias/ChecklistRequisitosConstancia';
import { DocumentoConstancia } from '../../components/constancias/DocumentoConstancia';
import { semestres } from '../../data/catalogos';
import { useAuth } from '../../hooks/useAuth';
import { usePanelConstancias, useRefrescarConstancias } from '../../hooks/useConstancias';
import {
  anularConstancia,
  emitirConstancia,
  guardarPlantillaConstancia,
} from '../../services/apiConstancias';
import type {
  Constancia,
  ConstanciaInstantanea,
  ElegibleConstancia,
  EstadoElegibilidadConstancia,
  FirmanteConstancia,
  PlantillaConstancia,
} from '../../types/constancias';
import { HOY_ISO, formatFecha } from '../../utils/fechas';
import { notifySaved } from '../../utils/operationFeedback';
import '../../styles/constancias.css';

const inicialesDe = (nombre: string) =>
  nombre
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((parte) => parte[0])
    .join('');

const ETIQUETA_ELEGIBILIDAD: Record<
  EstadoElegibilidadConstancia,
  { texto: string; tone: 'ok' | 'alerta' | 'info' | 'riesgo' | 'neutro' }
> = {
  elegible: { texto: 'Apto para emitir', tone: 'ok' },
  emitida: { texto: 'Constancia emitida', tone: 'info' },
  'pendiente-validacion': { texto: 'F02 por aprobar', tone: 'alerta' },
  observado: { texto: 'F02 observado', tone: 'riesgo' },
  'en-borrador': { texto: 'F02 en borrador', tone: 'neutro' },
  'sin-informe': { texto: 'Sin informe F02', tone: 'neutro' },
};

const ETIQUETA_INFORME: Record<string, string> = {
  aprobado: 'Aprobado',
  enviado: 'Enviado (en revisión)',
  observado: 'Observado',
  borrador: 'Borrador',
  'no-iniciado': 'No iniciado',
  'sin-informe': 'Sin presentar',
};

function useImpresionConstancia() {
  const [objetivo, setObjetivo] = useState<{
    numeroConstancia: string;
    codigoVerificacion: string;
    fechaEmision: string;
    estado: 'vigente' | 'anulada';
    documento: ConstanciaInstantanea;
    esModelo?: boolean;
  } | null>(null);

  useEffect(() => {
    if (!objetivo) return undefined;
    const terminar = () => setObjetivo(null);
    window.addEventListener('afterprint', terminar);
    const cuadro = window.requestAnimationFrame(() => window.print());
    return () => {
      window.cancelAnimationFrame(cuadro);
      window.removeEventListener('afterprint', terminar);
    };
  }, [objetivo]);

  return {
    objetivo,
    imprimir: setObjetivo,
  };
}

function construirModeloVistaPrevia(
  plantilla: PlantillaConstancia,
  semestreId: string,
  elegibleEjemplo?: ElegibleConstancia,
): {
  numeroConstancia: string;
  codigoVerificacion: string;
  fechaEmision: string;
  documento: ConstanciaInstantanea;
} {
  const anio = Number(semestreId.slice(0, 4)) || Number(HOY_ISO.slice(0, 4)) || 2026;
  const facultadNombre =
    elegibleEjemplo?.facultadNombre || 'Facultad de Recursos Naturales Renovables';
  const escuelaNombre = elegibleEjemplo?.escuelaNombre || 'Ingeniería Ambiental';
  const siglaFac =
    facultadNombre
      .split(/\s+/)
      .filter((p) => p.length > 2 && !['del', 'las', 'los'].includes(p.toLowerCase()))
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('')
      .slice(0, 5) || 'FAC';
  const siglaEsc =
    'EP' +
    (escuelaNombre
      .split(/\s+/)
      .filter((p) => p.length > 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('')
      .slice(0, 4) || 'TUT');

  return {
    numeroConstancia: `001-${anio}-${siglaEsc}-${siglaFac}-UNAS`,
    codigoVerificacion: `UNAS-MOD-${anio}-0001`,
    fechaEmision: HOY_ISO,
    documento: {
      institucion: 'UNIVERSIDAD NACIONAL AGRARIA DE LA SELVA',
      facultadNombre,
      facultadAbreviatura: siglaFac,
      escuelaNombre,
      escuelaAbreviatura: siglaEsc,
      decenio: plantilla.decenio,
      nombreAnio: plantilla.nombreAnio,
      resolucion: plantilla.resolucion,
      ciudadEmision: plantilla.ciudadEmision,
      cargoSuscribe: plantilla.cargoSuscribe
        .replace(/\{FACULTAD\}/gi, facultadNombre.toUpperCase())
        .replace(/\{ESCUELA\}/gi, escuelaNombre.toUpperCase()),
      tratamientoDocente: 'el/la Mg.',
      docenteNombre: elegibleEjemplo?.docenteNombre || 'Nombre del docente tutor',
      docenteCodigo: elegibleEjemplo?.docenteCodigo || 'Código del docente',
      semestreId,
      numeroOficio: `OFICIO N.° 000001-${anio}-UNAS/${siglaFac}`,
      actividadesAcreditadas: plantilla.textoActividadesBase,
      logoDerechoUrl: plantilla.logoDerechoUrl,
      firmantes: plantilla.firmantes,
      sesionesIndividuales: elegibleEjemplo?.sesionesIndividuales ?? 4,
      sesionesGrupales: elegibleEjemplo?.sesionesGrupales ?? 2,
      estudiantesAtendidos: elegibleEjemplo?.estudiantesAtendidos ?? 15,
      informeAprobadoPor: elegibleEjemplo?.informeRevisadoPor ?? 'Administración Institucional',
      informeFechaAprobacion: HOY_ISO,
    },
  };
}

function AvanceCelda({ fila }: { fila: ElegibleConstancia }) {
  const total = fila.requisitos.length || 5;
  const cumplidos = fila.requisitos.filter((r) => r.cumplido).length;
  const pct = Math.round((cumplidos / total) * 100);
  const faltantePrincipal = fila.faltantes[0];
  const adicionales = Math.max(0, fila.faltantes.length - 1);

  return (
    <div className="const-celda-avance">
      <div className="const-celda-avance__top">
        <span className="const-mono">
          {cumplidos}/{total}
        </span>
        <span className="const-celda-avance__barra" aria-hidden="true">
          <span style={{ width: `${pct}%` }} />
        </span>
      </div>
      {faltantePrincipal ? (
        <span className="const-celda-avance__falta">
          Falta: {faltantePrincipal}
          {adicionales > 0 ? ` (+${adicionales})` : ''}
        </span>
      ) : (
        <span className="const-celda-avance__ok">Requisitos completos</span>
      )}
    </div>
  );
}

function EditorPlantillaConstancia({
  plantilla,
  onGuardada,
}: {
  plantilla: PlantillaConstancia;
  onGuardada(): void;
}) {
  const id = useId();
  const [decenio, setDecenio] = useState(plantilla.decenio);
  const [nombreAnio, setNombreAnio] = useState(plantilla.nombreAnio);
  const [resolucion, setResolucion] = useState(plantilla.resolucion);
  const [ciudadEmision, setCiudadEmision] = useState(plantilla.ciudadEmision);
  const [cargoSuscribe, setCargoSuscribe] = useState(plantilla.cargoSuscribe);
  const [textoActividadesBase, setTextoActividadesBase] = useState(plantilla.textoActividadesBase);
  const [logoDerechoUrl, setLogoDerechoUrl] = useState(plantilla.logoDerechoUrl ?? '');
  const [firmantes, setFirmantes] = useState<FirmanteConstancia[]>(
    plantilla.firmantes.length > 0
      ? plantilla.firmantes
      : [{ orden: 1, nombre: '', cargo: 'Vicerrector Académico – UNAS', tipoFirma: 'digital' }],
  );
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  async function guardar(evento: React.FormEvent) {
    evento.preventDefault();
    setGuardando(true);
    setError('');
    try {
      await guardarPlantillaConstancia({
        version: plantilla.version,
        decenio,
        nombreAnio,
        resolucion,
        ciudadEmision,
        cargoSuscribe,
        textoActividadesBase,
        logoDerechoUrl: logoDerechoUrl.trim() || null,
        firmantes: firmantes.map((f, idx) => ({ ...f, orden: idx + 1 })),
      });
      notifySaved('Configuración de constancias guardada.');
      onGuardada();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la configuración.');
    } finally {
      setGuardando(false);
    }
  }

  function actualizarFirmante(indice: number, cambio: Partial<FirmanteConstancia>) {
    setFirmantes((actual) => actual.map((f, i) => (i === indice ? { ...f, ...cambio } : f)));
  }

  function agregarFirmante() {
    if (firmantes.length >= 4) return;
    setFirmantes((actual) => [
      ...actual,
      { orden: actual.length + 1, nombre: '', cargo: '', subtitulo: null, tipoFirma: 'sello' },
    ]);
  }

  function quitarFirmante(indice: number) {
    if (firmantes.length <= 1) return;
    setFirmantes((actual) => actual.filter((_, i) => i !== indice));
  }

  return (
    <Card>
      <CardHead
        title="Configuración de la plantilla oficial"
        description={
          plantilla.heredada
            ? 'Usando valores base institucionales. Al guardar se registran para este ámbito.'
            : `Última actualización: ${plantilla.actualizado ? formatFecha(plantilla.actualizado) : '—'} (v${plantilla.version})`
        }
      />
      <CardBody>
        <form className="stack" onSubmit={(e) => void guardar(e)}>
          {error && (
            <Alert tone="riesgo" title="No se guardó la configuración">
              {error}
            </Alert>
          )}

          <div className="const-grid-2">
            <div className="field">
              <label htmlFor={`${id}-decenio`}>Lema del decenio</label>
              <input
                id={`${id}-decenio`}
                className="input"
                maxLength={240}
                required
                value={decenio}
                onChange={(e) => setDecenio(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor={`${id}-anio`}>Denominación oficial del año</label>
              <input
                id={`${id}-anio`}
                className="input"
                maxLength={240}
                required
                value={nombreAnio}
                onChange={(e) => setNombreAnio(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor={`${id}-res`}>Resolución normativa</label>
              <input
                id={`${id}-res`}
                className="input"
                maxLength={160}
                required
                value={resolucion}
                onChange={(e) => setResolucion(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor={`${id}-ciudad`}>Ciudad de emisión</label>
              <input
                id={`${id}-ciudad`}
                className="input"
                maxLength={120}
                required
                value={ciudadEmision}
                onChange={(e) => setCiudadEmision(e.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor={`${id}-suscribe`}>Cargo institucional que suscribe</label>
            <input
              id={`${id}-suscribe`}
              className="input"
              maxLength={280}
              required
              value={cargoSuscribe}
              onChange={(e) => setCargoSuscribe(e.target.value)}
            />
            <span className="field__hint">
              Puedes usar <code>{'{FACULTAD}'}</code> o <code>{'{ESCUELA}'}</code> para
              reemplazarlos automáticamente por el catálogo académico al emitir.
            </span>
          </div>

          <div className="const-grid-2">
            <div className="field">
              <label htmlFor={`${id}-act`}>Texto base de actividades acreditadas</label>
              <input
                id={`${id}-act`}
                className="input"
                maxLength={320}
                required
                value={textoActividadesBase}
                onChange={(e) => setTextoActividadesBase(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor={`${id}-logo`}>Logo derecho personalizado (opcional)</label>
              <input
                id={`${id}-logo`}
                className="input"
                maxLength={500}
                placeholder="Vacío = Logo general de Tutoría y Capacitación Docente"
                value={logoDerechoUrl}
                onChange={(e) => setLogoDerechoUrl(e.target.value)}
              />
              <span className="field__hint">
                Si queda vacío, el membrete usa el logo oficial UNAS a la izquierda y el logo
                general de Tutoría y Capacitación Docente a la derecha.
              </span>
            </div>
          </div>

          <div className="stack stack--sm">
            <div className="section-head">
              <h3>Autoridades firmantes</h3>
              <button
                type="button"
                className="btn btn-falcon-default btn-sm const-boton"
                disabled={firmantes.length >= 4}
                onClick={agregarFirmante}
              >
                <Plus aria-hidden="true" /> Agregar firmante
              </button>
            </div>
            <div className="const-firmantes-editor">
              {firmantes.map((firmante, idx) => (
                <div key={idx} className="const-firmante-row">
                  <div className="field">
                    <label htmlFor={`${id}-fn-${idx}`}>Nombre y grado de la autoridad</label>
                    <input
                      id={`${id}-fn-${idx}`}
                      className="input"
                      maxLength={140}
                      placeholder="Ej. Dr. / Mg. Nombres y Apellidos"
                      value={firmante.nombre}
                      onChange={(e) => actualizarFirmante(idx, { nombre: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`${id}-fc-${idx}`}>Cargo institucional</label>
                    <input
                      id={`${id}-fc-${idx}`}
                      className="input"
                      maxLength={140}
                      required
                      placeholder="Ej. Decano / Vicerrector Académico"
                      value={firmante.cargo}
                      onChange={(e) => actualizarFirmante(idx, { cargo: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`${id}-ft-${idx}`}>Tipo de firma</label>
                    <select
                      id={`${id}-ft-${idx}`}
                      className="select"
                      value={firmante.tipoFirma}
                      onChange={(e) =>
                        actualizarFirmante(idx, {
                          tipoFirma: e.target.value === 'digital' ? 'digital' : 'sello',
                        })
                      }
                    >
                      <option value="sello">Sello y firma</option>
                      <option value="digital">Firma digital</option>
                    </select>
                  </div>
                  <button
                    type="button"
                    className="btn btn-falcon-default btn-sm"
                    aria-label={`Quitar firmante ${idx + 1}`}
                    disabled={firmantes.length <= 1}
                    onClick={() => quitarFirmante(idx)}
                  >
                    <Trash aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="portal-button-group">
            <button type="submit" className="btn btn-primary const-boton" disabled={guardando}>
              <Save aria-hidden="true" />
              {guardando ? 'Guardando…' : 'Guardar configuración'}
            </button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}

/**
 * Módulo de Constancias de Cumplimiento de Actividades de Tutoría:
 * - Administración institucional: aprueba/emite, anula y configura la plantilla oficial.
 * - Coordinador tutor de escuela (y coordinación sin administración): vista de solo lectura para
 *   verificar exactamente qué requisitos le faltan a cada docente tutor de su escuela.
 * - Docente tutor: vista personal paso a paso de qué completó, qué le falta y descarga en PDF.
 */
export function ConstanciasPage() {
  const { user } = useAuth();
  const esTutor = user?.role === 'tutor';
  const [semestreId, setSemestreId] = useState<string>('');
  const [pestanaCoord, setPestanaCoord] = useState('cumplimiento');
  const [pestanaTutorCoord, setPestanaTutorCoord] = useState<'escuela' | 'mia'>('escuela');

  const [detalleTutor, setDetalleTutor] = useState<ElegibleConstancia | null>(null);
  const [emitiendoPara, setEmitiendoPara] = useState<ElegibleConstancia | null>(null);
  const [vistaPrevia, setVistaPrevia] = useState<Constancia | null>(null);
  const [anulando, setAnulando] = useState<Constancia | null>(null);

  const [numeroOficio, setNumeroOficio] = useState('');
  const [tratamientoDocente, setTratamientoDocente] = useState('el/la Docente');
  const [actividadesAcreditadas, setActividadesAcreditadas] = useState('');
  const [motivoAnulacion, setMotivoAnulacion] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [errorModal, setErrorModal] = useState('');

  const idForm = useId();
  const impresion = useImpresionConstancia();
  const refrescar = useRefrescarConstancias();
  const panel = usePanelConstancias(semestreId || undefined);

  const datos = panel.data;
  const elegibles = useMemo(() => datos?.elegibles ?? [], [datos?.elegibles]);
  const constancias = useMemo(() => datos?.constancias ?? [], [datos?.constancias]);
  const misConstancias = useMemo(() => datos?.misConstancias ?? [], [datos?.misConstancias]);

  const puedeEmitir = Boolean(datos?.puedeEmitir);
  const puedeConfigurar = Boolean(datos?.puedeConfigurar);
  const esSeguimientoEscuela = Boolean(datos?.esSeguimientoEscuela);
  const esTutorCoordinador = esTutor && esSeguimientoEscuela;

  const totalAptos = elegibles.filter((e) => e.estadoElegibilidad === 'elegible').length;
  const totalEmitidas = elegibles.filter((e) => e.estadoElegibilidad === 'emitida').length;
  const totalPorValidar = elegibles.filter(
    (e) => e.estadoElegibilidad === 'pendiente-validacion',
  ).length;
  const totalPendientes = elegibles.length - totalAptos - totalEmitidas - totalPorValidar;

  const modelo = useMemo(() => {
    if (!datos) return null;
    return construirModeloVistaPrevia(datos.plantilla, datos.semestreId, elegibles[0]);
  }, [datos, elegibles]);

  function abrirEmision(fila: ElegibleConstancia) {
    if (!puedeEmitir) return;
    setDetalleTutor(null);
    setEmitiendoPara(fila);
    setNumeroOficio('');
    setTratamientoDocente('el/la Docente');
    setActividadesAcreditadas(fila.actividadesSugeridas);
    setErrorModal('');
  }

  async function confirmarEmision(evento: React.FormEvent) {
    evento.preventDefault();
    if (!emitiendoPara || !puedeEmitir) return;
    setOcupado(true);
    setErrorModal('');
    try {
      const creada = await emitirConstancia({
        tutorId: emitiendoPara.tutorId,
        semestreId: emitiendoPara.semestreId,
        numeroOficio,
        tratamientoDocente,
        actividadesAcreditadas,
      });
      await refrescar();
      setEmitiendoPara(null);
      setVistaPrevia(creada);
      notifySaved(`Constancia N.° ${creada.numeroConstancia} emitida.`);
    } catch (err) {
      setErrorModal(err instanceof Error ? err.message : 'No se pudo emitir la constancia.');
    } finally {
      setOcupado(false);
    }
  }

  async function confirmarAnulacion(evento: React.FormEvent) {
    evento.preventDefault();
    if (!anulando || !puedeEmitir) return;
    setOcupado(true);
    setErrorModal('');
    try {
      await anularConstancia(anulando.id, {
        version: anulando.version,
        motivo: motivoAnulacion,
      });
      await refrescar();
      setAnulando(null);
      setMotivoAnulacion('');
      notifySaved('Constancia anulada correctamente.');
    } catch (err) {
      setErrorModal(err instanceof Error ? err.message : 'No se pudo anular la constancia.');
    } finally {
      setOcupado(false);
    }
  }

  const columnasElegibles: Column<ElegibleConstancia>[] = [
    {
      key: 'docente',
      header: 'Docente tutor',
      sortable: true,
      sortValue: (f) => f.docenteNombre,
      render: (f) => (
        <PersonCell
          nombres={f.docenteNombre}
          iniciales={inicialesDe(f.docenteNombre)}
          detalle={`${f.docenteCodigo || f.tutorId} · ${f.escuelaNombre}`}
        />
      ),
    },
    {
      key: 'avance',
      header: 'Avance y qué falta',
      sortable: true,
      sortValue: (f) => f.requisitos.filter((r) => r.cumplido).length,
      render: (f) => <AvanceCelda fila={f} />,
    },
    {
      key: 'estado',
      header: 'Estado',
      sortable: true,
      sortValue: (f) => f.estadoElegibilidad,
      render: (f) => {
        const meta = ETIQUETA_ELEGIBILIDAD[f.estadoElegibilidad];
        return (
          <span className="stack" style={{ gap: 2 }}>
            <Badge tone={meta.tone}>{meta.texto}</Badge>
            <span className="cell-note">
              {f.numeroConstancia
                ? f.numeroConstancia
                : `${ETIQUETA_INFORME[f.estadoInforme] ?? f.estadoInforme} · ${f.sesionesIndividuales + f.sesionesGrupales} ses.`}
            </span>
          </span>
        );
      },
    },
    {
      key: 'acciones',
      header: 'Acciones',
      render: (f) => {
        const emitida = f.constanciaVigenteId
          ? constancias.find((c) => c.id === f.constanciaVigenteId)
          : undefined;
        return (
          <span className="cell-actions">
            <button
              type="button"
              className="btn btn-falcon-default btn-sm const-boton"
              onClick={() => setDetalleTutor(f)}
            >
              <ListChecks aria-hidden="true" /> Detalle
            </button>
            {puedeEmitir && f.estadoElegibilidad === 'elegible' && (
              <button
                type="button"
                className="btn btn-primary btn-sm const-boton"
                onClick={() => abrirEmision(f)}
              >
                <Award aria-hidden="true" /> Emitir
              </button>
            )}
            {puedeEmitir && f.estadoElegibilidad === 'pendiente-validacion' && (
              <Link className="btn btn-falcon-default btn-sm" to="/coordinacion/revisiones">
                Validar F02
              </Link>
            )}
            {emitida && (
              <button
                type="button"
                className="btn btn-falcon-default btn-sm const-boton"
                onClick={() => setVistaPrevia(emitida)}
              >
                <Eye aria-hidden="true" /> PDF
              </button>
            )}
          </span>
        );
      },
    },
  ];

  const columnasEmitidas: Column<Constancia>[] = [
    {
      key: 'numero',
      header: 'Constancia',
      sortable: true,
      sortValue: (c) => c.numeroConstancia,
      render: (c) => (
        <span className="stack" style={{ gap: 2 }}>
          <strong className="const-mono">{c.numeroConstancia}</strong>
          <span className="cell-note">
            {c.semestreId} · {c.numeroOficio}
          </span>
        </span>
      ),
    },
    {
      key: 'docente',
      header: 'Docente tutor',
      sortable: true,
      sortValue: (c) => c.documento.docenteNombre,
      render: (c) => (
        <span className="stack" style={{ gap: 2 }}>
          <strong>{c.documento.docenteNombre}</strong>
          <span className="cell-note">{c.documento.escuelaNombre}</span>
        </span>
      ),
    },
    {
      key: 'fecha',
      header: 'Emisión',
      sortable: true,
      sortValue: (c) => c.fechaEmision,
      render: (c) => (
        <span className="stack" style={{ gap: 2 }}>
          <span>{formatFecha(c.fechaEmision)}</span>
          <span className="const-mono">{c.codigoVerificacion}</span>
        </span>
      ),
    },
    {
      key: 'estado',
      header: 'Estado',
      sortable: true,
      sortValue: (c) => c.estado,
      render: (c) => (
        <Badge tone={c.estado === 'vigente' ? 'ok' : 'riesgo'}>
          {c.estado === 'vigente' ? 'Vigente' : 'Anulada'}
        </Badge>
      ),
    },
    {
      key: 'acciones',
      header: 'Acciones',
      render: (c) => (
        <span className="cell-actions">
          <button
            type="button"
            className="btn btn-falcon-default btn-sm const-boton"
            onClick={() => setVistaPrevia(c)}
          >
            <Eye aria-hidden="true" /> Ver / PDF
          </button>
          <Link
            className="btn btn-falcon-default btn-sm const-boton"
            to={`/verificar-constancia/${encodeURIComponent(c.codigoVerificacion)}`}
            target="_blank"
            rel="noreferrer"
          >
            <ShieldCheck aria-hidden="true" /> QR
          </Link>
          {puedeEmitir && c.estado === 'vigente' && (
            <button
              type="button"
              className="btn btn-falcon-default btn-sm const-boton"
              onClick={() => {
                setAnulando(c);
                setMotivoAnulacion('');
                setErrorModal('');
              }}
            >
              <Ban aria-hidden="true" /> Anular
            </button>
          )}
        </span>
      ),
    },
  ];

  if (panel.isPending) return <PageLoading />;
  if (panel.isError || !datos) {
    return (
      <DirectoryPage>
        <PageHeading
          eyebrow="Constancias de tutoría"
          title="Constancias de cumplimiento"
          description="Seguimiento de requisitos y constancias oficiales de tutoría."
        />
        <Alert tone="riesgo" title="No se cargaron las constancias">
          <p>{panel.error instanceof Error ? panel.error.message : 'Inténtalo nuevamente.'}</p>
          <button
            type="button"
            className="btn btn-falcon-default"
            onClick={() => void panel.refetch()}
          >
            Reintentar
          </button>
        </Alert>
      </DirectoryPage>
    );
  }

  const miSeguimiento = datos.miSeguimiento;
  const miConstanciaActual = miSeguimiento?.constanciaVigenteId
    ? misConstancias.find((c) => c.id === miSeguimiento.constanciaVigenteId)
    : undefined;

  function renderMiVistaTutor() {
    return (
      <div className="stack">
        {miSeguimiento && (
          <Card>
            <CardHead
              title={`Requisitos para mi constancia · Semestre ${miSeguimiento.semestreId}`}
              description="Revisa qué pasos ya completaste y qué te falta para que Administración apruebe y emita tu constancia."
              actions={
                miConstanciaActual ? (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm const-boton"
                    onClick={() => setVistaPrevia(miConstanciaActual)}
                  >
                    <Printer aria-hidden="true" /> Ver / Descargar PDF
                  </button>
                ) : undefined
              }
            />
            <CardBody>
              <ChecklistRequisitosConstancia
                seguimiento={miSeguimiento}
                esVistaPropia
                mostrarAcciones
              />
            </CardBody>
          </Card>
        )}

        <Card>
          <CardHead
            title="Mis constancias emitidas"
            description="Constancias oficiales aprobadas y emitidas por Administración a tu nombre."
          />
          <CardBody flush>
            <DataTable
              rows={misConstancias}
              columns={columnasEmitidas}
              caption="Mis constancias emitidas"
              rowKey={(c) => c.id}
              pageSize={8}
              pagination="auto"
              emptyTitle="Aún no cuentas con constancias emitidas"
              emptyDescription="Completa los requisitos indicados arriba; una vez que Administración apruebe tu informe F02 y emita la constancia, podrás descargarla aquí."
            />
          </CardBody>
        </Card>
      </div>
    );
  }

  function renderSeguimientoEscuela() {
    return (
      <div className="stack">
        {!puedeEmitir && (
          <Alert tone="info" title="Seguimiento de solo lectura">
            Puedes revisar qué requisito le falta a cada docente tutor de tu escuela. La aprobación
            del informe y la emisión oficial de constancias corresponden exclusivamente a
            Administración.
          </Alert>
        )}

        <MetricGroup label="Resumen de constancias del semestre">
          <Stat
            label={puedeEmitir ? 'Aptos para emitir' : 'Listos para Administración'}
            value={totalAptos}
            note="Informe F02 aprobado"
            icon={<FileCheck aria-hidden="true" />}
          />
          <Stat
            label="Emitidas vigentes"
            value={totalEmitidas}
            note={`Semestre ${datos!.semestreId}`}
            icon={<Award aria-hidden="true" />}
            tone="info"
          />
          <Stat
            label="F02 por aprobar"
            value={totalPorValidar}
            note="Enviados a Administración"
            icon={<Clock aria-hidden="true" />}
            tone="dorado"
          />
          <Stat
            label="Con pendientes"
            value={totalPendientes}
            note="Sin F02 o por subsanar"
            icon={<FileText aria-hidden="true" />}
            tone="violeta"
          />
        </MetricGroup>

        <Card>
          <CardHead
            title={
              puedeEmitir
                ? 'Control previo y emisión de constancias'
                : 'Requisitos pendientes por docente tutor'
            }
            description={
              puedeEmitir
                ? 'Solo se habilita la emisión cuando el docente presentó su informe F02 y Administración lo aprobó.'
                : 'Consulta el avance de cada docente tutor y abre «Ver qué falta» para ver el detalle paso a paso.'
            }
          />
          <CardBody flush>
            <DataTable
              rows={elegibles}
              columns={columnasElegibles}
              caption="Seguimiento de requisitos de constancias por docente tutor"
              rowKey={(f) => `${f.tutorId}-${f.semestreId}`}
              pageSize={10}
              pagination="auto"
              inlineActions
              emptyTitle="Sin docentes tutores en este semestre"
              emptyDescription="Cambia de semestre o verifica las asignaciones vigentes."
            />
          </CardBody>
        </Card>
      </div>
    );
  }

  const eyebrow = puedeEmitir
    ? 'Administración · Constancias'
    : esTutorCoordinador
      ? 'Coordinador de escuela · Constancias'
      : esTutor
        ? 'Docente tutor · Constancias'
        : 'Coordinación · Seguimiento de constancias';

  const titulo =
    esTutor && !esTutorCoordinador ? 'Mi constancia de tutoría' : 'Constancias de tutoría';
  const descripcion = puedeEmitir
    ? `Semestre ${datos.semestreId} · Aprobación y emisión oficial tras validar el informe F02`
    : esTutorCoordinador
      ? `Semestre ${datos.semestreId} · Revisa tu constancia y el avance de los tutores de tu escuela`
      : esSeguimientoEscuela
        ? `Semestre ${datos.semestreId} · Seguimiento de requisitos por docente tutor (solo lectura)`
        : `Semestre ${datos.semestreId} · Revisa qué requisitos completaste y qué te falta para tu constancia`;

  const pestanasCoord = [
    { id: 'cumplimiento', label: 'Elegibilidad', count: elegibles.length },
    { id: 'emitidas', label: 'Emitidas', count: constancias.length },
    ...(puedeConfigurar ? [{ id: 'configuracion', label: 'Configuración' }] : []),
    { id: 'modelo', label: 'Modelo' },
  ];

  return (
    <DirectoryPage>
      <PageHeading
        eyebrow={eyebrow}
        title={titulo}
        description={descripcion}
        actions={
          <div className="portal-button-group const-acciones">
            {!puedeEmitir && esSeguimientoEscuela && <Badge tone="neutro">Solo lectura</Badge>}
            <label className="sr-only" htmlFor={`${idForm}-semestre`}>
              Semestre académico
            </label>
            <select
              id={`${idForm}-semestre`}
              className="select"
              value={semestreId || datos.semestreId}
              onChange={(e) => setSemestreId(e.target.value)}
            >
              {[...new Set([datos.semestreId, ...semestres.map((s) => s.id)])].map((s) => (
                <option key={s} value={s}>
                  Semestre {s}
                </option>
              ))}
            </select>
            {!esTutor && (
              <button
                type="button"
                className="btn btn-falcon-default const-boton"
                onClick={() => setPestanaCoord('modelo')}
              >
                <FileText aria-hidden="true" /> Ver modelo
              </button>
            )}
          </div>
        }
      />

      {!esTutor ? (
        <>
          <Tabs
            etiqueta="Secciones del módulo de constancias"
            activo={pestanaCoord}
            onChange={setPestanaCoord}
            items={pestanasCoord}
          />

          <TabPanel id="cumplimiento" activo={pestanaCoord}>
            {renderSeguimientoEscuela()}
          </TabPanel>

          <TabPanel id="emitidas" activo={pestanaCoord}>
            <Card>
              <CardHead
                title="Registro de constancias emitidas"
                description="Cada constancia conserva su correlativo único, instantánea del documento y código QR verificable."
              />
              <CardBody flush>
                <DataTable
                  rows={constancias}
                  columns={columnasEmitidas}
                  caption="Constancias emitidas en el semestre"
                  rowKey={(c) => c.id}
                  pageSize={10}
                  pagination="auto"
                  emptyTitle="Aún no se han emitido constancias"
                  emptyDescription="Las constancias emitidas por Administración en este semestre aparecerán aquí."
                />
              </CardBody>
            </Card>
          </TabPanel>

          {puedeConfigurar && (
            <TabPanel id="configuracion" activo={pestanaCoord}>
              <EditorPlantillaConstancia
                key={`${datos.plantilla.ambito}-${datos.plantilla.version}`}
                plantilla={datos.plantilla}
                onGuardada={() => void refrescar()}
              />
            </TabPanel>
          )}

          <TabPanel id="modelo" activo={pestanaCoord}>
            {modelo && (
              <Card>
                <CardHead
                  title="Modelo institucional (2 páginas: anverso + QR)"
                  description="Vista previa armada dinámicamente con la configuración vigente y los logos generales UNAS + Tutoría y Capacitación Docente."
                  actions={
                    <button
                      type="button"
                      className="btn btn-primary const-boton"
                      onClick={() =>
                        impresion.imprimir({
                          numeroConstancia: modelo.numeroConstancia,
                          codigoVerificacion: modelo.codigoVerificacion,
                          fechaEmision: modelo.fechaEmision,
                          estado: 'vigente',
                          documento: modelo.documento,
                          esModelo: true,
                        })
                      }
                    >
                      <Printer aria-hidden="true" /> Imprimir / Guardar PDF
                    </button>
                  }
                />
                <CardBody>
                  <DocumentoConstancia
                    numeroConstancia={modelo.numeroConstancia}
                    codigoVerificacion={modelo.codigoVerificacion}
                    fechaEmision={modelo.fechaEmision}
                    documento={modelo.documento}
                    esModelo
                  />
                </CardBody>
              </Card>
            )}
          </TabPanel>
        </>
      ) : esTutorCoordinador ? (
        <>
          <Tabs
            etiqueta="Vistas de constancias del coordinador de escuela"
            activo={pestanaTutorCoord}
            onChange={(id) => setPestanaTutorCoord(id as 'escuela' | 'mia')}
            items={[
              { id: 'escuela', label: 'Tutores de mi escuela', count: elegibles.length },
              { id: 'mia', label: 'Mi constancia', count: misConstancias.length },
            ]}
          />
          <TabPanel id="escuela" activo={pestanaTutorCoord}>
            {renderSeguimientoEscuela()}
          </TabPanel>
          <TabPanel id="mia" activo={pestanaTutorCoord}>
            {renderMiVistaTutor()}
          </TabPanel>
        </>
      ) : (
        renderMiVistaTutor()
      )}

      {/* Sheet de detalle de requisitos (qué cumplió y qué le falta al docente tutor) */}
      {detalleTutor && (
        <Sheet
          title={`Requisitos · ${detalleTutor.docenteNombre}`}
          description={`${detalleTutor.escuelaNombre} · Semestre ${detalleTutor.semestreId}`}
          onClose={() => setDetalleTutor(null)}
          footer={
            <>
              <button type="button" className="btn btn-link" onClick={() => setDetalleTutor(null)}>
                Cerrar
              </button>
              {puedeEmitir && detalleTutor.estadoElegibilidad === 'elegible' && (
                <button
                  type="button"
                  className="btn btn-primary const-boton"
                  onClick={() => abrirEmision(detalleTutor)}
                >
                  <Award aria-hidden="true" /> Aprobar y emitir constancia
                </button>
              )}
              {puedeEmitir && detalleTutor.estadoElegibilidad === 'pendiente-validacion' && (
                <Link className="btn btn-primary const-boton" to="/coordinacion/revisiones">
                  Ir a validar F02
                </Link>
              )}
            </>
          }
        >
          <ChecklistRequisitosConstancia
            seguimiento={detalleTutor}
            esVistaPropia={false}
            mostrarAcciones={puedeEmitir}
          />
        </Sheet>
      )}

      {/* Sheet de emisión (exclusivo de Administración) */}
      {puedeEmitir && emitiendoPara && (
        <Sheet
          title="Emitir constancia de tutoría"
          description={`${emitiendoPara.docenteNombre} · Semestre ${emitiendoPara.semestreId}`}
          onClose={() => setEmitiendoPara(null)}
          footer={
            <>
              <button type="button" className="btn btn-link" onClick={() => setEmitiendoPara(null)}>
                Cancelar
              </button>
              <button
                type="submit"
                form={`${idForm}-emitir`}
                className="btn btn-primary const-boton"
                disabled={ocupado}
              >
                <Check aria-hidden="true" />
                {ocupado ? 'Emitiendo…' : 'Aprobar y emitir'}
              </button>
            </>
          }
        >
          <form
            id={`${idForm}-emitir`}
            className="stack"
            onSubmit={(e) => void confirmarEmision(e)}
          >
            {errorModal && (
              <Alert tone="riesgo" title="No se pudo emitir">
                {errorModal}
              </Alert>
            )}
            <div className="const-resumen-emision">
              <dl>
                <div>
                  <dt>Facultad / Escuela</dt>
                  <dd>
                    {emitiendoPara.facultadNombre} · {emitiendoPara.escuelaNombre}
                  </dd>
                </div>
                <div>
                  <dt>Informe F02 validado</dt>
                  <dd>{emitiendoPara.informeRevisadoPor ?? 'Aprobado'}</dd>
                </div>
                <div>
                  <dt>Sesiones acreditadas</dt>
                  <dd>
                    {emitiendoPara.sesionesIndividuales} ind. · {emitiendoPara.sesionesGrupales}{' '}
                    grup.
                  </dd>
                </div>
                <div>
                  <dt>Estudiantes atendidos</dt>
                  <dd>{emitiendoPara.estudiantesAtendidos}</dd>
                </div>
              </dl>
            </div>

            <div className="field">
              <label htmlFor={`${idForm}-oficio`}>Número de oficio sustentatorio</label>
              <input
                id={`${idForm}-oficio`}
                className="input"
                required
                maxLength={140}
                placeholder="Ej. OFICIO N.° 000457-2026-UNAS/FRNR"
                value={numeroOficio}
                onChange={(e) => setNumeroOficio(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor={`${idForm}-tratamiento`}>Tratamiento / grado del docente</label>
              <input
                id={`${idForm}-tratamiento`}
                className="input"
                required
                maxLength={40}
                placeholder="Ej. la M.Sc., el Mg., el Dr."
                value={tratamientoDocente}
                onChange={(e) => setTratamientoDocente(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor={`${idForm}-actividades`}>Actividades acreditadas</label>
              <textarea
                id={`${idForm}-actividades`}
                className="textarea"
                rows={3}
                required
                maxLength={320}
                value={actividadesAcreditadas}
                onChange={(e) => setActividadesAcreditadas(e.target.value)}
              />
            </div>
          </form>
        </Sheet>
      )}

      {/* Sheet de vista previa y exportación PDF */}
      {vistaPrevia && (
        <Sheet
          title={`Constancia N.° ${vistaPrevia.numeroConstancia}`}
          description={`${vistaPrevia.documento.docenteNombre} · Código ${vistaPrevia.codigoVerificacion}`}
          wide
          onClose={() => setVistaPrevia(null)}
          footer={
            <>
              <button type="button" className="btn btn-link" onClick={() => setVistaPrevia(null)}>
                Cerrar
              </button>
              <Link
                className="btn btn-falcon-default const-boton"
                to={`/verificar-constancia/${encodeURIComponent(vistaPrevia.codigoVerificacion)}`}
                target="_blank"
                rel="noreferrer"
              >
                <ShieldCheck aria-hidden="true" /> Verificar QR
              </Link>
              <button
                type="button"
                className="btn btn-primary const-boton"
                onClick={() =>
                  impresion.imprimir({
                    numeroConstancia: vistaPrevia.numeroConstancia,
                    codigoVerificacion: vistaPrevia.codigoVerificacion,
                    fechaEmision: vistaPrevia.fechaEmision,
                    estado: vistaPrevia.estado,
                    documento: vistaPrevia.documento,
                  })
                }
              >
                <Printer aria-hidden="true" /> Imprimir / Guardar PDF
              </button>
            </>
          }
        >
          <DocumentoConstancia
            numeroConstancia={vistaPrevia.numeroConstancia}
            codigoVerificacion={vistaPrevia.codigoVerificacion}
            fechaEmision={vistaPrevia.fechaEmision}
            estado={vistaPrevia.estado}
            documento={vistaPrevia.documento}
          />
        </Sheet>
      )}

      {/* Sheet de anulación (exclusivo de Administración) */}
      {puedeEmitir && anulando && (
        <Sheet
          title={`Anular constancia N.° ${anulando.numeroConstancia}`}
          description="La anulación queda registrada en auditoría y se refleja de inmediato al escanear el código QR."
          onClose={() => setAnulando(null)}
          footer={
            <>
              <button type="button" className="btn btn-link" onClick={() => setAnulando(null)}>
                Cancelar
              </button>
              <button
                type="submit"
                form={`${idForm}-anular`}
                className="btn btn-primary const-boton"
                disabled={ocupado}
              >
                <Ban aria-hidden="true" />
                {ocupado ? 'Anulando…' : 'Confirmar anulación'}
              </button>
            </>
          }
        >
          <form
            id={`${idForm}-anular`}
            className="stack"
            onSubmit={(e) => void confirmarAnulacion(e)}
          >
            {errorModal && (
              <Alert tone="riesgo" title="No se pudo anular">
                {errorModal}
              </Alert>
            )}
            <div className="field">
              <label htmlFor={`${idForm}-motivo`}>Motivo de anulación</label>
              <textarea
                id={`${idForm}-motivo`}
                className="textarea"
                rows={4}
                required
                minLength={5}
                maxLength={400}
                placeholder="Describe el motivo (ej. corrección del número de oficio o grado académico)."
                value={motivoAnulacion}
                onChange={(e) => setMotivoAnulacion(e.target.value)}
              />
            </div>
          </form>
        </Sheet>
      )}

      {/* Copia limpia montada en body durante la impresión PDF */}
      {impresion.objetivo &&
        createPortal(
          <div className="const-impresion">
            <DocumentoConstancia
              numeroConstancia={impresion.objetivo.numeroConstancia}
              codigoVerificacion={impresion.objetivo.codigoVerificacion}
              fechaEmision={impresion.objetivo.fechaEmision}
              estado={impresion.objetivo.estado}
              documento={impresion.objetivo.documento}
              esModelo={impresion.objetivo.esModelo}
            />
          </div>,
          document.body,
        )}
    </DirectoryPage>
  );
}
