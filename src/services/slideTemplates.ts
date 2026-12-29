import {
  DEFAULT_ADJUSTMENTS,
  DEFAULT_SCRIM,
  createId,
  estimateSlideSeconds,
  type PresetId,
  type ShapeLayer,
  type Slide,
  type SlideLayer,
  type TextLayer,
} from '../types/studio';

export type SlideTemplateId =
  | 'portada-impacto'
  | 'tarjetas-kpi'
  | 'comparativa'
  | 'linea-tiempo'
  | 'cita-editorial'
  | 'cierre-cta';

export interface SlideTemplateMeta {
  id: SlideTemplateId;
  name: string;
  subtitle: string;
  badge: string;
  accentColor: string;
  previewKind: SlideTemplateId;
}

export const SLIDE_TEMPLATES: SlideTemplateMeta[] = [
  {
    id: 'portada-impacto',
    name: 'Portada de Impacto',
    subtitle: 'Título editorial, bajada y etiqueta de capítulo',
    badge: 'Inicio',
    accentColor: '#D4A853',
    previewKind: 'portada-impacto',
  },
  {
    id: 'tarjetas-kpi',
    name: 'Tarjetas KPI',
    subtitle: '3 cifras protagonistas con aparición progresiva',
    badge: 'Datos',
    accentColor: '#38BDF8',
    previewKind: 'tarjetas-kpi',
  },
  {
    id: 'comparativa',
    name: 'Antes vs. Después',
    subtitle: 'Dos columnas equilibradas para contrastar ideas',
    badge: 'Análisis',
    accentColor: '#EC4899',
    previewKind: 'comparativa',
  },
  {
    id: 'linea-tiempo',
    name: 'Línea de Tiempo',
    subtitle: 'Hoja de ruta horizontal en 4 pasos secuenciales',
    badge: 'Plan',
    accentColor: '#10B981',
    previewKind: 'linea-tiempo',
  },
  {
    id: 'cita-editorial',
    name: 'Cita Editorial',
    subtitle: 'Frase protagonista en serif con autor destacado',
    badge: 'Énfasis',
    accentColor: '#F59E0B',
    previewKind: 'cita-editorial',
  },
  {
    id: 'cierre-cta',
    name: 'Cierre y Acción',
    subtitle: 'Llamada a la acción clara con datos de contacto',
    badge: 'Cierre',
    accentColor: '#A78BFA',
    previewKind: 'cierre-cta',
  },
];

export interface TemplatePalette {
  bg: string;
  surface: string;
  border: string;
  textPrimary: string;
  textSecondary: string;
  accent: string;
  accentText: string;
  titleFont: string;
  bodyFont: string;
  isLight: boolean;
}

