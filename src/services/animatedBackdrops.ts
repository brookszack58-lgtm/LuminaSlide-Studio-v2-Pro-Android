import type { AnimatedBackdropConfig, AnimatedBackdropId } from '../types/studio';

export interface AnimatedBackdropMeta {
  id: AnimatedBackdropId;
  name: string;
  subtitle: string;
  swatch: string;
}

export const ANIMATED_BACKDROPS: AnimatedBackdropMeta[] = [
  {
    id: 'none',
    name: 'Estático',
    subtitle: 'Sin movimiento',
    swatch: 'linear-gradient(135deg, #111827 0%, #1f2937 100%)',
  },
  {
    id: 'aurora-gold',
    name: 'Aurora Oro',
    subtitle: 'Lujo cálido',
    swatch: 'linear-gradient(135deg, #090b10 0%, #6b4c1c 50%, #d4a853 100%)',
  },
  {
    id: 'nebula-blue',
    name: 'Nebulosa Azul',
    subtitle: 'Keynote tech',
    swatch: 'linear-gradient(135deg, #04091a 0%, #1d4ed8 52%, #38bdf8 100%)',
  },
  {
    id: 'bokeh-studio',
    name: 'Bokeh Estudio',
    subtitle: 'Luces suaves',
    swatch: 'linear-gradient(135deg, #101218 0%, #4b3a22 50%, #f5d08a 100%)',
  },
  {
    id: 'editorial-waves',
    name: 'Ondas Editorial',
    subtitle: 'Flujo elegante',
    swatch: 'linear-gradient(135deg, #0c1220 0%, #334155 55%, #94a3b8 100%)',
  },
  {
    id: 'grid-horizon',
    name: 'Horizonte Grid',
    subtitle: 'Profundidad 3D',
    swatch: 'linear-gradient(135deg, #060911 0%, #0f172a 55%, #38bdf8 100%)',
  },
  {
    id: 'silk-warm',
    name: 'Seda Cálida',
    subtitle: 'Terracota suave',
    swatch: 'linear-gradient(135deg, #1a0f0c 0%, #7c351e 54%, #eab083 100%)',
  },
  {
    id: 'emerald-flow',
    name: 'Flujo Esmeralda',
    subtitle: 'Ejecutivo vivo',
    swatch: 'linear-gradient(135deg, #041914 0%, #0f766e 55%, #34d399 100%)',
  },
  {
    id: 'spotlight-dust',
    name: 'Reflector & Polvo',
    subtitle: 'Teatro premium',
    swatch: 'linear-gradient(135deg, #050608 0%, #27272a 52%, #fef08a 100%)',
  },
];

export const DEFAULT_ANIMATED_BACKDROP: AnimatedBackdropConfig = {
  id: 'none',
  speed: 1,
  intensity: 75,
};

export function normalizeAnimatedBackdrop(
  cfg?: Partial<AnimatedBackdropConfig> | null
): AnimatedBackdropConfig {
  const validIds = new Set<AnimatedBackdropId>(ANIMATED_BACKDROPS.map((b) => b.id));
  const id = cfg?.id && validIds.has(cfg.id) ? cfg.id : 'none';
  const speed = Math.max(0.3, Math.min(2.0, typeof cfg?.speed === 'number' && Number.isFinite(cfg.speed) ? cfg.speed : 1));
  const intensity = Math.max(0, Math.min(100, typeof cfg?.intensity === 'number' && Number.isFinite(cfg.intensity) ? cfg.intensity : 75));
  return { id, speed, intensity };
}

