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
  doc.setDrawColor(15, 118, 110); // Verde/Turquesa preceptor (#0F766E)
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

  doc.setTextColor(17, 94, 89);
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
  doc.text("Instructivo Oficial para Preceptores — E.E.S. N° 45 (Almirante Brown · PBA) · Res. Conjunta 1650/24", 12, h - 8);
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
  doc.setDrawColor(20, 184, 166);
  doc.setLineWidth(0.4);
  doc.roundedRect(x, y, w, h, 2.5, 2.5, "FD");

  doc.setFillColor(15, 118, 110);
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
  doc.setDrawColor(15, 118, 110);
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
  // PÁGINA 1: INGRESO, ESQUEMA VISUAL DEL PANEL PRECEPTOR Y ASISTENCIA
  // ═══════════════════════════════════════════════════════════════════════
  drawHeader(
    doc,
    shield,
    "INSTRUCTIVO RÁPIDO PARA EL ROL PRECEPTOR",
    "Guía práctica de ingreso, asistencia diaria, cierre mensual y gestión de cursos",
  );

  doc.setFillColor(240, 253, 250);
  doc.setDrawColor(45, 212, 191);
  doc.setLineWidth(0.35);
  doc.roundedRect(12, 33, pageW - 24, 18, 2.5, 2.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(17, 94, 89);
  doc.text("¿Cuál es tu rol en Gestión Escolar Integral?", 16, 39.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.1);
  doc.setTextColor(30, 41, 59);
  doc.text(
    "Centralizás la asistencia institucional diaria, el registro docente por horario, eventos de jornada (SUSP),\n" +
      "el Cierre Mensual de Registros, matriculación/legajos, derivaciones al EOE, vinculación familiar y actas PDF.",
    16,
    44.5,
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text("1. INGRESO Y ASIGNACIÓN DE CURSOS", 12, 59);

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
    "Ingresá al enlace",
    "Abrí la app desde PC, notebook, tablet o celular Android (también funciona Offline).",
  );
  drawArrowRight(doc, startX + boxW + 0.5, stepY + boxH / 2, startX + boxW + gap - 0.5);

  drawStepBox(
    doc,
    startX + (boxW + gap),
    stepY,
    boxW,
    boxH,
    "2",
    "Correo @abc",
    "Iniciá sesión con Google usando tu cuenta oficial @abc.gob.ar autorizada.",
  );
  drawArrowRight(doc, startX + 2 * boxW + gap + 0.5, stepY + boxH / 2, startX + 2 * (boxW + gap) - 0.5);

  drawStepBox(
    doc,
    startX + 2 * (boxW + gap),
    stepY,
    boxW,
    boxH,
    "3",
    "Hasta 2 cursos",
    "Visualizás tus cursos asignados (máx. 2) o los de tu suplencia activa.",
  );
  drawArrowRight(doc, startX + 3 * boxW + 2 * gap + 0.5, stepY + boxH / 2, startX + 3 * (boxW + gap) - 0.5);

  drawStepBox(
    doc,
    startX + 3 * (boxW + gap),
    stepY,
    boxW,
    boxH,
    "4",
    "Acceso Temporal",
    "Si debés cubrir otro curso en el día, activá 'Acceso Temporal / Invitado' en Asistencia.",
  );

  // Esquema visual del Módulo Asistencia
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text("2. ESQUEMA VISUAL: TOMA DE ASISTENCIA Y EVENTOS DE JORNADA", 12, 103);

  doc.setDrawColor(100, 116, 139);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(12, 106, pageW - 24, 62, 2.5, 2.5, "FD");

  // Selector de Turno y Cursos por colores
  doc.setFillColor(240, 253, 250);
  doc.roundedRect(16, 110, pageW - 32, 14, 1.5, 1.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(17, 94, 89);
  doc.text("1) Elegí Turno (Mañana / Tarde) y Curso:", 19, 115.5);

  const courseBtns = [
    { lbl: "1° B (Tomada)", fill: [204, 251, 241] as [number, number, number] },
    { lbl: "2° B (Pendiente)", fill: [224, 242, 254] as [number, number, number] },
    { lbl: "Acceso Temporal", fill: [254, 243, 199] as [number, number, number] },
  ];
  for (let i = 0; i < courseBtns.length; i++) {
    const bx = 76 + i * 38;
    doc.setFillColor(...courseBtns[i].fill);
    doc.setDrawColor(15, 118, 110);
    doc.roundedRect(bx, 112, 35, 9, 1.2, 1.2, "FD");
    doc.setFontSize(6.8);
    doc.setTextColor(15, 23, 42);
    doc.text(courseBtns[i].lbl, bx + 17.5, 117.5, { align: "center" });
  }

  // Bloque Eventos de Jornada (SUSP) + Docentes por horario
  doc.setFillColor(255, 251, 235);
  doc.setDrawColor(245, 158, 11);
  doc.roundedRect(16, 127, 86, 17, 1.5, 1.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.2);
  doc.setTextColor(146, 64, 14);
  doc.text("2) Eventos de Jornada (Institución o por Curso)", 19, 132.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.6);
  doc.setTextColor(69, 26, 3);
  doc.text("Feriado, Asueto, Lluvia, Edilicio, Ausencia doc.\nAutocompleta S/C (SUSP) y descuenta días hábiles.", 19, 137);

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(148, 163, 184);
  doc.roundedRect(105, 127, 89, 17, 1.5, 1.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.2);
  doc.setTextColor(15, 23, 42);
  doc.text("3) Materias del día — Asistencia Docente", 108, 132.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.6);
  doc.setTextColor(51, 65, 85);
  doc.text("Marcá Presente / Ausente al docente por horario.\nAlimenta Tablero e Informe Semanal automáticamente.", 108, 137);

  // Nómina con botones Presente / Ausente / Tarde / Retiro / JUST
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(16, 147, pageW - 32, 17, 1.5, 1.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.2);
  doc.setTextColor(15, 23, 42);
  doc.text("4) Nómina completa del curso (y abajo el botón 'Guardar Asistencia'):", 19, 152.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.9);
  doc.text("1. AGUILO, Ciro    [ Presente ]  [ Ausente ]  [ Tarde ]  [ Retiro Ant. ]   [ ] JUST (Individual)   |   Botón rápido: 'Todos Ausentes'", 19, 158.5);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text("3. GUÍA POR SECCIÓN (PARTE 1)", 12, 179);

  autoTable(doc, {
    startY: 182,
    margin: { left: 12, right: 12 },
    theme: "grid",
    head: [["Sección", "¿Para qué sirve y cómo se usa?"]],
    body: [
      [
        "Tablero Institucional",
        "Muestra matrícula activa, asistencia del día por curso (TM arriba / TT abajo), docentes ausentes del día y estadísticas detalladas al hacer clic en cualquier curso.",
      ],
      [
        "Asistencia",
        "Registrás la asistencia institucional diaria (llegada tarde = Presente; retiro anticipado = 0,5; JUST = inasistencia justificada individual). Además marcás Presente/Ausente a cada docente en su bloque horario, registrás Eventos de Jornada (SUSP) y podés activar Acceso Temporal para cubrir otro curso.",
      ],
      [
        "Cierre de Registros",
        "Calcula automáticamente el cierre mensual por curso descontando feriados, asuetos y días SUSP: Asistencia Perfecta (Escenario A estable y Escenario B con altas/bajas), Total Asistencias/Inasistencias (c/ desglose JUST), Asistencia Media, Porcentajes al 100,00%, Altas/Bajas del mes y descarga PDF.",
      ],
    ],
    headStyles: { fillColor: [15, 118, 110], textColor: [255, 255, 255], fontSize: 8.5 },
    styles: { fontSize: 7.9, cellPadding: 2.5, textColor: [15, 23, 42], lineColor: [203, 213, 225] },
    columnStyles: { 0: { cellWidth: 38, fontStyle: "bold", fillColor: [240, 253, 250] } },
  });

  // ═══════════════════════════════════════════════════════════════════════
  // PÁGINA 2: GUÍA POR SECCIÓN (PARTE 2) + REGLAS CLAVE DE PRECEPTORÍA
  // ═══════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawHeader(
    doc,
    shield,
    "MATRICULACIÓN, EDTE, ACTAS, LIBRO MATRIZ Y COMUNICACIÓN",
    "Gestión administrativa de trayectorias, familias y documentación institucional",
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text("4. GUÍA POR SECCIÓN (PARTE 2)", 12, 37);

  autoTable(doc, {
    startY: 40,
    margin: { left: 12, right: 12 },
    theme: "grid",
    head: [["Sección", "¿Para qué sirve y cómo se usa?"]],
    body: [
      [
        "Matriculación y\nLegajos",
        "Inscribir estudiantes, registrar pases, bajas o egresos y consultar el Archivo Histórico completo (buscador por Apellido, Nombre, DNI o Legajo) con exportación a Legajo PDF.",
      ],
      [
        "Calificaciones y\nBoletines",
        "Consulta en modo SOLO LECTURA de las planillas por materia/curso, descarga de sábana de doble entrada con inasistencias por curso y vista previa de Boletines.",
      ],
      [
        "Consola EDTE\n(Trayectorias)",
        "Definís trayectorias educativas de estudiantes por curso (estado inicial 'CURSA', 'A INTENSIFICAR', 'A RECURSAR', etc.) y descargás el Relevamiento de Materias Adeudadas por curso en PDF o Excel (con N.° de acta y calificación).",
      ],
      [
        "Actas Volantes",
        "Generás Actas Volantes (siempre en modo 'Todos los períodos') y descargás los PDF oficiales de las mesas examinadoras. (La calificación de actas es exclusiva de Docentes/Conducción).",
      ],
      [
        "Libro Matriz",
        "Mediante buscador obligatorio (Apellido y Nombre o DNI), consultás el folio del estudiante y podés editar únicamente los campos N.° de Libro y N.° de Folio (con modal de confirmación).",
      ],
      [
        "Panel EOE",
        "Consultás alertas de ausentismo (3 o más consecutivas, acumulado 10/20/28), accedés rápido al Legajo y teléfono familiar, y enviás derivaciones al Equipo de Orientación Escolar.",
      ],
      [
        "Familias y\nComunicados",
        "Validás correos familiares y vinculás responsables por curso en formato tabla; enviás comunicados a una familia puntual (1.° Curso -> 2.° Estudiante), a un curso o a un turno.",
      ],
      [
        "Biblioteca y\nNormativa",
        "En Biblioteca cargás archivos PDF pedagógicos para toda la comunidad y consultás enlaces virtuales. En Normativa descargás Res. 1650/24 y AIC EES45.",
      ],
      [
        "Horarios, Docentes,\nCalendario y Offline",
        "Consultás la grilla semanal de horarios, nómina docente/POFA, Calendario Escolar dinámico y podés trabajar sin internet (Modo Offline con sincronización automática).",
      ],
    ],
    headStyles: { fillColor: [15, 118, 110], textColor: [255, 255, 255], fontSize: 8.5 },
    styles: { fontSize: 7.8, cellPadding: 2.3, textColor: [15, 23, 42], lineColor: [203, 213, 225] },
    columnStyles: { 0: { cellWidth: 38, fontStyle: "bold", fillColor: [240, 253, 250] } },
  });

  const afterTable2 = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 180) + 7;
  doc.setFillColor(240, 253, 250);
  doc.setDrawColor(20, 184, 166);
  doc.roundedRect(12, afterTable2, pageW - 24, 24, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.3);
  doc.setTextColor(17, 94, 89);
  doc.text("REGLAS CLAVE DE CÁLCULO Y ALERTAS AUTOMÁTICAS (RES. 1650/24):", 15, afterTable2 + 6);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.7);
  doc.setTextColor(19, 78, 74);
  doc.text(
    "• Llegadas tarde: en el Parte Diario y en Cierre de Registros computan como PRESENTE (1 asistencia, 0 inasistencia).\n" +
      "• Suspensiones (SUSP / S/C): no se computan como días hábiles ni alteran la Asistencia Perfecta.\n" +
      "• Inasistencia Justificada (JUST): se desglosa aparte en Cierre de Registros y suma al tope anual de 28 faltas.\n" +
      "• Alertas 10 / 20 / 28 faltas: al alcanzarlas, el sistema te notifica y envía automáticamente el aviso a la familia.",
    15,
    afterTable2 + 11,
  );

  // ═══════════════════════════════════════════════════════════════════════
  // PÁGINA 3: LISTADO DETALLADO DE CAPACIDADES Y RESTRICCIONES DEL PRECEPTOR
  // ═══════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawHeader(
    doc,
    shield,
    "LISTADO COMPLETO DE ACCIONES Y RESTRICCIONES DEL PRECEPTOR",
    "Resumen operativo de permisos habilitados y resguardos normativos (Ley 25.326)",
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text("5. TODO LO QUE PODÉS HACER EN LA APP (Y LO QUE ESTÁ RESTRINGIDO)", 12, 37);

  autoTable(doc, {
    startY: 41,
    margin: { left: 12, right: 12 },
    theme: "grid",
    head: [["[SI] ACCIONES HABILITADAS PARA PRECEPTORES", "[NO] RESTRICCIONES Y RESGUARDOS"]],
    body: [
      [
        "1. Ingresar con cuenta Google @abc.gob.ar autorizada en tus cursos asignados (máx. 2) o suplencia.",
        "No podés modificar cursos asignados ni crear/suspender usuarios (exclusivo Conducción).",
      ],
      [
        "2. Tomar asistencia institucional diaria (Presente, Ausente, Tarde, Retiro, JUST, Todos Ausentes).",
        "No podés tomar asistencia por materia (exclusivo Docentes) ni editar sin Acceso Temporal otro curso.",
      ],
      [
        "3. Activar 'Acceso Temporal / Invitado' para cubrir la toma de lista de otro preceptor en el día.",
        "El acceso temporal queda auditado y limitado al día de la cobertura.",
      ],
      [
        "4. Registrar Eventos de Jornada (toda la escuela o por curso) autocompletando código SUSP (S/C).",
        "No podés acceder a la sección exclusiva 'Asistencia Docente' ni descargar su Informe Semanal PDF.",
      ],
      [
        "5. Registrar Presente / Ausente del docente por bloque horario desde la pantalla de Asistencia.",
        "No podés modificar horarios ni asignaciones de docentes en POFA.",
      ],
      [
        "6. Ejecutar 'Cierre de Registros' mensual (Escenarios A/B, desglose JUST, Altas/Bajas y PDF).",
        "No podés acceder a la sección 'Informes y PDF' globales (exclusivo Conducción).",
      ],
      [
        "7. Inscribir, actualizar y buscar estudiantes en Matriculación y Archivo Histórico (Legajo PDF).",
        "No tenés acceso a la Fuente de Datos Principal en Google Drive (exclusivo Conducción).",
      ],
      [
        "8. Consultar planillas de calificaciones (solo lectura) y descargar sábana por curso con inasistencias.",
        "No podés cargar ni modificar calificaciones de los estudiantes en planillas.",
      ],
      [
        "9. Definir trayectorias en EDTE y descargar Relevamiento de Adeudadas por curso (PDF / Excel).",
        "No podés ejecutar el Cierre de Ciclo Lectivo (sección exclusiva de Conducción).",
      ],
      [
        "10. Generar Actas Volantes (Todos los períodos) y descargar sus PDF oficiales.",
        "No podés calificar estudiantes dentro de las Actas Volantes de mesas examinadoras.",
      ],
      [
        "11. Buscar folios en Libro Matriz y editar únicamente N.° de Libro y N.° de Folio (c/ confirmación).",
        "No podés cargar materias/notas en Libro Matriz ni descargar el PDF Frente/Reverso.",
      ],
      [
        "12. Validar correos familiares, vincular estudiantes, enviar comunicados, derivar al EOE y subir PDF en Biblioteca (donde ves tu instructivo exclusivo Preceptor).",
        "No podés leer las intervenciones confidenciales del EOE ni editar el Calendario Escolar.",
      ],
      [
        "13. Consultar en modo solo lectura la sección 'Estudiantes PPI' (clasificación PPI/CUD/Desvinculado, Maestra Integradora, legajo, asistencia y trayectoria).",
        "No podés editar fichas PPI ni subir actividades específicas en 'Estudiantes PPI'.",
      ],
    ],
    headStyles: { fillColor: [17, 94, 89], textColor: [255, 255, 255], fontSize: 8.2 },
    styles: { fontSize: 7.7, cellPadding: 2.5, textColor: [15, 23, 42], lineColor: [203, 213, 225] },
    columnStyles: {
      0: { cellWidth: 94, fillColor: [248, 250, 252] },
      1: { cellWidth: 92, fillColor: [255, 241, 242] },
    },
  });

  const finalY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 220) + 8;
  doc.setFillColor(240, 253, 250);
  doc.setDrawColor(20, 184, 166);
  doc.roundedRect(12, finalY, pageW - 24, 20, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(17, 94, 89);
  doc.text("MESA DE AYUDA INSTITUCIONAL — E.E.S. N° 45", 16, finalY + 6.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(30, 41, 59);
  doc.text(
    "Ante cambios de cursos asignados, designación de suplentes de preceptoría o sincronización general de matrícula,\n" +
      "comunicate con Equipo de Conducción / Secretaría (WhatsApp Institucional: 11 7620-4464).",
    16,
    finalY + 12,
  );

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    drawFooter(doc, p, totalPages);
  }

  const outBytes = Buffer.from(doc.output("arraybuffer"));
  const outSecure = path.join(process.cwd(), "uploads", "instructivos", "Instructivo_Preceptor_EES45.pdf");
  const outRoot = path.resolve(process.cwd(), "..", "Instructivo_Preceptor_EES45.pdf");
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
