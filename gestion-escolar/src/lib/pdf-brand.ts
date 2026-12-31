import "server-only";
import fs from "node:fs";
import path from "node:path";
import type { jsPDF } from "jspdf";

let cachedShieldDataUri: string | null | undefined;

export function getShieldDataUri(): string | null {
  if (cachedShieldDataUri !== undefined) return cachedShieldDataUri;
  try {
    const p = path.join(process.cwd(), "public", "escudo-ees45.jpeg");
    if (!fs.existsSync(p)) {
      cachedShieldDataUri = null;
      return null;
    }
    const b64 = fs.readFileSync(p).toString("base64");
    cachedShieldDataUri = `data:image/jpeg;base64,${b64}`;
    return cachedShieldDataUri;
  } catch {
    cachedShieldDataUri = null;
    return null;
  }
}

/**
 * Estilos de tabla aptos para impresión (fondo blanco, bordes nítidos oscuros, ahorro total de tinta).
 */
export const PRINT_HEAD_STYLES = {
  fillColor: [255, 255, 255] as [number, number, number],
  textColor: [15, 23, 42] as [number, number, number],
  fontStyle: "bold" as const,
  lineColor: [15, 23, 42] as [number, number, number],
  lineWidth: 0.35,
};

export const PRINT_TABLE_STYLES = {
  fillColor: [255, 255, 255] as [number, number, number],
  textColor: [15, 23, 42] as [number, number, number],
  lineColor: [71, 85, 105] as [number, number, number],
  lineWidth: 0.2,
};

/**
 * Encabezado institucional apto para impresión (fondo blanco, tipografía oscura de alto contraste,
 * marco/línea limpia y escudo oficial E.E.S. N° 45, sin leyendas de orientación ni fondos oscuros).
 */
export function buildInstitutionalPdfHeader(doc: jsPDF, title: string, subtitle: string) {
  const width = doc.internal.pageSize.getWidth();

  const shield = getShieldDataUri();
  const textX = shield ? 33 : 14;
  if (shield) {
    try {
      doc.addImage(shield, "JPEG", 12, 6, 17, 21);
    } catch {
      // Fallback silencioso si la imagen no pudiera decodificarse
    }
  }

  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("ESCUELA DE EDUCACIÓN SECUNDARIA N° 45", textX, 12);

  doc.setFontSize(10.5);
  doc.text(title, textX, 19);

  doc.setTextColor(51, 65, 85);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.2);
  doc.text(`${subtitle} · Emisión: ${new Date().toLocaleDateString("es-AR")}`, textX, 25.5);

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.45);
  doc.line(12, 30, width - 12, 30);

  doc.setTextColor(15, 23, 42);
}

export function addInstitutionalPdfPagination(doc: jsPDF) {
  const count = doc.getNumberOfPages();
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= count; i++) {
    doc.setPage(i);
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.2);
    doc.line(12, height - 12, width - 12, height - 12);
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    doc.text(
      `Página ${i} de ${count} — E.E.S. N° 45 (0004MS0045) · GESTIÓN ESCOLAR INTEGRAL`,
      14,
      height - 7.5,
    );
  }
}