export function resolveTemplatePalette(presetId: PresetId = 'obsidiana-oro'): TemplatePalette {
  const map: Partial<Record<PresetId, TemplatePalette>> = {
    'obsidiana-oro': {
      bg: '#0B0D12',
      surface: '#151922',
      border: '#D4A853',
      textPrimary: '#F8FAFC',
      textSecondary: '#CBD5E1',
      accent: '#D4A853',
      accentText: '#0B0D12',
      titleFont: 'Playfair Display',
      bodyFont: 'Inter',
      isLight: false,
    },
    'museo-calido': {
      bg: '#1C1612',
      surface: '#2A211A',
      border: '#E6C690',
      textPrimary: '#FAF3E7',
      textSecondary: '#D8C7B1',
      accent: '#E6C690',
      accentText: '#1C1612',
      titleFont: 'Cormorant Garamond',
      bodyFont: 'Inter',
      isLight: false,
    },
    'cine-nocturno': {
      bg: '#070E1A',
      surface: '#101F34',
      border: '#38BDF8',
      textPrimary: '#F0F9FF',
      textSecondary: '#BAE6FD',
      accent: '#38BDF8',
      accentText: '#070E1A',
      titleFont: 'Montserrat',
      bodyFont: 'Inter',
      isLight: false,
    },
    'editorial-minimal': {
      bg: '#F2F5F9',
      surface: '#FFFFFF',
      border: '#CBD5E1',
      textPrimary: '#0F172A',
      textSecondary: '#475569',
      accent: '#1E293B',
      accentText: '#F8FAFC',
      titleFont: 'DM Serif Display',
      bodyFont: 'Inter',
      isLight: true,
    },
    'alto-contraste': {
      bg: '#050507',
      surface: '#141418',
      border: '#F8FAFC',
      textPrimary: '#FFFFFF',
      textSecondary: '#D4D4D8',
      accent: '#FACC15',
      accentText: '#09090B',
      titleFont: 'Bebas Neue',
      bodyFont: 'Inter',
      isLight: false,
    },
    'esmeralda-ejecutivo': {
      bg: '#051A16',
      surface: '#0C2D27',
      border: '#10B981',
      textPrimary: '#ECFDF5',
      textSecondary: '#A7F3D0',
      accent: '#10B981',
      accentText: '#051A16',
      titleFont: 'Playfair Display',
      bodyFont: 'Inter',
      isLight: false,
    },
    'marfil-revista': {
      bg: '#F7F1E5',
      surface: '#FFFDF8',
      border: '#B89763',
      textPrimary: '#1F1A14',
      textSecondary: '#5C5042',
      accent: '#8C6239',
      accentText: '#FFFDF8',
      titleFont: 'Playfair Display',
      bodyFont: 'Inter',
      isLight: true,
    },
    'zafiro-conferencia': {
      bg: '#0A1328',
      surface: '#132245',
      border: '#60A5FA',
      textPrimary: '#EFF6FF',
      textSecondary: '#BFDBFE',
      accent: '#60A5FA',
      accentText: '#0A1328',
      titleFont: 'Montserrat',
      bodyFont: 'Inter',
      isLight: false,
    },
    'terracota-calida': {
      bg: '#1F120E',
      surface: '#301C16',
      border: '#E07A5F',
      textPrimary: '#FFF5F0',
      textSecondary: '#E7C5BA',
      accent: '#E07A5F',
      accentText: '#1F120E',
      titleFont: 'DM Serif Display',
      bodyFont: 'Inter',
      isLight: false,
    },
    'plata-monocromo': {
      bg: '#111318',
      surface: '#1C2029',
      border: '#94A3B8',
      textPrimary: '#F1F5F9',
      textSecondary: '#CBD5E1',
      accent: '#E2E8F0',
      accentText: '#0F172A',
      titleFont: 'Montserrat',
      bodyFont: 'Inter',
      isLight: false,
    },
    'atardecer-ambar': {
      bg: '#1B0F0A',
      surface: '#2C1810',
      border: '#F59E0B',
      textPrimary: '#FFFBEB',
      textSecondary: '#FDE68A',
      accent: '#F59E0B',
      accentText: '#1B0F0A',
      titleFont: 'Playfair Display',
      bodyFont: 'Inter',
      isLight: false,
    },
    'grafito-tech': {
      bg: '#0E1117',
      surface: '#161B22',
      border: '#22D3EE',
      textPrimary: '#F0F6FC',
      textSecondary: '#94A3B8',
      accent: '#22D3EE',
      accentText: '#0E1117',
      titleFont: 'Montserrat',
      bodyFont: 'Inter',
      isLight: false,
    },
    'bosque-sereno': {
      bg: '#0C1712',
      surface: '#162820',
      border: '#4ADE80',
      textPrimary: '#F0FDF4',
      textSecondary: '#BBF7D0',
      accent: '#4ADE80',
      accentText: '#0C1712',
      titleFont: 'Cormorant Garamond',
      bodyFont: 'Inter',
      isLight: false,
    },
    'carmesi-escena': {
      bg: '#1A0B10',
      surface: '#2A121B',
      border: '#F43F5E',
      textPrimary: '#FFF1F2',
      textSecondary: '#FECDD3',
      accent: '#F43F5E',
      accentText: '#FFF1F2',
      titleFont: 'Playfair Display',
      bodyFont: 'Inter',
      isLight: false,
    },
    'luz-dia-nitida': {
      bg: '#F8FAFC',
      surface: '#FFFFFF',
      border: '#3B82F6',
      textPrimary: '#0F172A',
      textSecondary: '#475569',
      accent: '#2563EB',
      accentText: '#FFFFFF',
      titleFont: 'Montserrat',
      bodyFont: 'Inter',
      isLight: true,
    },
  };
  return map[presetId] ?? map['obsidiana-oro']!;
}

function makeText(
  partial: Partial<TextLayer> & Pick<TextLayer, 'text' | 'x' | 'y' | 'width'>,
  palette: TemplatePalette
): TextLayer {
  return {
    id: createId('txt'),
    type: 'text',
    role: partial.role ?? 'body',
    name: partial.name ?? 'Texto',
    text: partial.text,
    x: partial.x,
    y: partial.y,
    width: partial.width,
    rotation: partial.rotation ?? 0,
    opacity: partial.opacity ?? 1,
    locked: false,
    visible: true,
    blendMode: 'source-over',
    buildStep: partial.buildStep ?? 0,
    fontFamily: partial.fontFamily ?? palette.bodyFont,
    fontSize: partial.fontSize ?? 34,
    fontWeight: partial.fontWeight ?? 500,
    fontStyle: partial.fontStyle ?? 'normal',
    uppercase: partial.uppercase ?? false,
    align: partial.align ?? 'left',
    lineHeight: partial.lineHeight ?? 1.25,
    letterSpacing: partial.letterSpacing ?? 0,
    color: partial.color ?? palette.textPrimary,
    shadowEnabled: partial.shadowEnabled ?? !palette.isLight,
    shadowColor: '#000000',
    shadowBlur: partial.shadowBlur ?? 16,
    shadowOffsetX: 0,
    shadowOffsetY: 5,
    outlineEnabled: false,
    outlineColor: palette.bg,
    outlineWidth: 2,
    bgEnabled: partial.bgEnabled ?? false,
    bgColor: partial.bgColor ?? palette.surface,
    bgOpacity: partial.bgOpacity ?? 0.9,
    bgRadius: partial.bgRadius ?? 14,
    bgPadding: partial.bgPadding ?? 22,
    bgBorderColor: partial.bgBorderColor ?? palette.border,
    bgBorderWidth: partial.bgBorderWidth ?? 1,
  };
}

