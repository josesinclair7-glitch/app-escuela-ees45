import fs from "node:fs";
import path from "node:path";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

function loadShieldDataUri(): string | null {
  const candidates = [
    path.join(process.cwd(), "public", "escudo-ees45.jpeg"),
    path.join(process.cwd(), "gestion-escolar", "public", "escudo-ees45.jpeg"),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      const b64 = fs.readFileSync(p).toString("base64");
      return `data:image/jpeg;base64,${b64}`;
    }
  }
  return null;
}

function drawHeader(doc: jsPDF, shield: string | null, pageTitle: string, pageSubtitle: string) {
  const w = doc.internal.pageSize.getWidth();
  doc.setDrawColor(30, 58, 138); // Azul institucional Conducción (#1E3A8A)
  doc.setLineWidth(0.7);
  doc.line(12, 29, w - 12, 29);

  if (shield) {
    try {
      doc.addImage(shield, "JPEG", 12, 6, 16, 20);
    } catch {
      // ignore
    }
  }
  const textX = shield ? 32 : 12;

  doc.setTextColor(30, 58, 138);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("E.E.S. N° 45 — GESTIÓN ESCOLAR INTEGRAL", textX, 12.5);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(10.5);
  doc.text(pageTitle, textX, 18.5);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(pageSubtitle, textX, 24);
}

function drawFooter(doc: jsPDF, pageNum: number, totalPages: number) {
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.line(12, h - 13, w - 12, h - 13);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text("Instructivo Oficial para Conducción — E.E.S. N° 45 (Almirante Brown · PBA) · Res. Conjunta 1650/24", 12, h - 8);
  doc.text(`Página ${pageNum} de ${totalPages}`, w - 12, h - 8, { align: "right" });
}

function drawStepBox(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  num: string,
  title: string,
  desc: string,
) {
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(37, 99, 235);
  doc.setLineWidth(0.4);
  doc.roundedRect(x, y, w, h, 2.5, 2.5, "FD");

  doc.setFillColor(30, 58, 138);
  doc.circle(x + 6, y + 6.5, 3.8, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.text(num, x + 6, y + 7.6, { align: "center" });

  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.0);
  doc.text(title, x + 11.5, y + 7.5);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(51, 65, 85);
  const lines = doc.splitTextToSize(desc, w - 6);
  doc.text(lines, x + 3, y + 13.5);
}

function drawArrowRight(doc: jsPDF, x1: number, y: number, x2: number) {
  doc.setDrawColor(30, 58, 138);
  doc.setLineWidth(0.5);
  doc.line(x1, y, x2, y);
  doc.line(x2 - 2, y - 1.5, x2, y);
  doc.line(x2 - 2, y + 1.5, x2, y);
}

