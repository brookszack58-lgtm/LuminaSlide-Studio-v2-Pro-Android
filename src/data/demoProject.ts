import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  createId,
  type ProjectData,
  type Slide,
  type TextLayer,
} from '../types/studio';

function paintEditorialBackdrop(
  variant: 'obsidian-arch' | 'night-horizon' | 'warm-gallery' | 'ocr-sample-slide'
): string {
  const c = document.createElement('canvas');
  c.width = CANVAS_WIDTH;
  c.height = CANVAS_HEIGHT;
  const ctx = c.getContext('2d')!;

  if (variant === 'obsidian-arch') {
    const bg = ctx.createLinearGradient(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    bg.addColorStop(0, '#0B0D12');
    bg.addColorStop(0.55, '#171310');
    bg.addColorStop(1, '#2B2114');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    const orb = ctx.createRadialGradient(1420, 460, 40, 1420, 460, 620);
    orb.addColorStop(0, 'rgba(227, 186, 104, 0.52)');
    orb.addColorStop(0.32, 'rgba(180, 128, 48, 0.24)');
    orb.addColorStop(0.7, 'rgba(84, 58, 22, 0.08)');
    orb.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = orb;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    for (let i = 0; i < 4; i++) {
      ctx.save();
      ctx.strokeStyle = `rgba(212, 168, 83, ${0.18 - i * 0.032})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(1420, 560, 200 + i * 95, Math.PI, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    const floor = ctx.createLinearGradient(0, 740, 0, CANVAS_HEIGHT);
    floor.addColorStop(0, 'rgba(212, 168, 83, 0.09)');
    floor.addColorStop(1, 'rgba(6, 7, 10, 0.92)');
    ctx.fillStyle = floor;
    ctx.fillRect(0, 740, CANVAS_WIDTH, CANVAS_HEIGHT - 740);

    ctx.fillStyle = 'rgba(241, 245, 249, 0.34)';
    ctx.font = '600 22px Inter, sans-serif';
    ctx.fillText('NotebookLM · Borrador v0', 1595, 1034);
  } else if (variant === 'night-horizon') {
    const bg = ctx.createLinearGradient(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    bg.addColorStop(0, '#060A13');
    bg.addColorStop(0.55, '#0F1C30');
    bg.addColorStop(1, '#1A3656');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    const beam = ctx.createRadialGradient(1380, 240, 20, 1260, 420, 760);
    beam.addColorStop(0, 'rgba(56, 189, 248, 0.34)');
    beam.addColorStop(0.42, 'rgba(30, 88, 148, 0.18)');
    beam.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = beam;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    const layers = [
      { y: 690, amp: 55, col: 'rgba(11, 22, 38, 0.72)' },
      { y: 780, amp: 40, col: 'rgba(7, 14, 24, 0.88)' },
      { y: 880, amp: 24, col: 'rgba(4, 8, 15, 0.96)' },
    ];
    for (const l of layers) {
      ctx.beginPath();
      ctx.moveTo(0, CANVAS_HEIGHT);
      for (let x = 0; x <= CANVAS_WIDTH; x += 64) {
        const y = l.y + Math.sin(x * 0.004 + l.y) * l.amp + Math.cos(x * 0.009) * (l.amp * 0.35);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(CANVAS_WIDTH, CANVAS_HEIGHT);
      ctx.closePath();
      ctx.fillStyle = l.col;
      ctx.fill();
    }

    ctx.save();
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = '#BAE6FD';
    ctx.beginPath();
    ctx.moveTo(1180, 0);
    ctx.lineTo(1560, 0);
    ctx.lineTo(1040, CANVAS_HEIGHT);
    ctx.lineTo(680, CANVAS_HEIGHT);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  } else if (variant === 'warm-gallery') {
    const bg = ctx.createLinearGradient(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    bg.addColorStop(0, '#1B1612');
    bg.addColorStop(0.5, '#2E2319');
    bg.addColorStop(1, '#120F0D');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    const lamp = ctx.createRadialGradient(960, 180, 30, 960, 420, 820);
    lamp.addColorStop(0, 'rgba(232, 200, 152, 0.35)');
    lamp.addColorStop(0.45, 'rgba(154, 112, 68, 0.14)');
    lamp.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = lamp;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    for (let x = 120; x < CANVAS_WIDTH; x += 120) {
      ctx.strokeStyle = 'rgba(230, 205, 168, 0.05)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, CANVAS_HEIGHT);
      ctx.stroke();
    }
  } else {
    // Realistic split-panel NotebookLM slide: cream text column (left) + dark prism artwork (right)
    ctx.fillStyle = '#F2EBDC';
    ctx.fillRect(0, 0, 960, CANVAS_HEIGHT);

    // Right dark artwork panel with golden prism illustration
    const rightBg = ctx.createLinearGradient(960, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    rightBg.addColorStop(0, '#0C1118');
    rightBg.addColorStop(0.55, '#14202E');
    rightBg.addColorStop(1, '#070A0F');
    ctx.fillStyle = rightBg;
    ctx.fillRect(960, 0, 960, CANVAS_HEIGHT);

    const beam = ctx.createRadialGradient(1440, 500, 20, 1440, 500, 440);
    beam.addColorStop(0, 'rgba(227, 186, 104, 0.45)');
    beam.addColorStop(0.5, 'rgba(180, 128, 48, 0.15)');
    beam.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = beam;
    ctx.fillRect(960, 0, 960, CANVAS_HEIGHT);

    // Diagonal light ray through prism
    ctx.save();
    ctx.strokeStyle = 'rgba(246, 224, 168, 0.72)';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(960, 220);
    ctx.lineTo(1440, 520);
    ctx.lineTo(1920, 680);
    ctx.stroke();
    ctx.restore();

    // Stylized crystalline prism
    ctx.save();
    ctx.fillStyle = 'rgba(235, 220, 185, 0.16)';
    ctx.strokeStyle = 'rgba(246, 224, 168, 0.65)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(1440, 300);
    ctx.lineTo(1650, 690);
    ctx.lineTo(1230, 690);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Left column crisp typography
    ctx.fillStyle = '#14171D';
    ctx.font = 'bold 76px Georgia, serif';
    ctx.fillText('Todo lo del Padre', 110, 200);
    ctx.fillText('es Mío', 110, 290);

    ctx.fillStyle = '#1E242E';
    ctx.font = '400 32px Arial, sans-serif';
    ctx.fillText('1.  El Padre y el Hijo comparten un mismo', 110, 420);
    ctx.fillText('    Espíritu de verdad y propósito.', 110, 466);

    ctx.fillText('2.  Ese Espíritu revela con claridad lo que', 110, 560);
    ctx.fillText('    permanece firme en el tiempo.', 110, 606);

    ctx.fillText('3.  La sencillez visual multiplica el alcance', 110, 700);
    ctx.fillText('    de cada palabra compartida.', 110, 746);

    ctx.fillStyle = '#2B323E';
    ctx.font = 'italic 30px Georgia, serif';
    ctx.fillText('«Mas nosotros tenemos la mente de Cristo.»', 110, 910);
    ctx.fillText('— 1 Corintios 2:16', 110, 954);
  }

  return c.toDataURL('image/jpeg', 0.94);
}

export function createDefaultTextLayer(
  role: TextLayer['role'],
  overrides?: Partial<TextLayer>
): TextLayer {
  const base: TextLayer = {
    id: createId('txt'),
    type: 'text',
    role,
    name: 'Texto',
    text: 'Escribe tu texto aquí',
    x: 160,
    y: 300,
    width: 780,
    rotation: 0,
    opacity: 1,
    locked: false,
    visible: true,
    blendMode: 'source-over',
    buildStep: 0,
    fontFamily: 'Inter',
    fontSize: 42,
    fontWeight: 500,
    fontStyle: 'normal',
    uppercase: false,
    align: 'left',
    lineHeight: 1.25,
    letterSpacing: 0,
    color: '#F1F5F9',
    shadowEnabled: true,
    shadowColor: '#000000',
    shadowBlur: 18,
    shadowOffsetX: 0,
    shadowOffsetY: 6,
    outlineEnabled: false,
    outlineColor: '#090B0E',
    outlineWidth: 2,
    bgEnabled: false,
    bgColor: '#11141A',
    bgOpacity: 0.65,
    bgRadius: 16,
    bgPadding: 28,
    bgBorderColor: 'rgba(255,255,255,0.16)',
    bgBorderWidth: 1,
  };

  if (role === 'title') {
    return {
      ...base,
      name: 'Título editorial',
      text: 'Una nueva mirada editorial',
      fontFamily: 'Playfair Display',
      fontSize: 92,
      fontWeight: 700,
      lineHeight: 1.06,
      letterSpacing: -1.2,
      width: 1120,
      ...overrides,
    };
  }
  if (role === 'subtitle') {
    return {
      ...base,
      name: 'Subtítulo',
      text: 'Transforma borradores estáticos en presentaciones memorables',
      fontFamily: 'Inter',
      fontSize: 34,
      fontWeight: 400,
      color: '#CBD5E1',
      lineHeight: 1.4,
      width: 920,
      ...overrides,
    };
  }
  if (role === 'giant-anchor') {
    return {
      ...base,
      name: 'Palabra Ancla Gigante',
      text: 'CLARIDAD',
      fontFamily: 'Cinzel',
      fontSize: 168,
      fontWeight: 700,
      uppercase: true,
      letterSpacing: 8,
      lineHeight: 1,
      color: '#D4A853',
      opacity: 0.92,
      width: 1480,
      shadowBlur: 32,
      ...overrides,
    };
  }
  if (role === 'quote') {
    return {
      ...base,
      name: 'Cita destacada',
      text: '“La verdadera elegancia no consiste en añadir elementos, sino en dejar respirar lo esencial.”',
      fontFamily: 'Cormorant Garamond',
      fontSize: 48,
      fontStyle: 'italic',
      fontWeight: 600,
      color: '#F8FAFC',
      lineHeight: 1.32,
      width: 1100,
      bgEnabled: true,
      bgColor: '#0F141E',
      bgOpacity: 0.62,
      bgRadius: 20,
      bgPadding: 40,
      bgBorderColor: '#D4A853',
      bgBorderWidth: 1.5,
      ...overrides,
    };
  }
  if (role === 'paragraph-num') {
    const num = overrides?.badgeNumber ?? 1;
    return {
      ...base,
      name: `Párrafo ${num}.`,
      text: `${num}.`,
      fontFamily: 'Montserrat',
      fontSize: 44,
      fontWeight: 700,
      align: 'center',
      color: '#090B0E',
      width: 92,
      lineHeight: 1.05,
      shadowEnabled: false,
      bgEnabled: true,
      bgColor: '#D4A853',
      bgOpacity: 0.96,
      bgRadius: 999,
      bgPadding: 18,
      bgBorderColor: '#F6E0A8',
      bgBorderWidth: 1,
      badgeNumber: num,
      ...overrides,
    };
  }
  if (role === 'kicker') {
    return {
      ...base,
      name: 'Etiqueta / Kicker',
      text: 'SECCIÓN PRINCIPAL',
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 24,
      fontWeight: 700,
      uppercase: true,
      letterSpacing: 4,
      lineHeight: 1.1,
      color: '#D4A853',
      width: 460,
      shadowEnabled: false,
      bgEnabled: true,
      bgColor: '#0E1117',
      bgOpacity: 0.78,
      bgRadius: 999,
      bgPadding: 18,
      bgBorderColor: '#D4A853',
      bgBorderWidth: 1.5,
      ...overrides,
    };
  }
  if (role === 'kpi-stat') {
    return {
      ...base,
      name: 'Dato KPI Gigante',
      text: '94%',
      fontFamily: 'Bebas Neue',
      fontSize: 164,
      fontWeight: 400,
      lineHeight: 0.95,
      letterSpacing: 2,
      color: '#D4A853',
      width: 520,
      shadowBlur: 28,
      ...overrides,
    };
  }
  if (role === 'callout') {
    return {
      ...base,
      name: 'Nota Destacada',
      text: 'Idea clave para recordar en esta lámina.',
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 32,
      fontWeight: 500,
      lineHeight: 1.35,
      color: '#F1F5F9',
      width: 720,
      shadowEnabled: false,
      bgEnabled: true,
      bgColor: '#0F172A',
      bgOpacity: 0.82,
      bgRadius: 16,
      bgPadding: 28,
      bgBorderColor: '#38BDF8',
      bgBorderWidth: 2,
      ...overrides,
    };
  }
  if (role === 'lower-third') {
    return {
      ...base,
      name: 'Cintillo Ponente',
      text: 'Nombre del Ponente · Director Creativo',
      fontFamily: 'Outfit',
      fontSize: 30,
      fontWeight: 600,
      lineHeight: 1.2,
      letterSpacing: 0.5,
      color: '#F8FAFC',
      x: 120,
      y: 880,
      width: 760,
      shadowEnabled: false,
      bgEnabled: true,
      bgColor: '#0B0F19',
      bgOpacity: 0.86,
      bgRadius: 14,
      bgPadding: 22,
      bgBorderColor: '#D4A853',
      bgBorderWidth: 2,
      ...overrides,
    };
  }
  if (role === 'signature') {
    return {
      ...base,
      name: 'Firma Editorial',
      text: 'Firma Editorial',
      fontFamily: 'Great Vibes',
      fontSize: 76,
      fontWeight: 400,
      lineHeight: 1.15,
      color: '#F3CF86',
      width: 560,
      shadowBlur: 18,
      ...overrides,
    };
  }
  if (role === 'chapter-tag') {
    return {
      ...base,
      name: 'Etiqueta Capítulo',
      text: 'CAPÍTULO 01 · VISIÓN 2026',
      fontFamily: 'Italiana',
      fontSize: 28,
      fontWeight: 400,
      uppercase: true,
      letterSpacing: 6,
      lineHeight: 1.15,
      color: '#E2E8F0',
      width: 680,
      shadowBlur: 10,
      ...overrides,
    };
  }
  if (role === 'minimal-quote') {
    return {
      ...base,
      name: 'Cita Pura Editorial',
      text: '“Menos ruido visual, más fuerza en cada palabra.”',
      fontFamily: 'Bodoni Moda',
      fontSize: 52,
      fontWeight: 500,
      fontStyle: 'italic',
      lineHeight: 1.28,
      color: '#F8FAFC',
      width: 1060,
      bgEnabled: false,
      shadowBlur: 20,
      ...overrides,
    };
  }
  if (role === 'bullet-list') {
    return {
      ...base,
      name: 'Lista Editorial',
      text: '• Primer punto clave de la exposición\n• Segundo argumento con datos claros\n• Conclusión directa para tu audiencia',
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 34,
      fontWeight: 500,
      lineHeight: 1.45,
      color: '#F1F5F9',
      width: 880,
      shadowBlur: 14,
      ...overrides,
    };
  }
  if (role === 'impact-banner') {
    return {
      ...base,
      name: 'Banner de Impacto',
      text: 'IDEA CLAVE',
      fontFamily: 'Anton',
      fontSize: 84,
      fontWeight: 400,
      uppercase: true,
      letterSpacing: 3,
      align: 'center',
      lineHeight: 1.05,
      color: '#090B0E',
      width: 620,
      shadowEnabled: false,
      bgEnabled: true,
      bgColor: '#D4A853',
      bgOpacity: 0.96,
      bgRadius: 14,
      bgPadding: 26,
      bgBorderColor: '#FDE68A',
      bgBorderWidth: 0,
      ...overrides,
    };
  }
  return { ...base, ...overrides };
}

export function createDemoProject(): ProjectData {
  const slide1: Slide = {
    id: createId('slide'),
    title: 'Portada · El Arte de Narrar',
    backgroundColor: '#0B0D12',
    baseImageSrc: paintEditorialBackdrop('obsidian-arch'),
    naturalWidth: CANVAS_WIDTH,
    naturalHeight: CANVAS_HEIGHT,
    adjustments: {
      brightness: -4,
      contrast: 16,
      saturation: -6,
      temperature: 14,
      sharpness: 14,
      vignette: 42,
      grain: 12,
      presetId: 'obsidiana-oro',
      panX: 0,
      panY: 0,
      zoom: 1,
      fitMode: 'cover',
    },
    scrim: {
      direction: 'left',
      tone: 'dark',
      intensity: 58,
    },
    retouchOps: [
      {
        id: createId('op'),
        kind: 'smart-patch-rect',
        x: 1580,
        y: 1002,
        width: 315,
        height: 52,
        feather: 8,
      },
    ],
    layers: [
      {
        id: createId('shp'),
        type: 'shape',
        shapeKind: 'divider',
        name: 'Línea dorada',
        x: 140,
        y: 266,
        width: 112,
        height: 4,
        rotation: 0,
        opacity: 1,
        locked: false,
        visible: true,
        blendMode: 'source-over',
        buildStep: 0,
        fill: '#D4A853',
        fillOpacity: 1,
        stroke: '#D4A853',
        strokeWidth: 0,
        cornerRadius: 2,
      },
      createDefaultTextLayer('subtitle', {
        name: 'Sobretítulo',
        text: 'CONFERENCIA ANUAL DE DISEÑO & COMUNICACIÓN',
        x: 140,
        y: 214,
        width: 920,
        fontFamily: 'Montserrat',
        fontSize: 22,
        fontWeight: 600,
        letterSpacing: 4,
        color: '#D4A853',
      }),
      createDefaultTextLayer('title', {
        name: 'Título Principal',
        text: 'De borradores estáticos\na narrativas inolvidables',
        x: 140,
        y: 300,
        width: 1080,
        fontSize: 96,
        lineHeight: 1.08,
      }),
      createDefaultTextLayer('subtitle', {
        name: 'Bajada',
        text: 'Retoca fondos con parches locales, controla cada detalle tipográfico, domina tu guion numerado y exporta un PowerPoint totalmente editable.',
        x: 140,
        y: 560,
        width: 820,
        fontSize: 30,
        color: '#CBD5E1',
      }),
      {
        id: createId('shp'),
        type: 'shape',
        shapeKind: 'rect',
        name: 'Pill Etiqueta Demo',
        x: 140,
        y: 742,
        width: 390,
        height: 58,
        rotation: 0,
        opacity: 1,
        locked: false,
        visible: true,
        blendMode: 'source-over',
        buildStep: 0,
        fill: '#181C24',
        fillOpacity: 0.72,
        stroke: '#D4A853',
        strokeWidth: 1.5,
        cornerRadius: 29,
      },
      createDefaultTextLayer('body', {
        name: 'Etiqueta sello',
        text: 'MARCA DE AGUA LIMPIADA LOCALMENTE',
        x: 158,
        y: 758,
        width: 356,
        fontFamily: 'Montserrat',
        fontSize: 16,
        fontWeight: 600,
        letterSpacing: 1.8,
        align: 'center',
        color: '#E3BA68',
        shadowEnabled: false,
      }),
    ],
    script: [
      {
        id: createId('p'),
        text: 'Buenos días a todos. [Pausa 2s] Antes de empezar, observa la esquina inferior derecha de esta lámina: originalmente tenía una marca de agua de borrador y la limpiamos al instante sin salir del editor.',
      },
      {
        id: createId('p'),
        text: 'Hoy vamos a demostrar cómo transformar cualquier presentación estática en una experiencia visual y oral de nivel cinematográfico. [Pregunta a la sala] ¿Cuántos han perdido horas rehaciendo diapositivas con texto mal escrito?',
      },
      {
        id: createId('p'),
        text: 'A lo largo de las próximas láminas verás la estructura exacta: limpieza OCR local, recorrido de cámara 2.5D, foco escénico y un guion sincronizado. [Señala pantalla]',
      },
    ],
  };

  const slide2: Slide = {
    id: createId('slide'),
    title: 'Principio · Palabra Ancla',
    backgroundColor: '#060A13',
    baseImageSrc: paintEditorialBackdrop('night-horizon'),
    naturalWidth: CANVAS_WIDTH,
    naturalHeight: CANVAS_HEIGHT,
    adjustments: {
      brightness: -6,
      contrast: 22,
      saturation: 8,
      temperature: -22,
      sharpness: 18,
      vignette: 50,
      grain: 14,
      presetId: 'cine-nocturno',
      panX: 0,
      panY: 0,
      zoom: 1,
      fitMode: 'cover',
    },
    scrim: {
      direction: 'radial',
      tone: 'dark',
      intensity: 44,
    },
    retouchOps: [],
    cameraWaypoints: [
      { id: createId('cam'), label: 'Cam 1 · Paso 1', x: 100, y: 400, width: 700, height: 394 },
      { id: createId('cam'), label: 'Cam 2 · Paso 2', x: 610, y: 400, width: 700, height: 394 },
      { id: createId('cam'), label: 'Cam 3 · Paso 3', x: 1120, y: 400, width: 700, height: 394 },
    ],
    layers: [
      createDefaultTextLayer('giant-anchor', {
        name: 'Palabra Ancla',
        text: 'ENFOQUE',
        x: 220,
        y: 168,
        width: 1480,
        align: 'center',
        fontFamily: 'Cinzel',
        fontSize: 178,
        color: '#E2E8F0',
        opacity: 0.9,
        buildStep: 0,
      }),
      createDefaultTextLayer('paragraph-num', {
        badgeNumber: 1,
        x: 220,
        y: 520,
        bgColor: '#38BDF8',
        bgBorderColor: '#BAE6FD',
        buildStep: 1,
      }),
      createDefaultTextLayer('subtitle', {
        name: 'Punto 1',
        text: 'Elimina el ruido visual de cada fondo antes de hablar.',
        x: 220,
        y: 626,
        width: 410,
        fontSize: 28,
        color: '#E2E8F0',
        buildStep: 1,
      }),
      createDefaultTextLayer('paragraph-num', {
        badgeNumber: 2,
        x: 755,
        y: 520,
        bgColor: '#38BDF8',
        bgBorderColor: '#BAE6FD',
        buildStep: 2,
      }),
      createDefaultTextLayer('subtitle', {
        name: 'Punto 2',
        text: 'Añade un degradado de lectura suave para contraste perfecto.',
        x: 755,
        y: 626,
        width: 410,
        fontSize: 28,
        color: '#E2E8F0',
        buildStep: 2,
      }),
      createDefaultTextLayer('paragraph-num', {
        badgeNumber: 3,
        x: 1290,
        y: 520,
        bgColor: '#38BDF8',
        bgBorderColor: '#BAE6FD',
        buildStep: 3,
      }),
      createDefaultTextLayer('subtitle', {
        name: 'Punto 3',
        text: 'Sincroniza cada idea en pantalla con tu guion numerado.',
        x: 1290,
        y: 626,
        width: 410,
        fontSize: 28,
        color: '#E2E8F0',
        buildStep: 3,
      }),
    ],
    script: [
      {
        id: createId('p'),
        text: 'Una sola palabra ancla fija la memoria de toda la sala. [Énfasis] Aquí los puntos 1, 2 y 3 aparecen paso a paso con cada clic y puedes activar las cámaras 2.5D.',
      },
      {
        id: createId('p'),
        text: 'Paso uno: limpia cualquier error de texto o marca en la imagen original con el Parche Inteligente o Cirugía OCR. [Pausa 2s]',
      },
      {
        id: createId('p'),
        text: 'Paso dos y tres: activa una capa de contraste lateral o radial y usa el Foco Linterna (tecla S) para dirigir las miradas. [Señala pantalla]',
      },
    ],
  };

  const slide3: Slide = {
    id: createId('slide'),
    title: 'Cierre · Cita Editorial',
    backgroundColor: '#1B1612',
    baseImageSrc: paintEditorialBackdrop('warm-gallery'),
    naturalWidth: CANVAS_WIDTH,
    naturalHeight: CANVAS_HEIGHT,
    adjustments: {
      brightness: 2,
      contrast: 12,
      saturation: -12,
      temperature: 26,
      sharpness: 10,
      vignette: 38,
      grain: 18,
      presetId: 'museo-calido',
      panX: 0,
      panY: 0,
      zoom: 1,
      fitMode: 'cover',
    },
    scrim: {
      direction: 'bottom',
      tone: 'dark',
      intensity: 50,
    },
    retouchOps: [],
    layers: [
      createDefaultTextLayer('quote', {
        x: 340,
        y: 300,
        width: 1240,
        fontSize: 54,
        align: 'center',
        text: '“Cuando la imagen respira y cada palabra ocupa su lugar exacto, tu mensaje se convierte en convicción.”',
      }),
      {
        id: createId('shp'),
        type: 'shape',
        shapeKind: 'divider',
        name: 'Separador cita',
        x: 890,
        y: 660,
        width: 140,
        height: 3,
        rotation: 0,
        opacity: 0.9,
        locked: false,
        visible: true,
        blendMode: 'source-over',
        buildStep: 0,
        fill: '#D4A853',
        fillOpacity: 1,
        stroke: '#D4A853',
        strokeWidth: 0,
        cornerRadius: 2,
      },
      createDefaultTextLayer('subtitle', {
        name: 'Autor',
        text: 'LISTA PARA PRESENTAR EN VIVO O EXPORTAR A POWERPOINT EDITABLE',
        x: 360,
        y: 694,
        width: 1200,
        align: 'center',
        fontFamily: 'Montserrat',
        fontSize: 22,
        fontWeight: 600,
        letterSpacing: 3.5,
        color: '#E3BA68',
      }),
    ],
    script: [
      {
        id: createId('p'),
        text: 'Lee la cita en voz pausada, permitiendo que el silencio haga su trabajo durante dos segundos al terminar. [Pausa 2s]',
      },
      {
        id: createId('p'),
        text: 'Cierra recordando que todo lo que ves aquí es editable tanto en este estudio como al exportarlo a PowerPoint (.pptx). Abre el turno de preguntas. [Pregunta a la sala]',
      },
    ],
  };

  const slide4: Slide = {
    id: createId('slide'),
    title: 'Borrador IA · Prueba Cirugía OCR',
    backgroundColor: '#F4F1EA',
    baseImageSrc: paintEditorialBackdrop('ocr-sample-slide'),
    naturalWidth: CANVAS_WIDTH,
    naturalHeight: CANVAS_HEIGHT,
    adjustments: {
      brightness: 0,
      contrast: 0,
      saturation: 0,
      temperature: 0,
      sharpness: 0,
      vignette: 0,
      grain: 0,
      presetId: 'none',
      panX: 0,
      panY: 0,
      zoom: 1,
      fitMode: 'cover',
    },
    scrim: {
      direction: 'none',
      tone: 'dark',
      intensity: 40,
    },
    retouchOps: [],
    layers: [],
    script: [
      {
        id: createId('p'),
        text: 'Esta lámina tiene todo el texto incrustado en la imagen. Pulsa «Cirugía OCR» arriba para detectarlo localmente, borrar el fondo y convertirlo en capas editables o mover los párrafos densos al guion.',
      },
    ],
  };

  return {
    id: createId('proj'),
    name: 'Presentación Editorial Demo',
    updatedAt: Date.now(),
    defaultTransition: 'ken-burns',
    showThirdsGrid: false,
    snapToGuides: true,
    slides: [slide1, slide2, slide3, slide4],
  };
}
