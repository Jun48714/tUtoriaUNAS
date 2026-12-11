/** Archivo que la API entrega en JSON con el contenido en base64. */
export interface ArchivoBase64 {
  nombre: string;
  tipo: string;
  contenido: string;
}

/** Descarga en el navegador un archivo recibido de la API, sin abrir otra pestaña. */
export function descargarArchivo(archivo: ArchivoBase64) {
  const bytes = Uint8Array.from(atob(archivo.contenido), (caracter) => caracter.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: archivo.tipo }));
  const enlace = document.createElement('a');
  enlace.href = url;
  enlace.download = archivo.nombre;
  enlace.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
