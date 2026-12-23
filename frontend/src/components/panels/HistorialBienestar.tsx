import type { ReactNode } from 'react';
import type {
  HistorialBienestar,
  PostulacionBienestar,
  UsoComedor,
} from '../../services/apiBienestar';
import { formatFecha } from '../../utils/fechas';
import { Card, CardBody, CardHead } from '../ui/Card';
import type { Column } from '../ui/DataTable';
import { DataTable } from '../ui/DataTable';
import { Badge } from '../ui/StatusBadge';

const SIN_DATO = 'Sin dato';

/** La API puede enviar una fecha en un formato que el servidor no reconoce: se muestra tal cual. */
const fecha = (valor: string | null) => (
  <span className="nowrap">
    {valor && !/^\d{4}-\d{2}-\d{2}$/.test(valor) ? valor : formatFecha(valor)}
  </span>
);

const esBeneficiario = (p: PostulacionBienestar) => p.estado?.toLowerCase() === 'beneficiario';

function CondicionServicio({ postulaciones }: { postulaciones: PostulacionBienestar[] | null }) {
  if (!postulaciones) return <Badge>{SIN_DATO}</Badge>;
  if (postulaciones.some(esBeneficiario)) return <Badge tone="ok">Beneficiario</Badge>;
  return <Badge>{postulaciones.length ? 'No beneficiario' : 'No postuló'}</Badge>;
}

const columnasPostulacion: Column<PostulacionBienestar>[] = [
  { key: 'convocatoria', header: 'Convocatoria', render: (p) => p.convocatoria ?? SIN_DATO },
  { key: 'fecha', header: 'Postuló', render: (p) => fecha(p.fecha) },
  {
    key: 'estado',
    header: 'Estado',
    render: (p) => <Badge tone={esBeneficiario(p) ? 'ok' : 'neutro'}>{p.estado ?? SIN_DATO}</Badge>,
  },
];

const columnasUso: Column<UsoComedor>[] = [
  {
    key: 'ciclo',
    header: 'Ciclo',
    render: (u) => <strong className="nowrap">{u.ciclo ?? SIN_DATO}</strong>,
  },
  { key: 'registro', header: 'Registro', render: (u) => fecha(u.registro) },
  { key: 'primera', header: 'Primera comida', render: (u) => fecha(u.primeraComida) },
  { key: 'ultima', header: 'Última comida', render: (u) => fecha(u.ultimaComida) },
  { key: 'retiro', header: 'Retiro', render: (u) => fecha(u.retiro) },
  { key: 'condicion', header: 'Condición', render: (u) => u.condicion ?? SIN_DATO },
];

function Registros<T>({
  titulo,
  filas,
  columnas,
  vacio,
}: {
  titulo: string;
  filas: T[] | null;
  columnas: Column<T>[];
  vacio: string;
}) {
  if (!filas) return <p className="compact-note">{titulo}: la API no envió este dato.</p>;
  if (!filas.length) return <p className="compact-note">{vacio}</p>;
  return (
    <DataTable<T>
      rows={filas}
      columns={columnas}
      caption={titulo}
      rowKey={(fila) => JSON.stringify(fila)}
      pagination="auto"
      compact
    />
  );
}

/** Historial del estudiante en Bienestar Universitario: cada servicio en su propio espacio. */
export function HistorialBienestarPanel({ historial }: { historial: HistorialBienestar }) {
  const { estudiante, comedor, usosComedor, residencia, bolsaTrabajo, atenciones } = historial;
  const datos: Array<[string, ReactNode]> = [
    ['DNI', estudiante.dni],
    ['Código', estudiante.codigo],
    ['Escuela', estudiante.escuela],
    ['Celular', estudiante.celular],
    ['Dirección', estudiante.direccion],
    ['Historial al', estudiante.historialAl && fecha(estudiante.historialAl)],
  ];
  const servicios: Array<[string, PostulacionBienestar[] | null]> = [
    ['Comedor universitario', comedor],
    ['Residencia universitaria', residencia],
    ['Bolsa de trabajo', bolsaTrabajo],
  ];

  return (
    <div className="stack">
      <div className="grid grid--2">
        <Card>
          <CardHead title={estudiante.nombre ?? 'Estudiante sin nombre en la respuesta'} />
          <CardBody>
            <dl className="def-list">
              {datos.map(([etiqueta, valor]) => (
                <div key={etiqueta}>
                  <dt>{etiqueta}</dt>
                  <dd>{valor ?? SIN_DATO}</dd>
                </div>
              ))}
            </dl>
          </CardBody>
        </Card>
        <div className="stack">
          <Card>
            <CardHead title="Condición en servicios" />
            <CardBody>
              <dl className="def-list">
                {servicios.map(([nombre, postulaciones]) => (
                  <div key={nombre}>
                    <dt>{nombre}</dt>
                    <dd>
                      <CondicionServicio postulaciones={postulaciones} />
                    </dd>
                  </div>
                ))}
              </dl>
            </CardBody>
          </Card>
          <Card>
            <CardHead title="Atenciones" />
            <CardBody>
              <dl className="def-list">
                {atenciones.map(({ area, etiqueta, total }) => (
                  <div key={area}>
                    <dt>{etiqueta}</dt>
                    <dd>
                      {total === null
                        ? SIN_DATO
                        : total === 0
                          ? 'No registra atenciones'
                          : `${total} ${total === 1 ? 'atención' : 'atenciones'}`}
                    </dd>
                  </div>
                ))}
              </dl>
            </CardBody>
          </Card>
        </div>
      </div>
      {servicios.map(([nombre, postulaciones]) => (
        <Card key={nombre}>
          <CardHead title={nombre} />
          <CardBody>
            <div className="stack">
              <Registros
                titulo={`Postulaciones · ${nombre}`}
                filas={postulaciones}
                columnas={columnasPostulacion}
                vacio="No registra postulaciones a este servicio."
              />
              {nombre === 'Comedor universitario' && (
                <>
                  <h3>Uso del comedor</h3>
                  <Registros
                    titulo="Uso del comedor"
                    filas={usosComedor}
                    columnas={columnasUso}
                    vacio="No registra uso del comedor."
                  />
                </>
              )}
            </div>
          </CardBody>
        </Card>
      ))}
    </div>
  );
}