function makeShape(
  partial: Partial<ShapeLayer> & Pick<ShapeLayer, 'shapeKind' | 'x' | 'y' | 'width' | 'height'>,
  palette: TemplatePalette
): ShapeLayer {
  return {
    id: createId('shp'),
    type: 'shape',
    shapeKind: partial.shapeKind,
    name: partial.name ?? 'Forma',
    x: partial.x,
    y: partial.y,
    width: partial.width,
    height: partial.height,
    rotation: partial.rotation ?? 0,
    opacity: partial.opacity ?? 1,
    locked: false,
    visible: true,
    blendMode: 'source-over',
    buildStep: partial.buildStep ?? 0,
    fill: partial.fill ?? palette.surface,
    fillOpacity: partial.fillOpacity ?? 0.92,
    stroke: partial.stroke ?? palette.border,
    strokeWidth: partial.strokeWidth ?? 0,
    cornerRadius: partial.cornerRadius ?? 18,
  };
}

export interface TemplateContentOverride {
  title: string;
  subtitle: string;
  kicker: string;
  bullets: string[];
  quoteAuthor: string;
  contactLine: string;
  scriptParagraphs: string[];
}

export function buildSlideFromTemplate(
  templateId: SlideTemplateId,
  presetId: PresetId = 'obsidiana-oro',
  custom?: Partial<TemplateContentOverride>
): Slide {
  const palette = resolveTemplatePalette(presetId);
  const layers: SlideLayer[] = [];
  let title = 'Nueva lámina';
  let scriptLines: string[] = [];

  if (templateId === 'portada-impacto') {
    title = custom?.title || 'Presentación de Alto Impacto';
    const kicker = custom?.kicker || 'SESIÓN ESTRATÉGICA · 2026';
    const subtitle =
      custom?.subtitle ||
      'Una narrativa clara, visual y memorable para conectar con tu audiencia desde el primer segundo.';

    layers.push(
      makeShape(
        {
          shapeKind: 'frame',
          name: 'Marco editorial',
          x: 68,
          y: 64,
          width: 1784,
          height: 952,
          fill: palette.accent,
          fillOpacity: 0,
          stroke: palette.accent,
          strokeWidth: 2,
          cornerRadius: 28,
          opacity: 0.35,
        },
        palette
      ),
      makeShape(
        {
          shapeKind: 'accent-bar',
          name: 'Barra vertical acento',
          x: 150,
          y: 280,
          width: 10,
          height: 430,
          fill: palette.accent,
          fillOpacity: 1,
          cornerRadius: 5,
        },
        palette
      ),
      makeText(
        {
          role: 'kicker',
          name: 'Etiqueta capítulo',
          text: kicker,
          x: 205,
          y: 278,
          width: 900,
          fontSize: 26,
          fontWeight: 700,
          uppercase: true,
          letterSpacing: 4,
          color: palette.accent,
          shadowEnabled: false,
        },
        palette
      ),
      makeText(
        {
          role: 'title',
          name: 'Título principal',
          text: title,
          x: 205,
          y: 345,
          width: 1420,
          fontFamily: palette.titleFont,
          fontSize: 102,
          fontWeight: 700,
          lineHeight: 1.06,
          letterSpacing: -1,
          color: palette.textPrimary,
        },
        palette
      ),
      makeShape(
        {
          shapeKind: 'divider',
          name: 'Línea divisoria',
          x: 205,
          y: 615,
          width: 300,
          height: 6,
          fill: palette.accent,
          fillOpacity: 1,
          cornerRadius: 3,
        },
        palette
      ),
      makeText(
        {
          role: 'subtitle',
          name: 'Subtítulo',
          text: subtitle,
          x: 205,
          y: 650,
          width: 1180,
          fontSize: 36,
          fontWeight: 400,
          lineHeight: 1.38,
          color: palette.textSecondary,
          shadowEnabled: false,
        },
        palette
      )
    );

    scriptLines = custom?.scriptParagraphs ?? [
      `Bienvenidos. Hoy vamos a explorar "${title}". [Pausa 2s]`,
      `${subtitle} [Énfasis]`,
    ];
  } else if (templateId === 'tarjetas-kpi') {
    title = custom?.title || 'Resultados Clave en Cifras';
    const items = (custom?.bullets?.length ? custom.bullets : [
      '+142% · Crecimiento anual en alcance digital',
      '3.4x · Retorno sobre cada hora de producción',
      '98% · Audiencia que recuerda el mensaje principal',
    ]).slice(0, 3);

    while (items.length < 3) {
      items.push('100% · Enfoque en claridad visual');
    }

    layers.push(
      makeText(
        {
          role: 'kicker',
          name: 'Etiqueta KPI',
          text: custom?.kicker || 'MÉTRICAS DE IMPACTO',
          x: 120,
          y: 110,
          width: 600,
          fontSize: 22,
          fontWeight: 700,
          uppercase: true,
          letterSpacing: 3.5,
          color: palette.accent,
          shadowEnabled: false,
        },
        palette
      ),
      makeText(
        {
          role: 'title',
          name: 'Título KPI',
          text: title,
          x: 120,
          y: 162,
          width: 1580,
          fontFamily: palette.titleFont,
          fontSize: 70,
          fontWeight: 700,
          color: palette.textPrimary,
        },
        palette
      )
    );

    const cardW = 520;
    const gap = 50;
    items.forEach((raw, i) => {
      const x = 120 + i * (cardW + gap);
      const parsed = splitMetricLine(raw);
      const step = i + 1;
      layers.push(
        makeShape(
          {
            shapeKind: 'glass-card',
            name: `Tarjeta KPI ${step}`,
            x,
            y: 330,
            width: cardW,
            height: 510,
            fill: palette.surface,
            fillOpacity: palette.isLight ? 0.98 : 0.9,
            stroke: palette.border,
            strokeWidth: 2,
            cornerRadius: 24,
            buildStep: step,
          },
          palette
        ),
        makeShape(
          {
            shapeKind: 'accent-bar',
            name: `Acento KPI ${step}`,
            x: x + 44,
            y: 390,
            width: 90,
            height: 8,
            fill: palette.accent,
            fillOpacity: 1,
            cornerRadius: 4,
            buildStep: step,
          },
          palette
        ),
        makeText(
          {
            role: 'kpi-stat',
            name: `Cifra ${step}`,
            text: parsed.metric,
            x: x + 44,
            y: 445,
            width: cardW - 88,
            fontFamily: 'JetBrains Mono',
            fontSize: 88,
            fontWeight: 700,
            color: palette.accent,
            shadowEnabled: false,
            buildStep: step,
          },
          palette
        ),
        makeText(
          {
            role: 'body',
            name: `Detalle ${step}`,
            text: parsed.label,
            x: x + 44,
            y: 605,
            width: cardW - 88,
            fontSize: 32,
            fontWeight: 500,
            lineHeight: 1.38,
            color: palette.textSecondary,
            shadowEnabled: false,
            buildStep: step,
          },
          palette
        )
      );
    });

    scriptLines = custom?.scriptParagraphs ?? [
      `Estos son los indicadores más importantes en "${title}".`,
      ...items.map((it, idx) => `Punto ${idx + 1}: ${it}. [Pausa 2s]`),
    ];
  } else if (templateId === 'comparativa') {
    title = custom?.title || 'Antes vs. Después';
    const bullets = custom?.bullets?.length
      ? custom.bullets
      : [
          'Láminas saturadas y difíciles de leer',
          'Edición lenta en múltiples programas',
          'Sin sincronización con tu guion ni cámara',
          'Diseño editorial limpio y de alto impacto',
          'Limpieza OCR y grabación vertical en minutos',
          'Teleprompter, audio y control en un solo lugar',
        ];
    const half = Math.ceil(bullets.length / 2);
    const leftList = bullets.slice(0, half).map((b) => `• ${b}`).join('\n\n');
    const rightList = bullets.slice(half).map((b) => `✓ ${b}`).join('\n\n') || '✓ Resultados medibles en vivo';

    layers.push(
      makeText(
        {
          role: 'title',
          name: 'Título comparativa',
          text: title,
          x: 120,
          y: 108,
          width: 1680,
          fontFamily: palette.titleFont,
          fontSize: 68,
          fontWeight: 700,
          align: 'center',
        },
        palette
      ),
      makeShape(
        {
          shapeKind: 'glass-card',
          name: 'Columna Antes',
          x: 120,
          y: 255,
          width: 800,
          height: 690,
          fill: palette.surface,
          fillOpacity: palette.isLight ? 0.94 : 0.78,
          stroke: palette.isLight ? '#94A3B8' : '#475569',
          strokeWidth: 2,
          cornerRadius: 24,
        },
        palette
      ),
      makeText(
        {
          role: 'kicker',
          name: 'Etiqueta Antes',
          text: 'ANTES · ENFOQUE TRADICIONAL',
          x: 175,
          y: 315,
          width: 690,
          fontSize: 24,
          fontWeight: 700,
          uppercase: true,
          letterSpacing: 3,
          color: palette.textSecondary,
          shadowEnabled: false,
        },
        palette
      ),
      makeText(
        {
          role: 'bullet-list',
          name: 'Lista Antes',
          text: leftList,
          x: 175,
          y: 400,
          width: 690,
          fontSize: 33,
          lineHeight: 1.4,
          color: palette.textSecondary,
          shadowEnabled: false,
        },
        palette
      ),
      makeShape(
        {
          shapeKind: 'arrow-right',
          name: 'Flecha transformación',
          x: 928,
          y: 558,
          width: 64,
          height: 64,
          fill: palette.accent,
          fillOpacity: 1,
        },
        palette
      ),
      makeShape(
        {
          shapeKind: 'glass-card',
          name: 'Columna Después',
          x: 1000,
          y: 255,
          width: 800,
          height: 690,
          fill: palette.surface,
          fillOpacity: 0.96,
          stroke: palette.accent,
          strokeWidth: 3,
          cornerRadius: 24,
          buildStep: 1,
        },
        palette
      ),
      makeText(
        {
          role: 'kicker',
          name: 'Etiqueta Después',
          text: 'DESPUÉS · CON LUMINASLIDE PRO',
          x: 1055,
          y: 315,
          width: 690,
          fontSize: 24,
          fontWeight: 700,
          uppercase: true,
          letterSpacing: 3,
          color: palette.accent,
          shadowEnabled: false,
          buildStep: 1,
        },
        palette
      ),
      makeText(
        {
          role: 'bullet-list',
          name: 'Lista Después',
          text: rightList,
          x: 1055,
          y: 400,
          width: 690,
          fontSize: 33,
          fontWeight: 600,
          lineHeight: 1.4,
          color: palette.textPrimary,
          shadowEnabled: false,
          buildStep: 1,
        },
        palette
      )
    );

    scriptLines = custom?.scriptParagraphs ?? [
      `Comparemos rápidamente el antes y el después en "${title}".`,
      `A la izquierda vemos los frenos habituales. [Pausa 2s] Y a la derecha, cómo logramos un resultado más profesional y ágil. [Énfasis]`,
    ];
  } else if (templateId === 'linea-tiempo') {
    title = custom?.title || 'Hoja de Ruta en 4 Pasos';
    const rawSteps = (custom?.bullets?.length
      ? custom.bullets
      : [
          'Diagnóstico · Define tu objetivo y mensaje central',
          'Estructura · Organiza ideas clave en láminas limpias',
          'Ensayo · Ajusta ritmo, voz y música de fondo',
          'Publicación · Graba en 16:9 o 9:16 y comparte',
        ]
    ).slice(0, 4);
    while (rawSteps.length < 4) {
      rawSteps.push(`Paso ${rawSteps.length + 1} · Ejecución y seguimiento`);
    }

    layers.push(
      makeText(
        {
          role: 'kicker',
          name: 'Etiqueta hoja de ruta',
          text: custom?.kicker || 'PLAN DE EJECUCIÓN',
          x: 120,
          y: 112,
          width: 600,
          fontSize: 22,
          fontWeight: 700,
          uppercase: true,
          letterSpacing: 3.5,
          color: palette.accent,
          shadowEnabled: false,
        },
        palette
      ),
      makeText(
        {
          role: 'title',
          name: 'Título línea de tiempo',
          text: title,
          x: 120,
          y: 165,
          width: 1680,
          fontFamily: palette.titleFont,
          fontSize: 70,
          fontWeight: 700,
        },
        palette
      ),
      makeShape(
        {
          shapeKind: 'divider',
          name: 'Eje temporal',
          x: 220,
          y: 446,
          width: 1480,
          height: 6,
          fill: palette.accent,
          fillOpacity: 0.7,
          cornerRadius: 3,
        },
        palette
      )
    );

    const colW = 395;
    const gap = 36;
    rawSteps.forEach((raw, idx) => {
      const x = 115 + idx * (colW + gap);
      const step = idx + 1;
      const parts = raw.split(/[:·—\-]\s*/);
      const head = parts.length > 1 ? parts[0].trim() : `Fase ${step}`;
      const body = parts.length > 1 ? parts.slice(1).join(' · ').trim() : raw.trim();

      layers.push(
        makeShape(
          {
            shapeKind: 'circle',
            name: `Hito ${step}`,
            x: x + colW / 2 - 44,
            y: 405,
            width: 88,
            height: 88,
            fill: palette.accent,
            fillOpacity: 1,
            buildStep: step,
          },
          palette
        ),
        makeText(
          {
            role: 'paragraph-num',
            name: `Número ${step}`,
            text: `0${step}`,
            x: x + colW / 2 - 44,
            y: 425,
            width: 88,
            fontFamily: 'JetBrains Mono',
            fontSize: 34,
            fontWeight: 700,
            align: 'center',
            color: palette.accentText,
            shadowEnabled: false,
            buildStep: step,
          },
          palette
        ),
        makeShape(
          {
            shapeKind: 'glass-card',
            name: `Tarjeta fase ${step}`,
            x,
            y: 530,
            width: colW,
            height: 360,
            fill: palette.surface,
            fillOpacity: 0.92,
            stroke: palette.border,
            strokeWidth: 1.5,
            cornerRadius: 20,
            buildStep: step,
          },
          palette
        ),
        makeText(
          {
            role: 'subtitle',
            name: `Título fase ${step}`,
            text: head,
            x: x + 32,
            y: 575,
            width: colW - 64,
            fontFamily: palette.titleFont,
            fontSize: 36,
            fontWeight: 700,
            color: palette.accent,
            shadowEnabled: false,
            buildStep: step,
          },
          palette
        ),
        makeText(
          {
            role: 'body',
            name: `Descripción fase ${step}`,
            text: body,
            x: x + 32,
            y: 650,
            width: colW - 64,
            fontSize: 28,
            lineHeight: 1.38,
            color: palette.textSecondary,
            shadowEnabled: false,
            buildStep: step,
          },
          palette
        )
      );
    });

    scriptLines = custom?.scriptParagraphs ?? [
      `Recorramos juntos los cuatro pasos de "${title}".`,
      ...rawSteps.map((s, idx) => `Paso ${idx + 1}: ${s}. [Pausa 2s]`),
    ];
  } else if (templateId === 'cita-editorial') {
    const quoteText =
      custom?.title ||
      'La claridad visual no adorna una idea: la vuelve imposible de ignorar.';
    const author = custom?.quoteAuthor || custom?.subtitle || '— Dirección Editorial';
    title = quoteText.slice(0, 48);

    layers.push(
      makeShape(
        {
          shapeKind: 'accent-bar',
          name: 'Línea superior cita',
          x: 880,
          y: 230,
          width: 160,
          height: 6,
          fill: palette.accent,
          fillOpacity: 1,
          cornerRadius: 3,
        },
        palette
      ),
      makeText(
        {
          role: 'giant-anchor',
          name: 'Comilla decorativa',
          text: '“',
          x: 840,
          y: 235,
          width: 240,
          fontFamily: 'Playfair Display',
          fontSize: 190,
          fontWeight: 700,
          align: 'center',
          color: palette.accent,
          opacity: 0.45,
          shadowEnabled: false,
        },
        palette
      ),
      makeText(
        {
          role: 'quote',
          name: 'Cita principal',
          text: quoteText,
          x: 210,
          y: 385,
          width: 1500,
          fontFamily: palette.titleFont,
          fontSize: 70,
          fontWeight: 600,
          fontStyle: 'italic',
          align: 'center',
          lineHeight: 1.24,
          color: palette.textPrimary,
        },
        palette
      ),
      makeText(
        {
          role: 'signature',
          name: 'Autor de la cita',
          text: author,
          x: 410,
          y: 745,
          width: 1100,
          fontSize: 32,
          fontWeight: 600,
          align: 'center',
          letterSpacing: 1.5,
          color: palette.accent,
          shadowEnabled: false,
        },
        palette
      )
    );

    scriptLines = custom?.scriptParagraphs ?? [
      `Quiero hacer una pausa en esta idea. [Pausa 2s]`,
      `"${quoteText}" — ${author}. [Pausa 2s] [Énfasis]`,
    ];
  } else {
    // 'cierre-cta'
    title = custom?.title || '¿Listos para dar el siguiente paso?';
    const subtitle =
      custom?.subtitle ||
      'Escanea el código QR para votar en vivo, hacer preguntas o descargar el resumen en PDF.';
    const contact = custom?.contactLine || 'Gracias por tu atención · Sesión abierta de preguntas';

    layers.push(
      makeShape(
        {
          shapeKind: 'glass-card',
          name: 'Panel cierre central',
          x: 190,
          y: 170,
          width: 1540,
          height: 740,
          fill: palette.surface,
          fillOpacity: 0.94,
          stroke: palette.accent,
          strokeWidth: 2.5,
          cornerRadius: 34,
        },
        palette
      ),
      makeText(
        {
          role: 'kicker',
          name: 'Etiqueta cierre',
          text: custom?.kicker || 'SIGUIENTE PASO',
          x: 310,
          y: 265,
          width: 1300,
          fontSize: 24,
          fontWeight: 700,
          align: 'center',
          uppercase: true,
          letterSpacing: 4,
          color: palette.accent,
          shadowEnabled: false,
        },
        palette
      ),
      makeText(
        {
          role: 'title',
          name: 'Título cierre',
          text: title,
          x: 270,
          y: 340,
          width: 1380,
          fontFamily: palette.titleFont,
          fontSize: 82,
          fontWeight: 700,
          align: 'center',
          lineHeight: 1.1,
        },
        palette
      ),
      makeText(
        {
          role: 'subtitle',
          name: 'Bajada cierre',
          text: subtitle,
          x: 350,
          y: 565,
          width: 1220,
          fontSize: 34,
          align: 'center',
          lineHeight: 1.4,
          color: palette.textSecondary,
          shadowEnabled: false,
        },
        palette
      ),
      makeShape(
        {
          shapeKind: 'pill',
          name: 'Botón visual CTA',
          x: 610,
          y: 720,
          width: 700,
          height: 86,
          fill: palette.accent,
          fillOpacity: 1,
          cornerRadius: 43,
        },
        palette
      ),
      makeText(
        {
          role: 'callout',
          name: 'Texto CTA',
          text: contact,
          x: 630,
          y: 744,
          width: 660,
          fontSize: 26,
          fontWeight: 700,
          align: 'center',
          color: palette.accentText,
          shadowEnabled: false,
        },
        palette
      )
    );

    scriptLines = custom?.scriptParagraphs ?? [
      `Para cerrar: ${title}. [Pausa 2s]`,
      `${subtitle} Muchas gracias por acompañarme. [Pregunta a la sala]`,
    ];
  }

  return {
    id: createId('slide'),
    title,
    backgroundColor: palette.bg,
    baseImageSrc: null,
    naturalWidth: 1920,
    naturalHeight: 1080,
    adjustments: { ...DEFAULT_ADJUSTMENTS, presetId },
    scrim: { ...DEFAULT_SCRIM },
    retouchOps: [],
    layers,
    script: scriptLines.map((text) => ({ id: createId('p'), text })),
  };
}

