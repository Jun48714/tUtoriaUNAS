import { describe, expect, it } from 'vitest';
import { encodeQr, qrSvgPath } from './qrCode';

describe('Codificador QR ISO/IEC 18004', () => {
  it('codifica URLs de verificación con patrones de búsqueda y temporización válidos', () => {
    const url = 'https://tutoria.unas.edu.pe/verificar-constancia/UNAS-ABCD-EFGH-JKLM';
    const matrix = encodeQr(url);

    expect(matrix.version).toBeGreaterThanOrEqual(4);
    expect(matrix.size).toBe(matrix.version * 4 + 17);
    expect(matrix.modules).toHaveLength(matrix.size);

    // Esquina superior izquierda del patrón finder (borde negro 7x7 + centro 3x3)
    expect(matrix.modules[0]?.[0]).toBe(true);
    expect(matrix.modules[0]?.[6]).toBe(true);
    expect(matrix.modules[6]?.[0]).toBe(true);
    expect(matrix.modules[1]?.[1]).toBe(false);
    expect(matrix.modules[3]?.[3]).toBe(true);

    // Módulo oscuro fijo en (size - 8, 8)
    expect(matrix.modules[matrix.size - 8]?.[8]).toBe(true);

    // Patrón de temporización alterno en fila/columna 6
    expect(matrix.modules[6]?.[8]).toBe(true);
    expect(matrix.modules[6]?.[9]).toBe(false);
    expect(matrix.modules[8]?.[6]).toBe(true);
    expect(matrix.modules[9]?.[6]).toBe(false);
  });

  it('genera un trazado SVG determinista y no vacío', () => {
    const m1 = encodeQr('UNAS-TEST-2026');
    const m2 = encodeQr('UNAS-TEST-2026');
    expect(qrSvgPath(m1)).toBe(qrSvgPath(m2));
    expect(qrSvgPath(m1).startsWith('M')).toBe(true);
  });

  it('lanza RangeError cuando el contenido excede la capacidad máxima soportada', () => {
    expect(() => encodeQr('A'.repeat(200))).toThrow(RangeError);
  });
});
