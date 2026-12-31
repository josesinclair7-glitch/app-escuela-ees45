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
  doc.setDrawColor(2, 132, 199); // Celeste / Azul claro Familias (#0284C7)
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

  doc.setTextColor(3, 105, 161);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("E.E.S. N° 45 — PORTAL DE FAMILIAS", textX, 12.5);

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
  doc.text("Instructivo para Familias — E.E.S. N° 45 (Longchamps · Almirante Brown) · WhatsApp: 11 7620-4464", 12, h - 8);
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
  doc.setFillColor(240, 249, 255);
  doc.setDrawColor(56, 189, 248);
  doc.setLineWidth(0.4);
  doc.roundedRect(x, y, w, h, 2.5, 2.5, "FD");

  doc.setFillColor(2, 132, 199);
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
  doc.setDrawColor(2, 132, 199);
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
  // PÁGINA 1: INGRESO, PRIMER ACCESO (AIC) Y ESQUEMA VISUAL DEL PORTAL
  // ═══════════════════════════════════════════════════════════════════════
  drawHeader(
    doc,
    shield,
    "INSTRUCTIVO PARA FAMILIAS Y RESPONSABLES",
    "Guía sencilla para consultar asistencia, boletines, comunicados, horarios y biblioteca",
  );

  doc.setFillColor(240, 249, 255);
  doc.setDrawColor(56, 189, 248);
  doc.setLineWidth(0.35);
  doc.roundedRect(12, 33, pageW - 24, 17, 2.5, 2.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(3, 105, 161);
  doc.text("Bienvenidos al Portal de Familias de la E.E.S. N° 45", 16, 39.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.1);
  doc.setTextColor(30, 41, 59);
  doc.text(
    "Desde tu celular o computadora podés seguir día a día la asistencia, descargar boletines en PDF, leer\n" +
      "comunicados de la escuela, conocer los horarios y docentes, y consultar el calendario escolar.",
    16,
    44.5,
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text("1. CÓMO INGRESAR POR PRIMERA VEZ", 12, 58);

  const boxW = 42;
  const boxH = 31;
  const gap = 6;
  const startX = 12;
  const stepY = 62;

  drawStepBox(
    doc,
    startX,
    stepY,
    boxW,
    boxH,
    "1",
    "Abrí la App",
    "Ingresá desde tu celular Android o navegador web al enlace de la escuela.",
  );
  drawArrowRight(doc, startX + boxW + 0.5, stepY + boxH / 2, startX + boxW + gap - 0.5);

  drawStepBox(
    doc,
    startX + (boxW + gap),
    stepY,
    boxW,
    boxH,
    "2",
    "Tu Correo",
    "Tocá 'Ingresar con Google' usando el correo que informaste en la escuela.",
  );
  drawArrowRight(doc, startX + 2 * boxW + gap + 0.5, stepY + boxH / 2, startX + 2 * (boxW + gap) - 0.5);

  drawStepBox(
    doc,
    startX + 2 * (boxW + gap),
    stepY,
    boxW,
    boxH,
    "3",
    "Aceptá los AIC",
    "Solo la 1.ª vez: descargá el PDF 'AIC EES45' y confirmá que estás de acuerdo.",
  );
  drawArrowRight(doc, startX + 3 * boxW + 2 * gap + 0.5, stepY + boxH / 2, startX + 3 * (boxW + gap) - 0.5);

  drawStepBox(
    doc,
    startX + 3 * (boxW + gap),
    stepY,
    boxW,
    boxH,
    "4",
    "¡Listo!",
    "Ya ves toda la info de tus hijos/as vinculados y recibís avisos al instante.",
  );

  // Esquema visual del Portal Móvil / Web para Familias
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text("2. ¿QUÉ VAS A ENCONTRAR EN TU PANTALLA?", 12, 102);

  doc.setDrawColor(100, 116, 139);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(12, 105, pageW - 24, 54, 2.5, 2.5, "FD");

  // Selector de hijos + WhatsApp
  doc.setFillColor(240, 249, 255);
  doc.setDrawColor(125, 211, 252);
  doc.roundedRect(16, 109, pageW - 32, 12, 1.5, 1.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.4);
  doc.setTextColor(3, 105, 161);
  doc.text("Si tenés más de un hijo/a:  [ Estudiante 1 (1° A) ]  [ Estudiante 2 (4° A) ]     |     Botón directo WhatsApp: 11 7620-4464", 19, 116.5);

  // Tarjetas de las 6 secciones
  const cards = [
    { t: "Inicio Familias", d: "Horarios, docentes y actividades." },
    { t: "Asistencia e Inasist.", d: "Barra de 28 faltas y PDF." },
    { t: "Comunicados", d: "Privados, de curso y escuela." },
    { t: "Calificaciones", d: "Boletín integral y descarga PDF." },
    { t: "Biblioteca", d: "AIC EES45, apuntes y sitios." },
    { t: "Calendario Escolar", d: "Actos, reuniones y evaluaciones." },
  ];
  for (let i = 0; i < cards.length; i++) {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const cx = 16 + col * 60;
    const cy = 124 + row * 16.5;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(186, 230, 253);
    doc.roundedRect(cx, cy, 57, 14, 1.5, 1.5, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.4);
    doc.setTextColor(2, 132, 199);
    doc.text(cards[i].t, cx + 3, cy + 5.5);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.7);
    doc.setTextColor(51, 65, 85);
    doc.text(cards[i].d, cx + 3, cy + 10.5);
  }

  // Guía por sección
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text("3. GUÍA RÁPIDA DE CADA SECCIÓN", 12, 169);

  autoTable(doc, {
    startY: 172,
    margin: { left: 12, right: 12 },
    theme: "grid",
    head: [["Sección del Menú", "¿Qué podés consultar y descargar?"]],
    body: [
      [
        "Inicio Familias",
        "Ves los datos de tu hijo/a, sus materias con los días, horarios y nombres de cada docente, las actividades o archivos enviados por los profesores y el botón directo al WhatsApp institucional (11 7620-4464).",
      ],
      [
        "Asistencia e\nInasistencias",
        "Consultás el acumulado anual con una barra visual hacia el tope de 28 faltas, el detalle día por día (Presente, Ausente, Justificada, Llegada Tarde 1/4, Contraturno 1/2 o Suspensión), la tabla del 75% por materia si supera 28 faltas, y el botón 'Descargar Resumen PDF'.",
      ],
      [
        "Comunicados",
        "Recibís en un solo lugar mensajes privados sobre tu hijo/a, avisos del curso y comunicados generales de la escuela. Cada mensaje muestra qué rol lo envió (Conducción, Preceptoría, EOE o Docente) y podés marcarlo como leído.",
      ],
      [
        "Calificaciones y\nBoletines",
        "Visualizás el Boletín Integral completo con todas las materias que cursa, recursa y mesas examinadoras en las que está inscripto, y descargás el Boletín oficial en PDF por período.",
      ],
      [
        "Biblioteca",
        "Descargás los Acuerdos Institucionales de Convivencia (AIC EES45), libros, apuntes y material de estudio, además de acceder con un clic a los portales oficiales Educ.ar, Biblioteca Virtual EES 5 y Hacemos Escuela.",
      ],
      [
        "Calendario Escolar",
        "Consultás el Período Vigente Actual, las fechas de inicio y fin de clases, receso invernal, períodos de evaluación, mesas de intensificación, actos escolares y reuniones con familias.",
      ],
    ],
    headStyles: { fillColor: [2, 132, 199], textColor: [255, 255, 255], fontSize: 8.5 },
    styles: { fontSize: 7.9, cellPadding: 2.5, textColor: [15, 23, 42], lineColor: [203, 213, 225] },
    columnStyles: { 0: { cellWidth: 38, fontStyle: "bold", fillColor: [240, 249, 255] } },
  });

  // ═══════════════════════════════════════════════════════════════════════
  // PÁGINA 2: LISTADO DETALLADO DE TODO LO QUE PODÉS HACER EN LA APP
  // ═══════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawHeader(
    doc,
    shield,
    "TODO LO QUE PODÉS HACER EN EL PORTAL DE FAMILIAS",
    "Resumen de herramientas disponibles para acompañar la trayectoria escolar",
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text("4. LISTADO DETALLADO DE FUNCIONES PARA FAMILIAS", 12, 37);

  autoTable(doc, {
    startY: 41,
    margin: { left: 12, right: 12 },
    theme: "grid",
    head: [["N°", "Acción disponible en el Portal de Familias"]],
    body: [
      ["1", "Ingresar de forma segura desde cualquier celular Android, tablet o computadora con tu cuenta Google validada por la escuela."],
      ["2", "Descargar y aceptar por única vez los Acuerdos Institucionales de Convivencia (AIC EES45) al ingresar por primera vez."],
      ["3", "Consultar en una misma cuenta a uno o varios hijos/as vinculados, alternando fácilmente entre cada estudiante."],
      ["4", "Ver en tiempo real la asistencia diaria y el historial completo del ciclo lectivo con el estado exacto de cada jornada."],
      ["5", "Seguir el indicador visual hacia el tope anual de 28 inasistencias (distinguiendo faltas justificadas e injustificadas)."],
      ["6", "Consultar la tabla de porcentaje de asistencia por asignatura (umbral del 75%) cuando se superen las 28 faltas institucionales."],
      ["7", "Descargar o imprimir el Resumen Oficial de Asistencia e Inasistencias en formato PDF."],
      ["8", "Recibir automáticamente en Comunicados los avisos por alcanzar los topes de 10, 20 o 28 inasistencias para acercarse a firmar el acta."],
      ["9", "Leer comunicados privados, del curso y generales, identificando siempre qué rol institucional los envió (Conducción, Preceptoría, EOE o Docente)."],
      ["10", "Marcar los comunicados como leídos y recibir notificaciones automáticas en tu celular y correo electrónico."],
      ["11", "Consultar las calificaciones actualizadas de tu hijo/a en el Boletín Integral (materias regulares, recursadas y mesas examinadoras)."],
      ["12", "Descargar en formato PDF el Boletín oficial con el encabezado e identificación de la E.E.S. N° 45."],
      ["13", "Conocer los días, horarios de cursada y nombres de los docentes de todas las materias del curso."],
      ["14", "Visualizar y descargar las actividades o archivos de estudio enviados por los docentes al curso o al estudiante."],
      ["15", "Descargar libros, apuntes, materiales pedagógicos y este Instructivo para Familias desde la Biblioteca digital, y abrir los sitios educativos recomendados."],
      ["16", "Consultar todas las fechas importantes del Calendario Escolar (evaluaciones, intensificaciones, actos y reuniones con familias)."],
      ["17", "Comunicarte directamente con la escuela tocando el acceso rápido a WhatsApp Institucional (11 7620-4464)."],
    ],
    headStyles: { fillColor: [2, 132, 199], textColor: [255, 255, 255], fontSize: 8.5 },
    styles: { fontSize: 8.0, cellPadding: 2.6, textColor: [15, 23, 42], lineColor: [203, 213, 225] },
    columnStyles: {
      0: { cellWidth: 12, halign: "center", fontStyle: "bold", fillColor: [240, 249, 255] },
      1: { cellWidth: 174 },
    },
  });

  const finalY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 220) + 8;
  doc.setFillColor(240, 253, 244);
  doc.setDrawColor(34, 197, 94);
  doc.roundedRect(12, finalY, pageW - 24, 22, 2.5, 2.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.8);
  doc.setTextColor(21, 128, 61);
  doc.text("CONTACTO DIRECTO CON LA ESCUELA — E.E.S. N° 45", 16, finalY + 7);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.2);
  doc.setTextColor(20, 83, 45);
  doc.text(
    "Si necesitás actualizar tu correo electrónico, vincular otro estudiante o realizar una consulta, escribinos por\n" +
      "WhatsApp Institucional al 11 7620-4464 o acercate al establecimiento (Monte Santiago 654, Longchamps).",
    16,
    finalY + 13,
  );

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    drawFooter(doc, p, totalPages);
  }

  const outBytes = Buffer.from(doc.output("arraybuffer"));
  const outSecure = path.join(process.cwd(), "uploads", "instructivos", "Instructivo_Familias_EES45.pdf");
  const outRoot = path.resolve(process.cwd(), "..", "Instructivo_Familias_EES45.pdf");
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