function splitMetricLine(raw: string): { metric: string; label: string } {
  const clean = raw.replace(/^[-•*]\s*/, '').trim();
  const sepMatch = clean.match(/^([+\-]?\d[\d.,]*\s*(?:%|x|X|k|K|M|\+|USD|\$)?|\$\s*[\d.,]+[kKmM]?)\s*[:·—\-]\s*(.+)$/);
  if (sepMatch) {
    return { metric: sepMatch[1].trim(), label: sepMatch[2].trim() };
  }
  const leadNum = clean.match(/^([+\-$]?\d[\d.,]*[%xXkKmM+]?)\s+(.+)$/);
  if (leadNum) {
    return { metric: leadNum[1].trim(), label: leadNum[2].trim() };
  }
  return { metric: clean.slice(0, 8), label: clean };
}

export type NotesDensity = 'compacta' | 'equilibrada' | 'detallada';

export interface NotesToSlidesOptions {
  presetId: PresetId;
  density: NotesDensity;
  projectTitle?: string;
}

export interface NotesOutlineItem {
  title: string;
  layout: SlideTemplateId | 'contenido-editorial';
  bullets: string[];
  estimatedSeconds: number;
}

function detectSectionLayout(
  title: string,
  bullets: string[],
  idx: number,
  total: number
): SlideTemplateId | 'contenido-editorial' {
  const joined = `${title} ${bullets.join(' ')}`.toLowerCase();
  if (idx === 0) return 'portada-impacto';
  if (
    idx === total - 1 &&
    /(gracias|cierre|conclusi[oó]n|siguiente paso|contacto|preguntas|cta|acci[oó]n)/.test(joined)
  ) {
    return 'cierre-cta';
  }
  if (bullets.length <= 1 && (/[«»"]/.test(title) || bullets.some((b) => /[«»"]/.test(b)))) {
    return 'cita-editorial';
  }
  if (/\bvs\.?\b|antes\b.*despu[eé]s|ventajas\b.*desventajas|comparativa|pro\b.*contra/.test(joined)) {
    return 'comparativa';
  }
  const metricCount = bullets.filter((b) =>
    /(\d+\s*%|\$\s*\d|\+\s*\d|\d+(\.\d+)?\s*[xXkKmM]\b)/.test(b)
  ).length;
  if (metricCount >= 2) return 'tarjetas-kpi';
  if (
    bullets.length >= 3 &&
    bullets.length <= 4 &&
    /(fase|paso|etapa|trimestre|q[1-4]|hoja de ruta|cronograma|202\d)/.test(joined)
  ) {
    return 'linea-tiempo';
  }
  return 'contenido-editorial';
}

