import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { consultarHistorialBienestar, obtenerConexionBienestar } from '../../services/apiBienestar';
import type { TipoConsultaBienestar } from '../../services/apiBienestar';
import { Alert } from '../ui/Alert';
import { Card, CardBody, CardHead } from '../ui/Card';
import { Plug, Search } from '../ui/icons';
import { PageLoading } from '../ui/PageLoading';
import { Badge } from '../ui/StatusBadge';
import { ConexionBienestarSheet } from './ConexionBienestar';
import { HistorialBienestarPanel } from './HistorialBienestar';
import '../../styles/bienestar.css';

const CLAVE_CONEXION = ['bienestar', 'conexion'];

/** Consulta del historial del estudiante en Bienestar Universitario y acceso a su conexión. */
export function BienestarUniversitario() {
  const id = useId();
  const clientes = useQueryClient();
  const [tipo, setTipo] = useState<TipoConsultaBienestar>('dni');
  const [valor, setValor] = useState('');
  const [editando, setEditando] = useState(false);
  const conexion = useQuery({
    queryKey: CLAVE_CONEXION,
    queryFn: ({ signal }) => obtenerConexionBienestar(signal),
  });
  const consulta = useMutation({ mutationFn: consultarHistorialBienestar });
  const historial = consulta.data;

  if (conexion.isPending) return <PageLoading />;
  if (conexion.isError)
    return (
      <Alert tone="riesgo" title="No se pudo cargar la conexión con Bienestar">
        {conexion.error.message}
      </Alert>
    );
  const { activa, prueba } = conexion.data;

  return (
    <div className="stack bienestar">
      <Card>
        <CardHead
          title="Historial del estudiante"
          description="Servicios y atenciones registrados en Bienestar Universitario."
          actions={
            <>
              <Badge tone={activa ? 'ok' : 'alerta'}>
                {activa ? 'API activa' : prueba ? 'Datos de prueba' : 'Sin conexión'}
              </Badge>
              <button
                type="button"
                className="btn btn-falcon-default"
                onClick={() => setEditando(true)}
              >
                <Plug aria-hidden="true" /> Conectar API
              </button>
            </>
          }
        />
        <CardBody>
          <form
            className="compact-toolbar bienestar-busqueda"
            onSubmit={(evento) => {
              evento.preventDefault();
              consulta.mutate({ tipo, valor: valor.trim() });
            }}
          >
            <div className="field">
              <label htmlFor={`${id}-tipo`}>Buscar por</label>
              <select
                id={`${id}-tipo`}
                className="select"
                value={tipo}
                onChange={(evento) => {
                  setTipo(evento.target.value as TipoConsultaBienestar);
                  setValor('');
                }}
              >
                <option value="dni">DNI</option>
                <option value="codigo">Código</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor={`${id}-valor`}>
                {tipo === 'dni' ? 'DNI (8 dígitos)' : 'Código universitario'}
              </label>
              <input
                id={`${id}-valor`}
                className="input"
                required
                autoComplete="off"
                inputMode={tipo === 'dni' ? 'numeric' : 'text'}
                pattern={tipo === 'dni' ? '[0-9]{8}' : '[0-9A-Za-z]{4,20}'}
                title={tipo === 'dni' ? 'Escribe 8 dígitos' : 'Escribe letras y números'}
                maxLength={tipo === 'dni' ? 8 : 20}
                value={valor}
                onChange={(evento) => setValor(evento.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={consulta.isPending}>
              <Search aria-hidden="true" /> {consulta.isPending ? 'Consultando…' : 'Consultar'}
            </button>
          </form>
        </CardBody>
      </Card>

      {consulta.isError && (
        <Alert tone="riesgo" title="No se pudo mostrar el historial">
          {consulta.error.message}
        </Alert>
      )}
      {historial && <HistorialBienestarPanel historial={historial} />}

      {editando && (
        <ConexionBienestarSheet
          conexion={conexion.data}
          onClose={() => setEditando(false)}
          alGuardar={(guardada) => {
            clientes.setQueryData(CLAVE_CONEXION, guardada);
            consulta.reset();
            setEditando(false);
          }}
        />
      )}
    </div>
  );
}
