/** Meses de cada semestre en los cuadros 01 (marzo–julio) y 02 (agosto–diciembre). */
export const MESES: Record<'I' | 'II', [number, string][]> = {
  I: [
    [3, 'Mar'],
    [4, 'Abr'],
    [5, 'May'],
    [6, 'Jun'],
    [7, 'Jul'],
  ],
  II: [
    [8, 'Ago'],
    [9, 'Set'],
    [10, 'Oct'],
    [11, 'Nov'],
    [12, 'Dic'],
  ],
};

export type Semestre = 'I' | 'II';

/** Actividades que cada uno programa por año del plan (igual que `GestionSistemaService`); la administración no tiene límite. */
export const LIMITE_TUTOR = 3;
export const LIMITE_COORDINADOR = 5;

/** Igual que el backend (`PlantillaPlanAccion.SemestreDeMes`): marzo–julio es el I; el resto, el II. */
export const semestreDeMes = (mes: number): Semestre => (mes >= 3 && mes <= 7 ? 'I' : 'II');

const dosDigitos = (n: number) => String(n).padStart(2, '0');

/** Fechas de una actividad que ocupa del primer al último mes marcado del año del plan. */
export function fechasDeMeses(anio: number, meses: number[]) {
  const desde = Math.min(...meses);
  const hasta = Math.max(...meses);
  const ultimoDia = new Date(Date.UTC(anio, hasta, 0)).getUTCDate();
  return {
    inicio: `${anio}-${dosDigitos(desde)}-01`,
    fin: `${anio}-${dosDigitos(hasta)}-${dosDigitos(ultimoDia)}`,
  };
}

/** Meses que marcan las fechas de una actividad, recortados a su semestre (como `MesesDeFechas` del backend). */
export function mesesDeFechas(inicio: string, fin: string): number[] {
  const desde = Number(inicio.slice(5, 7)) || 3;
  const mismoAnio = fin.slice(0, 4) === inicio.slice(0, 4);
  const hasta = Math.max(desde, mismoAnio ? Number(fin.slice(5, 7)) || desde : desde);
  const semestre = semestreDeMes(desde);
  return Array.from({ length: hasta - desde + 1 }, (_, i) => desde + i).filter(
    (m) => semestreDeMes(m) === semestre,
  );
}

export const sonSeguidos = (meses: number[]) =>
  meses.length > 0 && Math.max(...meses) - Math.min(...meses) + 1 === meses.length;