function drawGlowingBlob(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  colorInner: string,
  colorOuter: string
) {
  const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
  grad.addColorStop(0, colorInner);
  grad.addColorStop(1, colorOuter);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Draws one of 8 procedural looping animated backdrops onto any Canvas2D surface.
 * Deterministic with respect to [timeSec] so live playback, recording, HDMI, and static posters match.
 */
export function drawAnimatedBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  config: AnimatedBackdropConfig | undefined | null,
  timeSec: number,
  clearFirst = true
): void {
  const norm = normalizeAnimatedBackdrop(config);
  if (norm.id === 'none' || norm.intensity <= 0) return;

  const t = (Number.isFinite(timeSec) ? timeSec : 0) * norm.speed;
  const k = norm.intensity / 100;

  ctx.save();
  if (clearFirst) {
    ctx.fillStyle = '#07090D';
    ctx.fillRect(0, 0, width, height);
  }

  switch (norm.id) {
    case 'aurora-gold': {
      const base = ctx.createLinearGradient(0, 0, width, height);
      base.addColorStop(0, '#07090E');
      base.addColorStop(0.5, '#120F0A');
      base.addColorStop(1, '#080B12');
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, width, height);

      drawGlowingBlob(
        ctx,
        width * (0.28 + 0.16 * Math.sin(t * 0.45)),
        height * (0.36 + 0.14 * Math.cos(t * 0.38)),
        width * 0.44,
        `rgba(212, 168, 83, ${(0.34 * k).toFixed(3)})`,
        'rgba(212, 168, 83, 0)'
      );
      drawGlowingBlob(
        ctx,
        width * (0.74 + 0.14 * Math.cos(t * 0.32)),
        height * (0.64 + 0.16 * Math.sin(t * 0.41)),
        width * 0.46,
        `rgba(180, 120, 42, ${(0.3 * k).toFixed(3)})`,
        'rgba(180, 120, 42, 0)'
      );
      drawGlowingBlob(
        ctx,
        width * (0.5 + 0.2 * Math.sin(t * 0.25 + 1.2)),
        height * (0.22 + 0.1 * Math.sin(t * 0.52)),
        width * 0.34,
        `rgba(253, 224, 145, ${(0.18 * k).toFixed(3)})`,
        'rgba(253, 224, 145, 0)'
      );
      break;
    }

    case 'nebula-blue': {
      const base = ctx.createLinearGradient(0, 0, 0, height);
      base.addColorStop(0, '#040919');
      base.addColorStop(1, '#091124');
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, width, height);

      drawGlowingBlob(
        ctx,
        width * (0.3 + 0.18 * Math.cos(t * 0.36)),
        height * (0.34 + 0.16 * Math.sin(t * 0.42)),
        width * 0.46,
        `rgba(37, 99, 235, ${(0.38 * k).toFixed(3)})`,
        'rgba(37, 99, 235, 0)'
      );
      drawGlowingBlob(
        ctx,
        width * (0.72 + 0.16 * Math.sin(t * 0.28)),
        height * (0.56 + 0.18 * Math.cos(t * 0.35)),
        width * 0.42,
        `rgba(56, 189, 248, ${(0.28 * k).toFixed(3)})`,
        'rgba(56, 189, 248, 0)'
      );
      drawGlowingBlob(
        ctx,
        width * (0.52 + 0.14 * Math.sin(t * 0.48 + 2.1)),
        height * (0.78 + 0.08 * Math.cos(t * 0.4)),
        width * 0.32,
        `rgba(99, 102, 241, ${(0.24 * k).toFixed(3)})`,
        'rgba(99, 102, 241, 0)'
      );
      break;
    }

    case 'bokeh-studio': {
      const base = ctx.createLinearGradient(0, 0, width, height);
      base.addColorStop(0, '#0B0D14');
      base.addColorStop(1, '#14110D');
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, width, height);

      for (let i = 0; i < 16; i++) {
        const seed = i * 2.39996;
        const bx = width * ((0.08 + ((i * 0.173) % 0.84)) + 0.05 * Math.sin(t * (0.28 + (i % 4) * 0.08) + seed));
        const by = height * ((0.1 + ((i * 0.291) % 0.8)) + 0.07 * Math.cos(t * (0.24 + (i % 3) * 0.09) + seed));
        const br = width * (0.045 + (i % 5) * 0.018);
        const warm = i % 3 !== 0;
        const alpha = (warm ? 0.14 : 0.1) * k * (0.65 + 0.35 * Math.sin(t * 0.7 + seed));
        drawGlowingBlob(
          ctx,
          bx,
          by,
          br,
          warm ? `rgba(244, 198, 114, ${alpha.toFixed(3)})` : `rgba(125, 211, 252, ${alpha.toFixed(3)})`,
          'rgba(0,0,0,0)'
        );
      }
      break;
    }

    case 'editorial-waves': {
      const base = ctx.createLinearGradient(0, 0, 0, height);
      base.addColorStop(0, '#090E18');
      base.addColorStop(1, '#111827');
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, width, height);

      const bands = 4;
      for (let b = 0; b < bands; b++) {
        ctx.beginPath();
        const baseY = height * (0.38 + b * 0.16);
        ctx.moveTo(0, height);
        const steps = 28;
        for (let i = 0; i <= steps; i++) {
          const x = (i / steps) * width;
          const phase = (i / steps) * Math.PI * 2.4 + t * (0.55 - b * 0.08) + b * 1.4;
          const y = baseY + Math.sin(phase) * height * 0.055 + Math.cos(phase * 0.6) * height * 0.025;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(width, height);
        ctx.closePath();
        const alpha = (0.09 + b * 0.035) * k;
        ctx.fillStyle = b % 2 === 0 ? `rgba(148, 163, 184, ${alpha.toFixed(3)})` : `rgba(212, 168, 83, ${(alpha * 0.72).toFixed(3)})`;
        ctx.fill();
      }
      break;
    }

    case 'grid-horizon': {
      const base = ctx.createLinearGradient(0, 0, 0, height);
      base.addColorStop(0, '#05070E');
      base.addColorStop(0.48, '#0B1325');
      base.addColorStop(1, '#060A14');
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, width, height);

      const horizonY = height * 0.48;
      drawGlowingBlob(
        ctx,
        width * 0.5,
        horizonY,
        width * 0.42,
        `rgba(56, 189, 248, ${(0.22 * k).toFixed(3)})`,
        'rgba(56, 189, 248, 0)'
      );

      ctx.strokeStyle = `rgba(56, 189, 248, ${(0.22 * k).toFixed(3)})`;
      ctx.lineWidth = Math.max(1, width * 0.0011);

      // Perspective vertical lines
      for (let i = -8; i <= 8; i++) {
        ctx.beginPath();
        ctx.moveTo(width * 0.5 + i * width * 0.04, horizonY);
        ctx.lineTo(width * 0.5 + i * width * 0.16, height);
        ctx.stroke();
      }

      // Scrolling horizontal depth lines
      const rows = 10;
      const scroll = (t * 0.35) % 1;
      for (let r = 0; r < rows; r++) {
        const d = (r + scroll) / rows;
        const y = horizonY + d * d * (height - horizonY);
        ctx.globalAlpha = Math.min(1, d * 1.15);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      break;
    }

    case 'silk-warm': {
      const base = ctx.createLinearGradient(0, 0, width, height);
      base.addColorStop(0, '#1A0E0A');
      base.addColorStop(0.6, '#26140E');
      base.addColorStop(1, '#120A08');
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, width, height);

      drawGlowingBlob(
        ctx,
        width * (0.24 + 0.15 * Math.sin(t * 0.34)),
        height * (0.45 + 0.2 * Math.cos(t * 0.29)),
        width * 0.48,
        `rgba(194, 92, 48, ${(0.32 * k).toFixed(3)})`,
        'rgba(194, 92, 48, 0)'
      );
      drawGlowingBlob(
        ctx,
        width * (0.76 + 0.14 * Math.cos(t * 0.38)),
        height * (0.42 + 0.18 * Math.sin(t * 0.32)),
        width * 0.44,
        `rgba(244, 195, 155, ${(0.22 * k).toFixed(3)})`,
        'rgba(244, 195, 155, 0)'
      );
      break;
    }

    case 'emerald-flow': {
      const base = ctx.createLinearGradient(0, 0, width, height);
      base.addColorStop(0, '#041713');
      base.addColorStop(0.5, '#07241E');
      base.addColorStop(1, '#040D0B');
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, width, height);

      drawGlowingBlob(
        ctx,
        width * (0.32 + 0.18 * Math.sin(t * 0.4)),
        height * (0.35 + 0.15 * Math.cos(t * 0.33)),
        width * 0.46,
        `rgba(16, 185, 129, ${(0.28 * k).toFixed(3)})`,
        'rgba(16, 185, 129, 0)'
      );
      drawGlowingBlob(
        ctx,
        width * (0.72 + 0.14 * Math.cos(t * 0.3)),
        height * (0.68 + 0.14 * Math.sin(t * 0.44)),
        width * 0.44,
        `rgba(13, 148, 136, ${(0.3 * k).toFixed(3)})`,
        'rgba(13, 148, 136, 0)'
      );
      break;
    }

    case 'spotlight-dust': {
      ctx.fillStyle = '#06070A';
      ctx.fillRect(0, 0, width, height);

      const coneX = width * (0.5 + 0.16 * Math.sin(t * 0.28));
      const beam = ctx.createRadialGradient(coneX, -height * 0.08, width * 0.02, coneX, height * 0.55, height * 1.15);
      beam.addColorStop(0, `rgba(254, 240, 138, ${(0.24 * k).toFixed(3)})`);
      beam.addColorStop(0.42, `rgba(212, 168, 83, ${(0.1 * k).toFixed(3)})`);
      beam.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = beam;
      ctx.fillRect(0, 0, width, height);

      // Subtle floating dust motes
      for (let i = 0; i < 34; i++) {
        const seed = i * 4.13;
        const px = ((i * 0.197 + Math.sin(t * 0.18 + seed) * 0.04) % 1 + 1) % 1;
        const py = ((i * 0.131 - t * (0.018 + (i % 4) * 0.006)) % 1 + 1) % 1;
        const radius = Math.max(1, width * (0.0012 + (i % 3) * 0.0008));
        const a = (0.14 + 0.22 * (0.5 + 0.5 * Math.sin(t * 1.1 + seed))) * k;
        ctx.fillStyle = `rgba(253, 230, 138, ${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px * width, py * height, radius, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
  }

  ctx.restore();
}
