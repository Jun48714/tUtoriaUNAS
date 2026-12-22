import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import unasLogo from '../../assets/unas-logo-mark-120.png';
import { Alert } from '../../components/ui/Alert';
import { Card, CardBody, CardHead } from '../../components/ui/Card';
import { Search, ShieldCheck } from '../../components/ui/icons';
import { Badge } from '../../components/ui/StatusBadge';
import { verificarConstanciaPublica } from '../../services/apiConstancias';
import type { VerificacionConstancia } from '../../types/constancias';
import { formatFecha } from '../../utils/fechas';
import '../../styles/ui.css';
import '../../styles/constancias.css';

interface EstadoConsulta {
  codigo: string;
  resultado: VerificacionConstancia | null;
  error: string;
}

function ConsultaVerificacion({ codigoRuta }: { codigoRuta: string }) {
  const navigate = useNavigate();
  const [entrada, setEntrada] = useState(codigoRuta);
  const [consulta, setConsulta] = useState<EstadoConsulta | null>(null);

  const codigoLimpio = codigoRuta.trim();
  const cargando = Boolean(codigoLimpio) && consulta?.codigo !== codigoLimpio;
  const resultado = consulta?.codigo === codigoLimpio ? consulta.resultado : null;
  const error = consulta?.codigo === codigoLimpio ? consulta.error : '';

  useEffect(() => {
    if (!codigoLimpio) return undefined;
    const controller = new AbortController();
    verificarConstanciaPublica(codigoLimpio, controller.signal)
      .then((datos) => setConsulta({ codigo: codigoLimpio, resultado: datos, error: '' }))
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setConsulta({
          codigo: codigoLimpio,
          resultado: null,
          error: err instanceof Error ? err.message : 'No se pudo verificar la constancia.',
        });
      });
    return () => controller.abort();
  }, [codigoLimpio]);

  function consultar(evento: React.FormEvent) {
    evento.preventDefault();
    const limpio = entrada.trim();
    if (!limpio) return;
    void navigate(`/verificar-constancia/${encodeURIComponent(limpio)}`);
  }

  return (
    <main className="const-verificacion">
      <div className="const-verificacion__contenedor">
        <div className="const-verificacion__cabecera">
          <img src={unasLogo} alt="Escudo de la Universidad Nacional Agraria de la Selva" />
          <div>
            <h1>Verificación de Constancia de Tutoría</h1>
            <p>Sistema de Gestión de Tutoría · Universidad Nacional Agraria de la Selva</p>
          </div>
        </div>

        <Card>
          <CardHead
            title="Consultar autenticidad"
            description="Ingresa el código de verificación o el número de constancia impreso junto al QR."
          />
          <CardBody>
            <form className="const-verificacion__form" onSubmit={consultar}>
              <label className="sr-only" htmlFor="codigo-verificacion">
                Código de verificación o número de constancia
              </label>
              <input
                id="codigo-verificacion"
                className="input"
                placeholder="Ej. UNAS-XXXX-XXXX-XXXX o 001-2026-..."
                value={entrada}
                onChange={(e) => setEntrada(e.target.value)}
              />
              <button type="submit" className="btn btn-primary const-boton" disabled={cargando}>
                <Search aria-hidden="true" />
                {cargando ? 'Verificando…' : 'Verificar'}
              </button>
            </form>
          </CardBody>
        </Card>

        {error && (
          <Alert tone="riesgo" title="Constancia no verificada">
            {error}
          </Alert>
        )}

        {resultado && (
          <Card>
            <CardHead
              title={`Constancia N.° ${resultado.numeroConstancia}`}
              actions={
                <Badge tone={resultado.valida ? 'ok' : 'riesgo'}>
                  {resultado.valida ? 'Auténtica y vigente' : 'Anulada'}
                </Badge>
              }
            />
            <CardBody>
              <div className="stack">
                {resultado.valida ? (
                  <Alert tone="ok" title="Documento válido">
                    Esta constancia fue emitida oficialmente por el Sistema de Gestión de Tutoría de
                    la UNAS tras la validación del informe semestral correspondiente.
                  </Alert>
                ) : (
                  <Alert tone="riesgo" title="Constancia anulada">
                    {resultado.motivoAnulacion
                      ? `Motivo: ${resultado.motivoAnulacion}`
                      : 'Esta constancia fue dejada sin efecto.'}
                    {resultado.anuladoEn ? ` (${formatFecha(resultado.anuladoEn)})` : ''}
                  </Alert>
                )}

                <dl className="def-list">
                  <div>
                    <dt>Docente tutor</dt>
                    <dd>{resultado.docenteNombre}</dd>
                  </div>
                  <div>
                    <dt>Facultad</dt>
                    <dd>{resultado.facultadNombre}</dd>
                  </div>
                  <div>
                    <dt>Escuela profesional</dt>
                    <dd>{resultado.escuelaNombre}</dd>
                  </div>
                  <div>
                    <dt>Semestre académico</dt>
                    <dd>{resultado.semestreId}</dd>
                  </div>
                  <div>
                    <dt>Documento sustentatorio</dt>
                    <dd>{resultado.numeroOficio}</dd>
                  </div>
                  <div>
                    <dt>Actividades acreditadas</dt>
                    <dd>{resultado.actividadesAcreditadas}</dd>
                  </div>
                  <div>
                    <dt>Fecha de emisión</dt>
                    <dd>{formatFecha(resultado.fechaEmision)}</dd>
                  </div>
                  <div>
                    <dt>Código de verificación</dt>
                    <dd className="const-mono">{resultado.codigoVerificacion}</dd>
                  </div>
                </dl>
              </div>
            </CardBody>
          </Card>
        )}

        <div style={{ textAlign: 'center' }}>
          <Link to="/login" className="btn btn-link const-boton">
            <ShieldCheck aria-hidden="true" /> Ir al portal de Tutoría UNAS
          </Link>
        </div>
      </div>
    </main>
  );
}

/**
 * Verificación pública de autenticidad de Constancias de Tutoría (destino del código QR de la página 2).
 * No requiere sesión y muestra únicamente datos del certificado emitido, sin datos de contacto personal.
 */
export function VerificarConstanciaPage() {
  const { codigo = '' } = useParams();
  return <ConsultaVerificacion key={codigo} codigoRuta={codigo} />;
}
