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
  // Banda superior institucional sutil (apto impresión, poco consumo de tinta)
  doc.setDrawColor(109, 40, 217); // Violeta docente (#6D28D9)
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

  doc.setTextColor(76, 29, 149);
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
  doc.text("Instructivo Oficial para Docentes — E.E.S. N° 45 (Almirante Brown · PBA) · Res. Conjunta 1650/24", 12, h - 8);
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
  doc.setDrawColor(139, 92, 246);
  doc.setLineWidth(0.4);
  doc.roundedRect(x, y, w, h, 2.5, 2.5, "FD");

  // Círculo numérico
  doc.setFillColor(109, 40, 217);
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
  doc.setFontSize(7.6);
  doc.setTextColor(51, 65, 85);
  const lines = doc.splitTextToSize(desc, w - 6);
  doc.text(lines, x + 3, y + 13.5);
}

function drawArrowRight(doc: jsPDF, x1: number, y: number, x2: number) {
  doc.setDrawColor(109, 40, 217);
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
  // PÁGINA 1: BIENVENIDA, ACCESO Y LOGIN + MAPA DE NAVEGACIÓN DOCENTE
  // ═══════════════════════════════════════════════════════════════════════
  drawHeader(
    doc,
    shield,
    "INSTRUCTIVO RÁPIDO PARA EL ROL DOCENTE",
    "Guía práctica de ingreso, navegación y operación diaria en la plataforma",
  );

  // Caja introductoria
  doc.setFillColor(245, 243, 255);
  doc.setDrawColor(167, 139, 250);
  doc.setLineWidth(0.35);
  doc.roundedRect(12, 33, pageW - 24, 18, 2.5, 2.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(76, 29, 149);
  doc.text("¿Qué es Gestión Escolar Integral?", 16, 39.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.2);
  doc.setTextColor(30, 41, 59);
  doc.text(
    "Es la plataforma institucional de la E.E.S. N° 45 para gestionar asistencia por materia, calificaciones (Res. 1650/24),\n" +
      "actas volantes, seguimiento de inclusión (PPI), actividades, comunicados individuales a familias, horarios y normativa.",
    16,
    44.5,
  );

  // Sección 1: Login y Acceso (Diagrama visual de 4 pasos)
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text("1. INGRESO Y PRIMER ACCESO A LA APLICACIÓN", 12, 59);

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
    "Abrí la app desde el navegador (PC o celular) o desde el ícono instalado (PWA).",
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
    "Hacé clic en 'Ingresar con Google' y elegí tu correo oficial @abc.gob.ar.",
  );
  drawArrowRight(doc, startX + 2 * boxW + gap + 0.5, stepY + boxH / 2, startX + 2 * (boxW + gap) - 0.5);

  drawStepBox(
    doc,
    startX + 2 * (boxW + gap),
    stepY,
    boxW,
    boxH,
    "3",
    "Validación activa",
    "El servidor verifica que tu correo esté autorizado por Conducción (POFA / Accesos).",
  );
  drawArrowRight(doc, startX + 3 * boxW + 2 * gap + 0.5, stepY + boxH / 2, startX + 3 * (boxW + gap) - 0.5);

  drawStepBox(
    doc,
    startX + 3 * (boxW + gap),
    stepY,
    boxW,
    boxH,
    "4",
    "Panel Docente",
    "Accedés directo a tu Tablero con tus cursos, materias y horarios asignados.",
  );

  // Nota importante sobre acceso
  doc.setFillColor(255, 251, 235);
  doc.setDrawColor(245, 158, 11);
  doc.roundedRect(12, 97, pageW - 24, 14, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(146, 64, 14);
  doc.text("IMPORTANTE SOBRE EL INGRESO:", 15, 102.5);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(69, 26, 3);
  doc.text(
    "Si tu cuenta @abc.gob.ar aún no figura habilitada, o si sos docente suplente recientemente designado, solicitá a\n" +
      "Conducción/Secretaría la carga de tu correo institucional en Administración Integral / POFA.",
    15,
    107,
  );

  // Sección 2: Esquema visual de la pantalla (Mockup didáctico)
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text("2. ¿CÓMO SE ORGANIZA TU PANTALLA?", 12, 120);

  // Dibujo esquemático de la interfaz web/móvil
  doc.setDrawColor(100, 116, 139);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(12, 123, pageW - 24, 58, 2.5, 2.5, "FD");

  // Barra lateral izquierda del mockup
  doc.setFillColor(245, 243, 255);
  doc.rect(12.5, 123.5, 48, 57, "F");
  doc.setDrawColor(203, 213, 225);
  doc.line(60.5, 123.5, 60.5, 180.5);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.8);
  doc.setTextColor(76, 29, 149);
  doc.text("MENÚ DOCENTE", 16, 129);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.1);
  doc.setTextColor(51, 65, 85);
  const menuItems = [
    "• Tablero Institucional",
    "• Asistencia (por Materia)",
    "• Calificaciones y Boletines",
    "• Actas Volantes",
    "• Horarios por Curso",
    "• Familias y Comunicados",
    "• Normativa (1650/24)",
    "• Biblioteca",
    "• Calendario Escolar",
    "• Asistente de Consultas",
  ];
  doc.text(menuItems, 16, 134.5);

  // Área principal del mockup
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.2);
  doc.setTextColor(15, 23, 42);
  doc.text("ÁREA PRINCIPAL — TABLERO DOCENTE (Ejemplo visual)", 64, 129);

  // 3 tarjetitas KPI simuladas
  const kpiTitles = ["Mis Materias", "Cursos a Cargo", "Períodos Abiertos"];
  const kpiVals = ["4 asignadas", "3 cursos", "1 abierto"];
  for (let i = 0; i < 3; i++) {
    const kx = 64 + i * 44;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(kx, 133, 41, 14, 1.5, 1.5, "FD");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(kpiTitles[i], kx + 3, 138);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(109, 40, 217);
    doc.text(kpiVals[i], kx + 3, 144);
  }

  // Botones de materias simulados
  doc.setFillColor(237, 233, 254);
  doc.setDrawColor(139, 92, 246);
  doc.roundedRect(64, 150, 63, 12, 1.5, 1.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.2);
  doc.setTextColor(76, 29, 149);
  doc.text("MATEMÁTICA — 3° A (Seleccionada)", 66.5, 155);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.5);
  doc.text("Lun 13:00-14:00 | Mié 14:10-15:10", 66.5, 159.5);

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(130, 150, 63, 12, 1.5, 1.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.2);
  doc.setTextColor(51, 65, 85);
  doc.text("MATEMÁTICA — 4° A", 132.5, 155);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.5);
  doc.text("Mar 13:00-15:10", 132.5, 159.5);

  // Nómina simulada con etiqueta PPI
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(64, 165, 129, 12, 1.5, 1.5, "FD");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.setTextColor(30, 41, 59);
  doc.text("Nómina filtrada:  1. AGUILO, Ciro   |   2. GÓMEZ, Sofía", 67, 170.5);
  doc.setFillColor(250, 232, 255);
  doc.setDrawColor(192, 38, 211);
  doc.roundedRect(137, 167.2, 10, 4.5, 1, 1, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.5);
  doc.setTextColor(162, 28, 175);
  doc.text("PPI", 142, 170.4, { align: "center" });
  doc.setFont("helvetica", "normal");
  doc.setTextColor(100, 116, 139);
  doc.text("(clic para ver proyecto)", 149, 170.5);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.2);
  doc.setTextColor(71, 85, 105);
  doc.text("En celulares Android, el menú aparece en la barra inferior táctil y podés trabajar incluso sin internet (Modo Offline).", 64, 179);

  // Resumen rápido de las primeras secciones
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text("3. GUÍA POR SECCIÓN (PARTE 1)", 12, 191);

  autoTable(doc, {
    startY: 194,
    margin: { left: 12, right: 12 },
    theme: "grid",
    head: [["Sección", "¿Para qué sirve y cómo se usa?"]],
    body: [
      [
        "Tablero Institucional",
        "Tu pantalla de inicio. Cada materia que dictás es un botón: al hacer clic se filtra la nómina de ese curso. Podés:\n" +
          "• Hacer clic en la etiqueta rosa 'PPI' junto a un estudiante para leer su Proyecto de Inclusión y descargar archivos del EOE.\n" +
          "• Hacer clic en 'Ver Trayectoria' para consultar (solo lectura) su recorrido académico.\n" +
          "• Enviar actividades o archivos adjuntos a un curso completo o a un estudiante puntual.",
      ],
      [
        "Asistencia\n(por Materia)",
        "Registrás Presente / Ausente / Tarde clase a clase únicamente en tus materias asignadas y en tu día y turno de horario.\n" +
          "• Podés anotar el tema desarrollado en la clase.\n" +
          "• Educación Física (contraturno): cada ausencia registrada computa automáticamente 0,5 inasistencia.\n" +
          "• Si un alumno superó 28 faltas institucionales, verás su indicador de control del 75% (las faltas JUST no lo perjudican).",
      ],
    ],
    headStyles: { fillColor: [109, 40, 217], textColor: [255, 255, 255], fontSize: 8.5 },
    styles: { fontSize: 7.9, cellPadding: 2.5, textColor: [15, 23, 42], lineColor: [203, 213, 225] },
    columnStyles: { 0: { cellWidth: 36, fontStyle: "bold", fillColor: [245, 243, 255] } },
  });

  // ═══════════════════════════════════════════════════════════════════════
  // PÁGINA 2: CALIFICACIONES (DIAGRAMA SECUENCIAL) + SECCIONES RESTANTES
  // ═══════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawHeader(
    doc,
    shield,
    "CALIFICACIONES, ACTAS VOLANTES Y DEMÁS SECCIONES",
    "Orden secuencial obligatorio (Res. 1650/24) y herramientas complementarias",
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text("4. CALIFICACIONES Y BOLETINES — FLUJO SECUENCIAL OBLIGATORIO", 12, 37);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  doc.text(
    "Solo podés cargar notas cuando el período esté ABIERTO por Conducción. Además, el sistema habilita las columnas\n" +
      "por estudiante siguiendo este orden exacto (si falta el paso previo, el casillero permanece bloqueado):",
    12,
    42.5,
  );

  // Diagrama visual de las 7 instancias secuenciales
  const flowItems = [
    { t: "1.° Preinforme", s: "TEA / TEP / TED\n(Inicial)" },
    { t: "1.° Cuatrimestre", s: "Nota 1 a 10\n(Aprueba 7-10)" },
    { t: "2.° Preinforme", s: "TEA / TEP / TED\n(Previo 2°C)" },
    { t: "2.° Cuatrimestre", s: "Nota 1 a 10\n(Aprueba 7-10)" },
    { t: "Intensif. 1.°C", s: "Solo si 1°C < 7\n(Bloq. si 7-10)" },
    { t: "Diciembre", s: "Si cursada < 7\n(Aprueba 4-10)" },
    { t: "Febrero", s: "Solo si Dic 1-3\n(Nota Final)" },
  ];

  const fw = 24;
  const fh = 22;
  const fgap = 2.6;
  const fx0 = 12;
  const fy = 52;

  for (let i = 0; i < flowItems.length; i++) {
    const fx = fx0 + i * (fw + fgap);
    doc.setFillColor(i === 4 || i === 5 || i === 6 ? 255 : 245, i === 4 || i === 5 || i === 6 ? 251 : 243, i === 4 || i === 5 || i === 6 ? 235 : 255);
    doc.setDrawColor(i >= 4 ? 217 : 109, i >= 4 ? 119 : 40, i >= 4 ? 6 : 217);
    doc.setLineWidth(0.35);
    doc.roundedRect(fx, fy, fw, fh, 1.8, 1.8, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.7);
    doc.setTextColor(15, 23, 42);
    doc.text(flowItems[i].t, fx + fw / 2, fy + 6, { align: "center" });

    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.2);
    doc.setTextColor(71, 85, 105);
    doc.text(flowItems[i].s, fx + fw / 2, fy + 12, { align: "center" });

    if (i < flowItems.length - 1) {
      drawArrowRight(doc, fx + fw + 0.3, fy + fh / 2, fx + fw + fgap - 0.3);
    }
  }

  // Reglas clave de cálculo
  doc.setFillColor(240, 253, 250);
  doc.setDrawColor(20, 184, 166);
  doc.roundedRect(12, 77, pageW - 24, 16, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.8);
  doc.setTextColor(17, 94, 89);
  doc.text("REGLAS IMPORTANTES DE LA PLANILLA:", 15, 82);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(19, 78, 74);
  doc.text(
    "• No hay compensación entre cuatrimestres y el promedio final es EXACTO (sin redondeo: ej. 7 y 8 = 7,50).\n" +
      "• En la planilla verás quiénes cursan por 1.ª vez, quiénes recursan y las 2 Tablas Resumen automáticas al pie (y en PDF).",
    15,
    86.5,
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text("5. GUÍA POR SECCIÓN (PARTE 2)", 12, 102);

  autoTable(doc, {
    startY: 105,
    margin: { left: 12, right: 12 },
    theme: "grid",
    head: [["Sección", "¿Para qué sirve y cómo se usa?"]],
    body: [
      [
        "Actas Volantes",
        "Sección independiente con 'Mis Actas de Mesas Asignadas'. Aparecen automáticamente los estudiantes que adeudan tu materia de años anteriores (ej.: si diste Matemática 3° y un alumno pasó a 4° adeudándola). Calificás mediante desplegable (1 a 10 o Ausente).",
      ],
      [
        "Horarios por Curso",
        "Consultá la grilla semanal (Lunes a Viernes) y contraturnos de todas las secciones de la escuela en modo lectura.",
      ],
      [
        "Familias y\nComunicados",
        "Podés enviar comunicados individuales a la familia de un estudiante puntual de tus cursos (seleccionando 1.° Curso -> 2.° Estudiante). Las familias verán que el mensaje fue enviado por el rol 'Docente', sin exponerse sus correos privados.",
      ],
      [
        "Normativa (1650/24)",
        "Acceso exclusivo para personal institucional: descargá la Res. Conjunta 1650/24, los Acuerdos de Convivencia (AIC EES45) y disposiciones.",
      ],
      [
        "Biblioteca",
        "Consultá y descargá material de estudio, libros y apuntes, o abrí los accesos directos a Educ.ar, Biblioteca Virtual EES 5 y Hacemos Escuela.",
      ],
      [
        "Calendario Escolar",
        "Consultá el Período Vigente Actual, la Línea de Tiempo anual y la Grilla Mensual (evaluaciones, intensificaciones, feriados y jornadas).",
      ],
      [
        "Asistente de\nConsultas",
        "Buscador en lenguaje natural para consultar rápidamente información académica habilitada de tus cursos.",
      ],
      [
        "Modo Offline (PWA)",
        "Si se corta internet en el aula podés seguir tomando lista o cargando notas: la app guarda todo en tu dispositivo y sincroniza automáticamente al volver la conexión (prevalece el último cambio sincronizado).",
      ],
    ],
    headStyles: { fillColor: [109, 40, 217], textColor: [255, 255, 255], fontSize: 8.5 },
    styles: { fontSize: 7.7, cellPadding: 2.3, textColor: [15, 23, 42], lineColor: [203, 213, 225] },
    columnStyles: { 0: { cellWidth: 36, fontStyle: "bold", fillColor: [245, 243, 255] } },
  });

  // ═══════════════════════════════════════════════════════════════════════
  // PÁGINA 3: LISTADO DETALLADO DE CAPACIDADES Y RESTRICCIONES DEL ROL
  // ═══════════════════════════════════════════════════════════════════════
  doc.addPage();
  drawHeader(
    doc,
    shield,
    "LISTADO COMPLETO DE ACCIONES Y RESTRICCIONES DEL DOCENTE",
    "Resumen operativo de permisos habilitados y resguardos de privacidad (Ley 25.326)",
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text("6. TODO LO QUE PODÉS HACER EN LA APP (Y LO QUE ESTÁ RESTRINGIDO)", 12, 37);

  autoTable(doc, {
    startY: 41,
    margin: { left: 12, right: 12 },
    theme: "grid",
    head: [["[SI] ACCIONES HABILITADAS PARA DOCENTES", "[NO] RESTRICCIONES Y RESGUARDOS"]],
    body: [
      [
        "1. Ingresar con cuenta Google institucional @abc.gob.ar autorizada.",
        "No pueden ingresar cuentas personales (@gmail.com) ni cuentas @abc no autorizadas.",
      ],
      [
        "2. Visualizar tus cursos, materias, días y horarios asignados en POFA.",
        "No podés ver nóminas ni datos personales de estudiantes de otros cursos.",
      ],
      [
        "3. Tomar asistencia por materia (incl. Educación Física contraturno = 0,5) y registrar tema de clase.",
        "Solo podés tomar lista en tus materias y dentro del día y turno correspondiente a tu horario.",
      ],
      [
        "4. Visualizar el indicador de control del 75% si un alumno supera las 28 faltas institucionales.",
        "No podés modificar la asistencia institucional diaria (exclusiva de Preceptoría).",
      ],
      [
        "5. Cargar valoraciones (TEA/TEP/TED), notas (1-10), intensificaciones y observaciones en tus materias.",
        "No podés calificar fuera de períodos abiertos ni saltear el orden secuencial obligatorio.",
      ],
      [
        "6. Consultar el Boletín individual de tus alumnos y exportar tu Planilla de Calificaciones a PDF.",
        "No podés editar notas de otros docentes ni acceder a la sección Informes Oficiales (Conducción).",
      ],
      [
        "7. Calificar mediante desplegable en 'Mis Actas Volantes' asignadas (adeudadas de años anteriores).",
        "La descarga PDF de Actas Volantes y del Libro Matriz está restringida a Preceptoría/Conducción.",
      ],
      [
        "8. Ver la etiqueta 'PPI' en tus alumnos con Proyecto de Inclusión y descargar su documentación del EOE.",
        "No podés acceder a las intervenciones confidenciales del EOE ni editar legajos.",
      ],
      [
        "9. Consultar (solo lectura) la trayectoria académica de los estudiantes de tus cursos.",
        "Solo podés definir trayectorias en EDTE si Conducción te habilita expresamente.",
      ],
      [
        "10. Subir y enviar actividades/archivos a todo un curso o a un estudiante específico.",
        "No podés enviar comunicados masivos institucionales a toda la escuela.",
      ],
      [
        "11. Enviar comunicados individuales a la familia de un estudiante de tus cursos (Curso -> Estudiante).",
        "No podés visualizar los correos electrónicos ni teléfonos privados de las familias.",
      ],
      [
        "12. Consultar Horarios por Curso, Normativa (1650/24 + AIC), Biblioteca (con tu instructivo exclusivo Docente), Calendario Escolar y trabajar Offline.",
        "Si un docente se encuentra en licencia con edición pausada por Conducción, el acceso pasa a solo lectura.",
      ],
      [
        "13. Acceder a la sección 'Estudiantes PPI' para consultar ficha pedagógica, Maestra Integradora, legajo/asistencia/trayectoria y subir actividades específicas.",
        "No podés editar la clasificación (PPI/CUD/Desvinculado) ni los datos de la ficha PPI (exclusivo EOE y Conducción).",
      ],
    ],
    headStyles: { fillColor: [76, 29, 149], textColor: [255, 255, 255], fontSize: 8.2 },
    styles: { fontSize: 7.8, cellPadding: 2.6, textColor: [15, 23, 42], lineColor: [203, 213, 225] },
    columnStyles: {
      0: { cellWidth: 94, fillColor: [248, 250, 252] },
      1: { cellWidth: 92, fillColor: [255, 241, 242] },
    },
  });

  const finalY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 220) + 8;
  doc.setFillColor(245, 243, 255);
  doc.setDrawColor(139, 92, 246);
  doc.roundedRect(12, finalY, pageW - 24, 20, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(76, 29, 149);
  doc.text("MESA DE AYUDA INSTITUCIONAL — E.E.S. N° 45", 16, finalY + 6.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(30, 41, 59);
  doc.text(
    "Ante dudas sobre asignación de cursos/horarios, habilitación de correo @abc.gob.ar, suplencias o apertura de períodos\n" +
      "de calificación, comunicate con Equipo de Conducción / Secretaría (WhatsApp Institucional: 11 7620-4464).",
    16,
    finalY + 12,
  );

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    drawFooter(doc, p, totalPages);
  }

  const outBytes = Buffer.from(doc.output("arraybuffer"));
  const outSecure = path.join(process.cwd(), "uploads", "instructivos", "Instructivo_Docente_EES45.pdf");
  const outRoot = path.resolve(process.cwd(), "..", "Instructivo_Docente_EES45.pdf");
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