function main() {
  const shield = loadShieldDataUri();
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();

  // ═══════════════════════════════════════════════════════════════════════
  // PÁGINA 1: INGRESO, MAPA DE CONTROL DIRECTIVO Y TABLERO INSTITUCIONAL
  // ═══════════════════════════════════════════════════════════════════════
  drawHeader(
    doc,
    shield,
    "INSTRUCTIVO RÁPIDO PARA EL ROL CONDUCCIÓN",
    "Equipo Directivo y Secretaría — Administración integral, control normativo y cierre de ciclo",
  );

  doc.setFillColor(239, 246, 255);
  doc.setDrawColor(96, 165, 250);
  doc.setLineWidth(0.35);
  doc.roundedRect(12, 33, pageW - 24, 18, 2.5, 2.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(30, 58, 138);
  doc.text("Acceso total y gobierno institucional", 16, 39.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.1);
  doc.setTextColor(30, 41, 59);
  doc.text(
    "Conducción administra usuarios, correos @abc.gob.ar, POFA, apertura/cierre de períodos de calificación,\n" +
      "Libro Matriz PDF, Informes Oficiales, Calendario Escolar, Auditoría y el Cierre de Ciclo Lectivo.",
    16,
    44.5,
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text("1. INGRESO Y PUESTA EN MARCHA INSTITUCIONAL", 12, 59);

  const boxW = 42;
  const boxH = 31;
  const gap = 6;
  const startX = 12;
  const stepY = 63;

  drawStepBox(
    doc,
    startX,
    stepY,
    boxW,
    boxH,
    "1",
    "Correo @abc",
    "Ingresá con Google usando tu cuenta directiva @abc.gob.ar autorizada.",
  );
  drawArrowRight(doc, startX + boxW + 0.5, stepY + boxH / 2, startX + boxW + gap - 0.5);

  drawStepBox(
    doc,
    startX + (boxW + gap),
    stepY,
    boxW,
    boxH,
    "2",
    "Sync Drive",
    "Sincronizá Matriculador (alumnos) y ACCESOS_APP (docentes) desde Drive.",
  );
  drawArrowRight(doc, startX + 2 * boxW + gap + 0.5, stepY + boxH / 2, startX + 2 * (boxW + gap) - 0.5);

  drawStepBox(
    doc,
    startX + 2 * (boxW + gap),
    stepY,
    boxW,
    boxH,
    "3",
    "Períodos y Roles",
    "Habilitá instancias de calificación, cursos de preceptores y suplencias.",
  );
  drawArrowRight(doc, startX + 3 * boxW + 2 * gap + 0.5, stepY + boxH / 2, startX + 3 * (boxW + gap) - 0.5);

  drawStepBox(
    doc,
    startX + 3 * (boxW + gap),
    stepY,
    boxW,
    boxH,
    "4",
    "Control y Cierre",
    "Monitoreá estadísticas por curso, informes PDF y ejecutá el Cierre de Ciclo.",
  );

  // Esquema visual del Tablero + Modal de Estadísticas por Curso
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text("2. ESQUEMA VISUAL: TABLERO INSTITUCIONAL Y ESTADÍSTICAS POR CURSO", 12, 103);

  doc.setDrawColor(100, 116, 139);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(12, 106, pageW - 24, 62, 2.5, 2.5, "FD");

  // 4 KPIs superiores
  const kpis = ["Matrícula Activa", "Presentes Hoy (TM/TT)", "Instancias Abiertas", "Alertas y Deriv. EOE"];
  for (let i = 0; i < 4; i++) {
    const kx = 16 + i * 44.5;
    doc.setFillColor(239, 246, 255);
    doc.setDrawColor(147, 197, 253);
    doc.roundedRect(kx, 110, 42.5, 13, 1.2, 1.2, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.6);
    doc.setTextColor(30, 58, 138);
    doc.text(kpis[i], kx + 21.25, 117.5, { align: "center" });
  }

  // Selector de cursos clicables
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(16, 125.5, pageW - 32, 13, 1.5, 1.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.1);
  doc.setTextColor(15, 23, 42);
  doc.text("Cursos clicables:  [1° A]  [1° B]  [2° A]  [2° B]  [3° A]  [4° A]  [5° A]  [6° A]   -> Abre Modal Estadístico:", 19, 131);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.5);
  doc.setTextColor(71, 85, 105);
  doc.text("Matrícula (Total, Varones, Mujeres, PPI) · Top Ausentismo · Rendimiento · Horas c/s clase · Asistencia Doc. · Cumplimiento Planillas", 19, 136);

  // Gráficos + Widget Docentes Ausentes
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(16, 141, 102, 23, 1.5, 1.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.1);
  doc.setTextColor(30, 58, 138);
  doc.text("Gráficos de Asistencia del Día (% Presentes / % Ausentes)", 19, 146.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.6);
  doc.setTextColor(51, 65, 85);
  doc.text("Arriba: Turno Mañana (1°A, 1°B, 2°A, 2°B)\nAbajo: Turno Tarde (3°A, 4°A, 5°A, 6°A)", 19, 152.5);

  doc.setFillColor(255, 241, 242);
  doc.setDrawColor(251, 113, 133);
  doc.roundedRect(121, 141, 73, 23, 1.5, 1.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.1);
  doc.setTextColor(190, 18, 60);
  doc.text("Docentes Ausentes Hoy (TM / TT)", 124, 146.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.6);
  doc.setTextColor(51, 65, 85);
  doc.text("Alimentado en vivo por Preceptoría\ndesde el bloque horario de Asistencia.", 124, 152.5);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text("3. GUÍA POR SECCIÓN — GESTIÓN ACADÉMICA Y DOCENTE", 12, 179);

  autoTable(doc, {
    startY: 182,
    margin: { left: 12, right: 12 },
    theme: "grid",
    head: [["Sección", "Funciones exclusivas y operativas de Conducción"]],
    body: [
      [
        "Administración\nIntegral (/admin)",
        "Creá/suspendé/revocá usuarios @abc.gob.ar, asigná máx. 2 cursos a preceptores, designá suplencias de Preceptoría y Docentes, editá correos @abc desde ACCESOS_APP_ESCUELA_45, abrí/cerrá las 7 instancias evaluativas (notifica a docentes) y auditá toda la actividad.",
      ],
      [
        "Docentes, Legajos\ny POFA",
        "Importá POFA (Excel/CSV/PDF) y ACCESOS_APP_ESCUELA_45 desde Drive; gestioná legajos docentes completos, activá/pausá permisos de edición en la app (canEditApp) y asigná suplentes por materia.",
      ],
      [
        "Asistencia Docente",
        "Sección exclusiva de Conducción: consultá el historial alimentado por Preceptoría y descargá el Informe Semanal PDF (filtrado por semanas anteriores y mostrando únicamente docentes con ausencias).",
      ],
      [
        "Calificaciones y\nBoletines",
        "Habilitá/cerrá instancias de calificación, realizá ediciones excepcionales auditadas, consultá Tablas Resumen y exportá planillas y boletines PDF.",
      ],
    ],
    headStyles: { fillColor: [30, 58, 138], textColor: [255, 255, 255], fontSize: 8.5 },
    styles: { fontSize: 7.8, cellPadding: 2.4, textColor: [15, 23, 42], lineColor: [203, 213, 225] },
    columnStyles: { 0: { cellWidth: 38, fontStyle: "bold", fillColor: [239, 246, 255] } },
  });

  // ═══════════════════════════════════════════════════════════════════════
  // PÁGINA 2: MATRÍCULA, LIBRO MATRIZ, CIERRE DE CICLO Y DEMÁS MÓDULOS
  // ═══════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawHeader(
    doc,
    shield,
    "MATRÍCULA, LIBRO MATRIZ, CIERRE DE CICLO E INFORMES",
    "Documentación oficial, Google Drive, calendario y cierre de ciclo lectivo",
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text("4. GUÍA POR SECCIÓN — DOCUMENTACIÓN, CICLOS Y COMUNICACIÓN", 12, 37);

  autoTable(doc, {
    startY: 40,
    margin: { left: 12, right: 12 },
    theme: "grid",
    head: [["Sección", "Funciones exclusivas y operativas de Conducción"]],
    body: [
      [
        "Matriculación y\nLegajos",
        "Sincronizá la matrícula desde Google Drive (Matriculador), gestioná altas, pases, bajas, egresos, archivo histórico y exportación de Legajo PDF.",
      ],
      [
        "Asistencia y\nCierre de Registros",
        "Supervisá asistencia institucional y por materia, Eventos de Jornada (SUSP), Parte Diario General PDF y Cierre Mensual PDF con Altas/Bajas.",
      ],
      [
        "Consola EDTE y\nActas Volantes",
        "Habilitá qué docentes pueden operar en EDTE mediante desplegable, definí trayectorias, descargá Relevamiento de Adeudadas y calificá/descargá Actas Volantes (Todos los períodos).",
      ],
      [
        "Libro Matriz",
        "Buscá por Apellido/Nombre o DNI, editá Libro/Folio, encabezados y materias históricas/equivalencias (siempre con modal de confirmación) y descargá el PDF oficial en 2 hojas A4 (Frente y Reverso).",
      ],
      [
        "Cierre de Ciclo\nLectivo (Exclusivo)",
        "Ejecutá el cierre de ciclo con doble confirmación ('CERRAR CICLO' + contraseña) y respaldo automático JSON: congela archivo histórico, consolida Libro Matriz, promueve 1°-5° (>=1 aprobada), clasifica 6° (Egresado Titulado / Completa Carrera) y clona docentes/familias.",
      ],
      [
        "Informes y PDF\n(Exclusivo)",
        "Centro unificado en 2 pestañas (Informes de Estudiantes e Informes de Docentes) con selector encadenado Curso -> Estudiante y exportación PDF/Excel.",
      ],
      [
        "Calendario Escolar y\nHorarios por Curso",
        "Editá las fechas de los 6 períodos evaluativos oficiales y eventos en el Calendario dinámico; editá las grillas horarias y docentes en Horarios por Curso.",
      ],
      [
        "Normativa, Biblioteca,\nEOE y Familias",
        "Subí/eliminá PDFs en Normativa (incl. AIC EES45), consultá intervenciones confidenciales del EOE y emití comunicados globales o individuales a Familias.",
      ],
    ],
    headStyles: { fillColor: [30, 58, 138], textColor: [255, 255, 255], fontSize: 8.5 },
    styles: { fontSize: 7.7, cellPadding: 2.3, textColor: [15, 23, 42], lineColor: [203, 213, 225] },
    columnStyles: { 0: { cellWidth: 38, fontStyle: "bold", fillColor: [239, 246, 255] } },
  });

  const afterT2 = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 185) + 7;
  doc.setFillColor(255, 241, 242);
  doc.setDrawColor(225, 29, 72);
  doc.roundedRect(12, afterT2, pageW - 24, 22, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.2);
  doc.setTextColor(190, 18, 60);
  doc.text("SEGURIDAD EN EL CIERRE DE CICLO LECTIVO Y AUDITORÍA INMUTABLE:", 15, afterT2 + 6);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.6);
  doc.setTextColor(30, 41, 59);
  doc.text(
    "• El registro de auditoría (audit_log) es inmutable en PostgreSQL: nadie puede borrar ni alterar el historial de operaciones.\n" +
      "• Antes de cerrar un ciclo lectivo, la app genera automáticamente una copia de respaldo completa en .gei-data/backups.\n" +
      "• En todas las vistas de consulta podés elegir Ciclos Lectivos anteriores en modo solo lectura.",
    15,
    afterT2 + 11,
  );

  // ═══════════════════════════════════════════════════════════════════════
  // PÁGINA 3: LISTADO DETALLADO DE CAPACIDADES EXCLUSIVAS Y GENERALES
  // ═══════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawHeader(
    doc,
    shield,
    "LISTADO COMPLETO DE ATRIBUCIONES DE CONDUCCIÓN",
    "Resumen operativo de funciones exclusivas, gobierno de datos y auditoría",
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text("5. TODO LO QUE PODÉS HACER COMO EQUIPO DE CONDUCCIÓN", 12, 37);

  autoTable(doc, {
    startY: 41,
    margin: { left: 12, right: 12 },
    theme: "grid",
    head: [["[EXCLUSIVO CONDUCCIÓN]", "[GESTIÓN Y SUPERVISIÓN GENERAL]"]],
    body: [
      [
        "1. Administrar usuarios @abc.gob.ar, crear/suspender/revocar accesos y cambiar perfiles.",
        "Consultar Tablero Institucional, gráficos TM/TT y modal de estadísticas por curso.",
      ],
      [
        "2. Asignar cursos a Preceptores (máx. 2) y gestionar suplencias de Preceptores y Docentes.",
        "Supervisar la toma de asistencia institucional, Eventos de Jornada (SUSP) y Cierre de Registros.",
      ],
      [
        "3. Sincronizar Google Drive (Matriculador y ACCESOS_APP) y editar correos @abc de docentes.",
        "Consultar y exportar Legajos Digitales, pases, bajas y Archivo Histórico.",
      ],
      [
        "4. Abrir y cerrar las 7 instancias de calificación (con notificación automática a docentes).",
        "Consultar planillas de calificaciones, Boletines individuales y Tablas Resumen PDF.",
      ],
      [
        "5. Habilitar qué docentes acceden a la Consola EDTE y gestionar secciones/planes de estudio.",
        "Definir trayectorias en EDTE, generar/calificar Actas Volantes y descargar sus PDF.",
      ],
      [
        "6. Acceder a la sección 'Asistencia Docente' y descargar el Informe Semanal PDF.",
        "Supervisar alertas de ausentismo (10/20/28) y responder derivaciones en Panel EOE.",
      ],
      [
        "7. Editar materias/encabezados en Libro Matriz (c/ modal) y descargar su PDF de 2 hojas A4.",
        "Consultar intervenciones confidenciales del EOE (compartido únicamente con rol EOE).",
      ],
      [
        "8. Ejecutar el Cierre de Ciclo Lectivo (doble confirmación + respaldo + archivo inmutable).",
        "Administrar cuentas familiares, vincular múltiples hijos y emitir comunicados a toda la escuela.",
      ],
      [
        "9. Editar fechas de los 6 períodos evaluativos y eventos del Calendario Escolar + Horarios.",
        "Cargar y organizar documentos PDF en Normativa (incl. AIC EES45) y en Biblioteca.",
      ],
      [
        "10. Acceder a 'Informes y PDF' (Estudiantes/Docentes) y consultar el Audit Log inmutable.",
        "Trabajar sin internet mediante Modo Offline (PWA) con sincronización Last-Write-Wins.",
      ],
      [
        "11. Gestionar 'Estudiantes PPI' (clasificación PPI/CUD/Desvinculado, info pedagógica, Maestra Integradora y actividades específicas).",
        "Descargar en Biblioteca el instructivo oficial exclusivo de tu perfil Conducción.",
      ],
    ],
    headStyles: { fillColor: [30, 58, 138], textColor: [255, 255, 255], fontSize: 8.2 },
    styles: { fontSize: 7.8, cellPadding: 2.7, textColor: [15, 23, 42], lineColor: [203, 213, 225] },
    columnStyles: {
      0: { cellWidth: 94, fillColor: [239, 246, 255] },
      1: { cellWidth: 92, fillColor: [248, 250, 252] },
    },
  });

  const finalY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 220) + 8;
  doc.setFillColor(239, 246, 255);
  doc.setDrawColor(37, 99, 235);
  doc.roundedRect(12, finalY, pageW - 24, 20, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(30, 58, 138);
  doc.text("REFERENCIA INSTITUCIONAL — E.E.S. N° 45 (ALMIRANTE BROWN)", 16, finalY + 6.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(30, 41, 59);
  doc.text(
    "CUE: 0004MS0045 · Dirección: Monte Santiago 654, Longchamps · Teléfono / WhatsApp Institucional: 11 7620-4464.\n" +
      "Marco normativo aplicado: Resolución Conjunta N° 1650/24 DGCyE, Ley Provincial 13.688 y Ley Nacional 25.326.",
    16,
    finalY + 12,
  );

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    drawFooter(doc, p, totalPages);
  }

  const outBytes = Buffer.from(doc.output("arraybuffer"));
  const outSecure = path.join(process.cwd(), "uploads", "instructivos", "Instructivo_Conduccion_EES45.pdf");
  const outRoot = path.resolve(process.cwd(), "..", "Instructivo_Conduccion_EES45.pdf");
  fs.mkdirSync(path.dirname(outSecure), { recursive: true });
  fs.writeFileSync(outSecure, outBytes);
  fs.writeFileSync(outRoot, outBytes);

  console.log(
    JSON.stringify(
      {
        ok: true,
        pages: totalPages,
        bytes: outBytes.length,
        files: [outSecure, outRoot],
      },
      null,
      2,
    ),
  );
}

main();
