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
  doc.setDrawColor(225, 29, 72); // Coral/Rosa EOE (#E11D48)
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

  doc.setTextColor(190, 18, 60);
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
  doc.text("Instructivo Oficial para EOE — E.E.S. N° 45 (Almirante Brown · PBA) · Ley 25.326 y Res. 1650/24", 12, h - 8);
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
  doc.setDrawColor(244, 63, 94);
  doc.setLineWidth(0.4);
  doc.roundedRect(x, y, w, h, 2.5, 2.5, "FD");

  doc.setFillColor(225, 29, 72);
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
  doc.setDrawColor(225, 29, 72);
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
  // PÁGINA 1: INGRESO, ESQUEMA VISUAL DEL PANEL EOE Y FLUJO DE ALERTAS
  // ═══════════════════════════════════════════════════════════════════════
  drawHeader(
    doc,
    shield,
    "INSTRUCTIVO RÁPIDO PARA EL ROL EOE",
    "Equipo de Orientación Escolar — Seguimiento de trayectorias, PPI, alertas e intervenciones",
  );

  doc.setFillColor(255, 241, 242);
  doc.setDrawColor(251, 113, 133);
  doc.setLineWidth(0.35);
  doc.roundedRect(12, 33, pageW - 24, 18, 2.5, 2.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(190, 18, 60);
  doc.text("¿Cuál es la función del EOE en la plataforma?", 16, 39.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.1);
  doc.setTextColor(30, 41, 59);
  doc.text(
    "Acompañás las trayectorias educativas con alertas tempranas de ausentismo (3+ consecutivas y topes 10/20/28),\n" +
      "derivaciones con Preceptoría, Proyectos de Inclusión (PPI) e intervenciones confidenciales protegidas (Ley 25.326).",
    16,
    44.5,
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text("1. INGRESO Y ACCESO CONFIDENCIAL", 12, 59);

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
    "Abrí la app desde PC, notebook, tablet o celular Android (funciona también Offline).",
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
    "Iniciá sesión con Google usando tu correo oficial @abc.gob.ar autorizado.",
  );
  drawArrowRight(doc, startX + 2 * boxW + gap + 0.5, stepY + boxH / 2, startX + 2 * (boxW + gap) - 0.5);

  drawStepBox(
    doc,
    startX + 2 * (boxW + gap),
    stepY,
    boxW,
    boxH,
    "3",
    "Acceso global",
    "Consultás las trayectorias y asistencia de los estudiantes de los 8 cursos.",
  );
  drawArrowRight(doc, startX + 3 * boxW + 2 * gap + 0.5, stepY + boxH / 2, startX + 3 * (boxW + gap) - 0.5);

  drawStepBox(
    doc,
    startX + 3 * (boxW + gap),
    stepY,
    boxW,
    boxH,
    "4",
    "Resguardo legal",
    "Tus intervenciones quedan cifradas y auditadas: solo las ven EOE y Conducción.",
  );

  // Esquema visual del Panel EOE
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text("2. ESQUEMA VISUAL: PANEL EOE Y SUS 4 PESTAÑAS", 12, 103);

  doc.setDrawColor(100, 116, 139);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(12, 106, pageW - 24, 66, 2.5, 2.5, "FD");

  // 4 Pestañas superiores del Panel EOE
  const eoeTabs = [
    "1. Alertas Ausentismo",
    "2. Derivaciones",
    "3. Proyectos Inclusión",
    "4. Intervenciones",
  ];
  for (let i = 0; i < eoeTabs.length; i++) {
    const tx = 16 + i * 44.5;
    doc.setFillColor(i === 0 ? 255 : 248, i === 0 ? 228 : 250, i === 0 ? 230 : 252);
    doc.setDrawColor(i === 0 ? 225 : 203, i === 0 ? 29 : 213, i === 0 ? 72 : 225);
    doc.roundedRect(tx, 110, 42.5, 8.5, 1.2, 1.2, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.7);
    doc.setTextColor(i === 0 ? 190 : 51, i === 0 ? 18 : 65, i === 0 ? 60 : 85);
    doc.text(eoeTabs[i], tx + 21.25, 115.5, { align: "center" });
  }

  // Filtros rápidos + Buscador
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(16, 121, pageW - 32, 13, 1.5, 1.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.1);
  doc.setTextColor(15, 23, 42);
  doc.text("Filtros rápidos:  [Todos]  [3+ Consecutivas]  [Acumulado 10+]  [Críticos 20+]  [Con PPI]   |   Buscador (sin acentos)", 19, 126.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.5);
  doc.setTextColor(71, 85, 105);
  doc.text("Botones en cada fila:  [Legajo / Tel.] (muestra celular familiar + Llamar/WhatsApp)   [Calendario]   [Derivar]", 19, 131.5);

  // Calendario Mensual Interactivo (Verde / Rojo / Amarillo)
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(16, 137, 88, 31, 1.5, 1.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.2);
  doc.setTextColor(15, 23, 42);
  doc.text("Calendario Mensual del Estudiante", 19, 142.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.6);
  doc.text("1.° Elegí Curso -> 2.° Elegí Estudiante:", 19, 147.5);

  const legend = [
    { lbl: "Verde = Presente", fill: [209, 250, 229] as [number, number, number] },
    { lbl: "Rojo = Ausente", fill: [254, 226, 226] as [number, number, number] },
    { lbl: "Amarillo = Tarde", fill: [254, 243, 199] as [number, number, number] },
  ];
  for (let i = 0; i < legend.length; i++) {
    const lx = 19 + i * 28;
    doc.setFillColor(...legend[i].fill);
    doc.setDrawColor(148, 163, 184);
    doc.roundedRect(lx, 151, 26, 8, 1, 1, "FD");
    doc.setFontSize(6.0);
    doc.setTextColor(15, 23, 42);
    doc.text(legend[i].lbl, lx + 13, 156, { align: "center" });
  }
  doc.setFontSize(6.3);
  doc.setTextColor(71, 85, 105);
  doc.text("Hacé clic en cualquier día para ver si fue justificada.", 19, 164.5);

  // Flujo PPI -> Docentes
  doc.setFillColor(253, 244, 255);
  doc.setDrawColor(192, 38, 211);
  doc.roundedRect(107, 137, 87, 31, 1.5, 1.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.2);
  doc.setTextColor(134, 25, 143);
  doc.text("Proyectos de Inclusión (Etiqueta PPI)", 110, 142.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.6);
  doc.setTextColor(51, 65, 85);
  doc.text(
    "• Marcás al alumno con PPI y subís su documentación.\n" +
      "• Se guarda en su Legajo y aparece la etiqueta clicable\n" +
      "  'PPI' para sus Docentes (nunca visible para Familias).",
    110,
    148.5,
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text("3. GUÍA POR SECCIÓN (PARTE 1)", 12, 182);

  autoTable(doc, {
    startY: 185,
    margin: { left: 12, right: 12 },
    theme: "grid",
    head: [["Sección", "¿Para qué sirve y cómo se usa?"]],
    body: [
      [
        "Panel EOE\n(4 Pestañas)",
        "1) Alertas de Ausentismo: detectá estudiantes con 3+ faltas consecutivas o acumulado 10/20/28, abrí su Legajo / Tel. familiar (Llamar o WhatsApp) y revisá su Calendario Mensual.\n" +
          "2) Derivaciones: recibí derivaciones de Preceptoría/Conducción, respondé y actualizá su estado.\n" +
          "3) Proyectos de Inclusión: activá la marca PPI y subí informes para Docentes.\n" +
          "4) Intervenciones Confidenciales: registrá entrevistas, reuniones, acuerdos y estrategias.",
      ],
      [
        "Tablero Institucional",
        "Visualizás matrícula, gráficos de asistencia por turno, docentes ausentes y podés hacer clic en cualquier curso para abrir su resumen estadístico completo (incl. cantidad de PPI).",
      ],
    ],
    headStyles: { fillColor: [225, 29, 72], textColor: [255, 255, 255], fontSize: 8.5 },
    styles: { fontSize: 7.9, cellPadding: 2.5, textColor: [15, 23, 42], lineColor: [203, 213, 225] },
    columnStyles: { 0: { cellWidth: 38, fontStyle: "bold", fillColor: [255, 241, 242] } },
  });

  // ═══════════════════════════════════════════════════════════════════════
  // PÁGINA 2: GUÍA POR SECCIÓN (PARTE 2) + CONFIDENCIALIDAD
  // ═══════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawHeader(
    doc,
    shield,
    "BOLETINES, TRAYECTORIAS, LEGAJOS Y COMUNICACIÓN",
    "Alcance operativo del EOE y resguardos de privacidad en la plataforma",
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
        "Buscá estudiantes activos o archivados (por Apellido, Nombre, DNI o Legajo) para consultar su trayectoria completa y descargar su Legajo PDF. (No incluye acceso a Google Drive).",
      ],
      [
        "Calificaciones y\nBoletines",
        "Acceso EXCLUSIVO a la vista de Boletín Individual (seleccionando 1.° Curso -> 2.° Estudiante). Las planillas generales de curso están restringidas.",
      ],
      [
        "Consola EDTE\n(Trayectorias)",
        "Acceso EXCLUSIVO a la vista de Trayectorias por curso/estudiante y descarga de Relevamiento de Materias Adeudadas (sin acceso a Actas Volantes ni Cierre de Ciclo).",
      ],
      [
        "Familias y\nComunicados",
        "Validá o corregí responsables y correos familiares en tabla por curso, y enviá comunicados individuales a la familia de un estudiante puntual (1.° Curso -> 2.° Estudiante).",
      ],
      [
        "Horarios, Biblioteca,\nCalendario y Asistente",
        "Consultá la grilla semanal de horarios por curso, descargá material pedagógico en Biblioteca, revisá el Calendario Escolar y usá el Asistente en lenguaje natural.",
      ],
      [
        "Consulta Histórica y\nModo Offline (PWA)",
        "En Panel EOE podés seleccionar Ciclos Lectivos anteriores en modo solo lectura (intervenciones visibles solo para EOE y Conducción). Además podés trabajar sin internet (Modo Offline).",
      ],
    ],
    headStyles: { fillColor: [225, 29, 72], textColor: [255, 255, 255], fontSize: 8.5 },
    styles: { fontSize: 7.9, cellPadding: 2.5, textColor: [15, 23, 42], lineColor: [203, 213, 225] },
    columnStyles: { 0: { cellWidth: 38, fontStyle: "bold", fillColor: [255, 241, 242] } },
  });

  const afterT2 = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 160) + 8;
  doc.setFillColor(255, 241, 242);
  doc.setDrawColor(225, 29, 72);
  doc.roundedRect(12, afterT2, pageW - 24, 24, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.3);
  doc.setTextColor(190, 18, 60);
  doc.text("ALERTAS AUTOMÁTICAS Y PROTECCIÓN DE DATOS (LEY 25.326):", 15, afterT2 + 6);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.7);
  doc.setTextColor(30, 41, 59);
  doc.text(
    "• Umbrales 10, 20 y 28 inasistencias: recibís notificación automática en tiempo real junto con Conducción, Preceptores y EDTE.\n" +
      "• Desplegables optimizados: en todo el Panel EOE primero elegís el Curso para cargar únicamente los estudiantes de esa sección.\n" +
      "• Confidencialidad estricta: las intervenciones del EOE jamás se muestran a Docentes, Preceptores ni Familias.",
    15,
    afterT2 + 11.5,
  );

  // ═══════════════════════════════════════════════════════════════════════
  // PÁGINA 3: LISTADO DETALLADO DE ACCIONES Y RESTRICCIONES DEL EOE
  // ═══════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawHeader(
    doc,
    shield,
    "LISTADO COMPLETO DE ACCIONES Y RESTRICCIONES DEL EOE",
    "Resumen operativo de permisos habilitados y límites de acceso",
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text("5. TODO LO QUE PODÉS HACER EN LA APP (Y LO QUE ESTÁ RESTRINGIDO)", 12, 37);

  autoTable(doc, {
    startY: 41,
    margin: { left: 12, right: 12 },
    theme: "grid",
    head: [["[SI] ACCIONES HABILITADAS PARA EOE", "[NO] RESTRICCIONES Y RESGUARDOS"]],
    body: [
      [
        "1. Ingresar con cuenta Google institucional @abc.gob.ar autorizada.",
        "No pueden ingresar cuentas personales ni cuentas @abc no habilitadas por Conducción.",
      ],
      [
        "2. Consultar la base de datos de ausentismo de toda la escuela (filtros rápidos y buscador).",
        "No podés tomar asistencia diaria ni por materia (exclusivo Preceptoría / Docentes).",
      ],
      [
        "3. Visualizar el Calendario Mensual interactivo (Verde/Rojo/Amarillo) por estudiante.",
        "No podés modificar registros de asistencia ya cargados.",
      ],
      [
        "4. Abrir Legajo rápido y teléfonos familiares (Llamar / WhatsApp) desde cada alerta.",
        "Tenés bloqueado el acceso y descarga a la carpeta de Google Drive (Matriculador / Accesos).",
      ],
      [
        "5. Recibir, gestionar y responder derivaciones enviadas por Preceptoría y Conducción.",
        "No podés acceder a la sección Asistencia Docente ni a Informes PDF globales.",
      ],
      [
        "6. Marcar Proyectos de Inclusión (PPI) y subir documentación pedagógica para los Docentes.",
        "La etiqueta PPI y su documentación nunca se muestran al rol Familias.",
      ],
      [
        "7. Registrar y consultar Intervenciones Confidenciales (entrevistas, acuerdos, seguimiento).",
        "Las intervenciones confidenciales solo son visibles para EOE y Conducción (incluso en histórico).",
      ],
      [
        "8. Consultar el Boletín Individual de cualquier estudiante (1.° Curso -> 2.° Estudiante).",
        "No podés abrir planillas generales de curso ni editar calificaciones.",
      ],
      [
        "9. Consultar Trayectorias en Consola EDTE y descargar Relevamiento de Adeudadas.",
        "No podés acceder a Actas Volantes, Libro Matriz ni al Cierre de Ciclo Lectivo.",
      ],
      [
        "10. Validar/corregir correos familiares y enviar comunicados individuales a familias.",
        "No podés emitir comunicados globales a toda la institución (exclusivo Conducción).",
      ],
      [
        "11. Consultar Horarios por Curso, Biblioteca (con tu instructivo exclusivo EOE), Calendario Escolar, Estadísticas por curso y Modo Offline.",
        "No podés acceder a la sección Normativa ni editar el Calendario Escolar o POFA.",
      ],
      [
        "12. Gestionar 'Estudiantes PPI': incorporar/clasificar (PPI, CUD o Desvinculado), cargar info pedagógica y Maestra Integradora (nombre, contacto, días y horarios), con sincronización de legajo, asistencia y trayectoria.",
        "No podés descargar archivos de la carpeta de Drive de accesos/matriculador ni editar calificaciones.",
      ],
    ],
    headStyles: { fillColor: [190, 18, 60], textColor: [255, 255, 255], fontSize: 8.2 },
    styles: { fontSize: 7.8, cellPadding: 2.6, textColor: [15, 23, 42], lineColor: [203, 213, 225] },
    columnStyles: {
      0: { cellWidth: 94, fillColor: [248, 250, 252] },
      1: { cellWidth: 92, fillColor: [255, 241, 242] },
    },
  });

  const finalY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 220) + 8;
  doc.setFillColor(255, 241, 242);
  doc.setDrawColor(244, 63, 94);
  doc.roundedRect(12, finalY, pageW - 24, 20, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(190, 18, 60);
  doc.text("MESA DE AYUDA INSTITUCIONAL — E.E.S. N° 45", 16, finalY + 6.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(30, 41, 59);
  doc.text(
    "Ante consultas sobre habilitación de usuarios EOE, actualización de legajos o articulación institucional,\n" +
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
  const outSecure = path.join(process.cwd(), "uploads", "instructivos", "Instructivo_EOE_EES45.pdf");
  const outRoot = path.resolve(process.cwd(), "..", "Instructivo_EOE_EES45.pdf");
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