function splitRawNotesIntoSections(rawNotes: string): Array<{ title: string; bullets: string[] }> {
  const normalized = rawNotes.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  // Prefer explicit '---' or Markdown heading sections
  const hasExplicitSeparators =
    /\n---+\n/.test(normalized) || /(^|\n)#{1,2}\s+/.test(normalized);

  let rawBlocks: string[];
  if (hasExplicitSeparators) {
    rawBlocks = normalized
      .split(/\n---+\n|\n(?=#{1,2}\s+)/)
      .map((b) => b.trim())
      .filter(Boolean);
  } else {
    rawBlocks = normalized
      .split(/\n{2,}/)
      .map((b) => b.trim())
      .filter(Boolean);
  }

  return rawBlocks.map((block, idx) => {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const first = lines[0].replace(/^#{1,3}\s*/, '').trim();
    const rest = lines.slice(1).map((l) => l.replace(/^[-•*]\s*/, '').replace(/^\d+[.)]\s*/, '').trim()).filter(Boolean);

    if (rest.length === 0 && first.includes('. ') && first.length > 95) {
      const sentences = first.split(/(?<=[.!?])\s+/).filter(Boolean);
      return {
        title: sentences[0].replace(/[.!?]+$/, ''),
        bullets: sentences.slice(1),
      };
    }

    return {
      title: first || `Lámina ${idx + 1}`,
      bullets: rest,
    };
  });
}

function buildScriptForSection(
  title: string,
  bullets: string[],
  layout: SlideTemplateId | 'contenido-editorial',
  density: NotesDensity
): string[] {
  const maxPoints =
    density === 'compacta' ? 2 : density === 'detallada' ? bullets.length : Math.min(4, bullets.length);
  const chosen = bullets.slice(0, maxPoints);
  if (layout === 'portada-impacto') {
    return [
      `Hola a todos. Hoy vamos a revisar "${title}". [Pausa 2s]`,
      chosen[0] || 'Acompáñenme en este recorrido rápido y directo al punto. [Énfasis]',
    ];
  }
  if (layout === 'cierre-cta') {
    return [
      `Para concluir: ${title}. [Pausa 2s]`,
      chosen.join('. ') || 'Quedo atento a sus preguntas y comentarios. [Pregunta a la sala]',
    ];
  }
  if (chosen.length === 0) {
    return [`En esta lámina destacamos: ${title}. [Pausa 2s]`];
  }
  const intro = `Hablemos ahora de "${title}".`;
  if (density === 'compacta') {
    return [`${intro} ${chosen.join('. ')}. [Pausa 2s]`];
  }
  return [intro, ...chosen.map((b, i) => `${i + 1}. ${b}. ${i === chosen.length - 1 ? '[Énfasis]' : '[Pausa 2s]'}`)];
}

export function parseNotesToOutline(
  rawNotes: string,
  options?: Partial<NotesToSlidesOptions>
): NotesOutlineItem[] {
  const sections = splitRawNotesIntoSections(rawNotes);
  const density = options?.density ?? 'equilibrada';
  return sections.map((sec, idx) => {
    const layout = detectSectionLayout(sec.title, sec.bullets, idx, sections.length);
    const script = buildScriptForSection(sec.title, sec.bullets, layout, density).map((text) => ({
      id: `tmp_${idx}`,
      text,
    }));
    return {
      title: sec.title,
      layout,
      bullets: sec.bullets,
      estimatedSeconds: estimateSlideSeconds(script),
    };
  });
}

function buildContentSlide(
  title: string,
  bullets: string[],
  presetId: PresetId,
  scriptLines: string[]
): Slide {
  const palette = resolveTemplatePalette(presetId);
  const bulletText =
    bullets.length > 0
      ? bullets.slice(0, 6).map((b) => `•  ${b}`).join('\n\n')
      : 'Agrega aquí tus puntos clave o una imagen de apoyo.';
  const highlight = bullets[0] || title;

  const layers: SlideLayer[] = [
    makeShape(
      {
        shapeKind: 'accent-bar',
        name: 'Barra lateral',
        x: 110,
        y: 120,
        width: 10,
        height: 115,
        fill: palette.accent,
        fillOpacity: 1,
        cornerRadius: 5,
      },
      palette
    ),
    makeText(
      {
        role: 'title',
        name: 'Título contenido',
        text: title,
        x: 145,
        y: 122,
        width: 1640,
        fontFamily: palette.titleFont,
        fontSize: 66,
        fontWeight: 700,
        lineHeight: 1.12,
      },
      palette
    ),
    makeShape(
      {
        shapeKind: 'glass-card',
        name: 'Panel puntos clave',
        x: 110,
        y: 285,
        width: 1140,
        height: 650,
        fill: palette.surface,
        fillOpacity: 0.94,
        stroke: palette.border,
        strokeWidth: 1.5,
        cornerRadius: 24,
      },
      palette
    ),
    makeText(
      {
        role: 'bullet-list',
        name: 'Lista de ideas',
        text: bulletText,
        x: 165,
        y: 345,
        width: 1030,
        fontSize: 34,
        lineHeight: 1.42,
        color: palette.textPrimary,
        shadowEnabled: false,
      },
      palette
    ),
    makeShape(
      {
        shapeKind: 'glass-card',
        name: 'Tarjeta idea fuerza',
        x: 1295,
        y: 285,
        width: 515,
        height: 650,
        fill: palette.surface,
        fillOpacity: palette.isLight ? 0.98 : 0.85,
        stroke: palette.accent,
        strokeWidth: 2,
        cornerRadius: 24,
        buildStep: 1,
      },
      palette
    ),
    makeText(
      {
        role: 'kicker',
        name: 'Etiqueta idea clave',
        text: 'IDEA CLAVE',
        x: 1345,
        y: 365,
        width: 415,
        fontSize: 22,
        fontWeight: 700,
        uppercase: true,
        letterSpacing: 3.5,
        color: palette.accent,
        shadowEnabled: false,
        buildStep: 1,
      },
      palette
    ),
    makeText(
      {
        role: 'quote',
        name: 'Resumen destacado',
        text: highlight,
        x: 1345,
        y: 440,
        width: 415,
        fontFamily: palette.titleFont,
        fontSize: 40,
        fontStyle: 'italic',
        lineHeight: 1.32,
        color: palette.textPrimary,
        shadowEnabled: false,
        buildStep: 1,
      },
      palette
    ),
  ];

  return {
    id: createId('slide'),
    title,
    backgroundColor: palette.bg,
    baseImageSrc: null,
    naturalWidth: 1920,
    naturalHeight: 1080,
    adjustments: { ...DEFAULT_ADJUSTMENTS, presetId },
    scrim: { ...DEFAULT_SCRIM },
    retouchOps: [],
    layers,
    script: scriptLines.map((text) => ({ id: createId('p'), text })),
  };
}

export function convertNotesToSlides(
  rawNotes: string,
  options?: Partial<NotesToSlidesOptions>
): Slide[] {
  const presetId = options?.presetId ?? 'obsidiana-oro';
  const density = options?.density ?? 'equilibrada';
  const sections = splitRawNotesIntoSections(rawNotes);

  return sections.map((sec, idx) => {
    const layout = detectSectionLayout(sec.title, sec.bullets, idx, sections.length);
    const scriptLines = buildScriptForSection(sec.title, sec.bullets, layout, density);

    if (layout === 'contenido-editorial') {
      return buildContentSlide(sec.title, sec.bullets, presetId, scriptLines);
    }

    return buildSlideFromTemplate(layout, presetId, {
      title: sec.title,
      subtitle: sec.bullets[0] || undefined,
      bullets: sec.bullets,
      quoteAuthor: sec.bullets[0] || undefined,
      contactLine: sec.bullets[0] || undefined,
      scriptParagraphs: scriptLines,
    });
  });
}

export const SAMPLE_NOTES_OUTLINE = `# Estrategia de Contenido Visual 2026
Presentación ejecutiva pensada para móvil, aula y redes sociales.

---

# Resultados del Último Trimestre
- +148% · Incremento en retención de audiencia
- 3.2x · Velocidad de producción de clases y Reels
- 96% · Satisfacción de asistentes en vivo

---

# Antes vs. Después del Estudio
- Preparar láminas tomaba horas en tres apps distintas
- Sin audio limpio ni formato vertical nativo
- Un solo flujo desde notas hasta video MP4 9:16
- Música con auto-ducking y preguntas en vivo por QR

---

# Hoja de Ruta en 4 Fases
- Fase 1: Definir el mensaje central y métricas clave
- Fase 2: Estructurar láminas con plantillas editoriales
- Fase 3: Ensayar ritmo con teleprompter y gestos
- Fase 4: Grabar en 16:9 / 9:16 y publicar en 1 toque

---

# "Claridad es poder cuando solo tienes 30 segundos."
— Equipo LuminaSlide

---

# Gracias · ¿Preguntas o Siguiente Paso?
Escanea el QR en pantalla para votar en vivo o descargar el resumen PDF.`;
