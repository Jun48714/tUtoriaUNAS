import { useId, useState } from 'react';
import { ApiError } from '../../services/apiClient';
import { guardarConexionBienestar, probarConexionBienestar } from '../../services/apiBienestar';
import type { ConexionBienestar, PruebaConexionBienestar } from '../../services/apiBienestar';
import { notifySaved } from '../../utils/operationFeedback';
import { Alert } from '../ui/Alert';
import { Plug, Save } from '../ui/icons';
import { Sheet } from '../ui/Sheet';

/** Conexión con la API de Bienestar: dirección, clave, nombres de los campos y respuesta de prueba. */
export function ConexionBienestarSheet({
  conexion,
  alGuardar,
  onClose,
}: {
  conexion: ConexionBienestar;
  alGuardar(conexion: ConexionBienestar): void;
  onClose(): void;
}) {
  const id = useId();
  const [activa, setActiva] = useState(conexion.activa);
  const [url, setUrl] = useState(conexion.url);
  const [encabezado, setEncabezado] = useState(conexion.encabezado);
  const [clave, setClave] = useState('');
  const [dni, setDni] = useState('');
  const [prueba, setPrueba] = useState(conexion.prueba ?? '');
  const [campos, setCampos] = useState<Record<string, string>>(() =>
    Object.fromEntries(conexion.campos.map((campo) => [campo.id, campo.ruta])),
  );
  const [ocupado, setOcupado] = useState<'probar' | 'guardar' | null>(null);
  const [resultado, setResultado] = useState<PruebaConexionBienestar | null>(null);
  const [error, setError] = useState<{ mensaje: string; campos: Record<string, string[]> } | null>(
    null,
  );

  const datos = { activa, url, encabezado, clave, campos, prueba, version: conexion.version };
  const grupos = [...new Set(conexion.campos.map((campo) => campo.grupo))];
  const errorDe = (campo: string) => error?.campos[campo]?.[0];

  async function ejecutar(accion: 'probar' | 'guardar') {
    setOcupado(accion);
    setError(null);
    setResultado(null);
    try {
      if (accion === 'probar') {
        setResultado(await probarConexionBienestar(datos, { tipo: 'dni', valor: dni.trim() }));
      } else {
        const guardada = await guardarConexionBienestar(datos);
        notifySaved('Conexión con Bienestar guardada.');
        alGuardar(guardada);
      }
    } catch (causa) {
      setError({
        mensaje: causa instanceof Error ? causa.message : 'No se pudo completar la operación.',
        campos: causa instanceof ApiError ? causa.errors : {},
      });
    } finally {
      setOcupado(null);
    }
  }

  function errorCampo(campo: string) {
    const mensaje = errorDe(campo);
    return (
      mensaje && (
        <span className="field__error" id={`${id}-${campo}-error`}>
          {mensaje}
        </span>
      )
    );
  }
  const describe = (campo: string) => ({
    'aria-invalid': Boolean(errorDe(campo)),
    'aria-describedby': errorDe(campo) ? `${id}-${campo}-error` : undefined,
  });

  return (
    <Sheet
      wide
      title="Conectar API de Bienestar"
      description="Completa los datos que entregue Bienestar Universitario."
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-link" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn-falcon-default"
            disabled={ocupado !== null || !url.trim() || !dni.trim()}
            onClick={() => void ejecutar('probar')}
          >
            <Plug aria-hidden="true" /> {ocupado === 'probar' ? 'Probando…' : 'Probar conexión'}
          </button>
          <button
            type="submit"
            form={`${id}-conexion`}
            className="btn btn-primary"
            disabled={ocupado !== null}
          >
            <Save aria-hidden="true" /> {ocupado === 'guardar' ? 'Guardando…' : 'Guardar'}
          </button>
        </>
      }
    >
      <form
        id={`${id}-conexion`}
        className="stack"
        onSubmit={(evento) => {
          evento.preventDefault();
          void ejecutar('guardar');
        }}
      >
        {error && (
          <Alert tone="riesgo" title="Revisa la conexión">
            {error.mensaje}
          </Alert>
        )}
        {resultado && (
          <Alert
            tone={resultado.faltantes.length ? 'alerta' : 'ok'}
            title={`Conexión correcta: ${resultado.historial.estudiante.nombre ?? 'falta ubicar el nombre'}`}
          >
            {resultado.faltantes.length
              ? `Campos sin ubicar: ${resultado.faltantes.join('; ')}.`
              : 'Se ubicaron todos los campos. Actívala y guarda para usarla.'}
          </Alert>
        )}

        <label className="switch">
          <input
            type="checkbox"
            role="switch"
            checked={activa}
            onChange={(evento) => setActiva(evento.target.checked)}
          />
          <span>Usar la API en lugar de la respuesta guardada</span>
        </label>

        <div className="field">
          <label htmlFor={`${id}-url`}>Dirección de la API</label>
          <input
            id={`${id}-url`}
            className="input"
            type="text"
            inputMode="url"
            required={activa}
            maxLength={500}
            placeholder="Ej. https://bienestar.unas.edu.pe/api/historial?{tipo}={valor}"
            value={url}
            onChange={(evento) => setUrl(evento.target.value)}
            {...describe('url')}
          />
          <span className="field__hint">
            <code>{'{valor}'}</code> se reemplaza por el DNI o el código, y <code>{'{tipo}'}</code>{' '}
            por <code>dni</code> o <code>codigo</code>.
          </span>
          {errorCampo('url')}
        </div>

        <div className="field-grid field-grid--2">
          <div className="field">
            <label htmlFor={`${id}-encabezado`}>Encabezado de la clave</label>
            <input
              id={`${id}-encabezado`}
              className="input"
              maxLength={60}
              value={encabezado}
              onChange={(evento) => setEncabezado(evento.target.value)}
              {...describe('encabezado')}
            />
            {errorCampo('encabezado')}
          </div>
          <div className="field">
            <label htmlFor={`${id}-clave`}>Clave de acceso</label>
            <input
              id={`${id}-clave`}
              className="input"
              type="password"
              autoComplete="new-password"
              maxLength={4000}
              placeholder={
                conexion.tieneClave ? 'Guardada. Escribe para cambiarla' : 'Ej. Bearer …'
              }
              value={clave}
              onChange={(evento) => setClave(evento.target.value)}
              {...describe('clave')}
            />
            {errorCampo('clave')}
          </div>
        </div>

        <div className="field">
          <label htmlFor={`${id}-dni`}>DNI de un estudiante para probar</label>
          <input
            id={`${id}-dni`}
            className="input"
            inputMode="numeric"
            autoComplete="off"
            maxLength={8}
            value={dni}
            onChange={(evento) => setDni(evento.target.value)}
          />
          <span className="field__hint">
            «Probar conexión» consulta a ese estudiante sin guardar los cambios.
          </span>
        </div>

        <details className="compact-disclosure">
          <summary>Nombres de los campos en la API</summary>
          <div className="stack">
            <p className="compact-note">
              Usa puntos para los niveles, por ejemplo <code>estudiante.nombre</code>. Al probar la
              conexión, cada campo sugiere los nombres recibidos.
            </p>
            <datalist id={`${id}-recibidos`}>
              {resultado?.camposRecibidos.map((campo) => (
                <option key={campo} value={campo} />
              ))}
            </datalist>
            {errorCampo('campos')}
            {grupos.map((grupo) => (
              <fieldset key={grupo} className="bienestar-campos">
                <legend>{grupo}</legend>
                <div className="field-grid field-grid--2">
                  {conexion.campos
                    .filter((campo) => campo.grupo === grupo)
                    .map((campo) => (
                      <div className="field" key={campo.id}>
                        <label htmlFor={`${id}-campo-${campo.id}`}>{campo.etiqueta}</label>
                        <input
                          id={`${id}-campo-${campo.id}`}
                          className="input"
                          list={`${id}-recibidos`}
                          maxLength={120}
                          placeholder={campo.rutaPorDefecto}
                          value={campos[campo.id] ?? ''}
                          onChange={(evento) =>
                            setCampos((actual) => ({ ...actual, [campo.id]: evento.target.value }))
                          }
                        />
                      </div>
                    ))}
                </div>
              </fieldset>
            ))}
          </div>
        </details>

        <details className="compact-disclosure">
          <summary>Respuesta guardada</summary>
          <div className="field">
            <label htmlFor={`${id}-prueba`}>Respuesta de un estudiante (JSON)</label>
            <textarea
              id={`${id}-prueba`}
              className="textarea input--mono"
              rows={10}
              spellCheck={false}
              value={prueba}
              onChange={(evento) => setPrueba(evento.target.value)}
              {...describe('prueba')}
            />
            <span className="field__hint">
              Se muestra mientras la API no esté activa. Usa los nombres de campo iniciales del
              portal, como estudiante.nombre.
            </span>
            {errorCampo('prueba')}
          </div>
        </details>
      </form>
    </Sheet>
  );
}
