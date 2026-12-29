# LuminaSlide Studio v2 Pro

Estudio editorial web profesional para importar diapositivas estáticas (PDF de NotebookLM, imágenes `PNG`/`JPG`/`WEBP` o archivos `.pptx`), realizar **Cirugía OCR local en 1 clic**, retocar fondos sin APIs de pago, controlar tipografía, capas y color de cine, ensayar con un **Coach de Oratoria en vivo**, proyectar con **Cámara 2.5D, Foco Linterna y Puntero Láser**, y exportar a **PowerPoint editable (`.pptx`)**, **PDF Guion del Orador**, PDF HD, imágenes `1920×1080` y **video `.webm`**.

## Novedades v2 Pro

1. **Cirugía NotebookLM (OCR Local en Español, 100% sin conexión)**
   - Detecta automáticamente bloques de texto incrustados (`tesseract.js` v6 servido localmente desde `/ocr/*`).
   - Estrategia **Modo TED** en 1 clic: conserva el titular como capa editable, borra marcas de agua con el Parche Inteligente y traslada párrafos densos al **Guion Numerado**.
2. **Escenario Pro en Vivo**
   - **Cámara Virtual 2.5D** (`C`): define marcos `16:9` de zoom (`Cam 1`, `Cam 2`…) sobre diagramas e infografías; en vivo navega suavemente con paralaje sincronizado en la *Ventana Público*.
   - **Revelado progresivo por clic (`Builds`)**: muestra elementos paso a paso (`Clic 1`, `Clic 2`, …).
   - **Foco Linterna (`S`)**, **Puntero Láser (`L`)** y **Marcador en vivo (`D`)** sincronizados vía `BroadcastChannel`.
   - **Grabación en vivo** de la presentación + voz en `.webm`.
3. **Estudio Visual Avanzado**
   - **Árbol de Capas (`Capas`)** con modos de fusión (*Normal*, *Multiplicar*, *Trama*, *Superponer*, *Luz Suave*, *Sobreexponer*, *Diferencia*) y auto-secuencia `1..N`.
   - **Deslizador Antes / Después** (`\`) sobre el lienzo.
   - **Paleta automática de la escena** (k-means) + armonización de acentos + botón **«Aplicar estilo a toda la presentación»**.
   - **Alineación rápida en 6 ejes** dentro de los márgenes seguros `1920×1080`.
4. **Coach de Ensayo, Snapshots & Nuevas Exportaciones**
   - **Modo Ensayar**: teleprompter con marcapasos auto-scroll (`PPM`), reconocimiento de voz opcional (`es-ES`), medidor de nivel, ritmo **Palabras por Minuto (PPM)** y detector de muletillas (*eh, este, o sea, bueno, digamos, entonces…*).
   - **Historial de Versiones (Snapshots)** guardado localmente en `IndexedDB`.
   - **PDF Guion del Orador** (A4 vertical con miniatura 16:9, tiempos y párrafos numerados).
   - **Video Showcase HD (`.webm`)** automático con fundidos y *Ken Burns*.

## Desarrollo local

```bash
bun install
bun run dev
bun run build
npm start
```

## Desplegar en Render

El repositorio incluye un blueprint [render.yaml](render.yaml) configurado como **Static Site gratuito** (sin *cold starts* y con el motor OCR local incluido en `./dist/ocr/*`).

- **Opción 1 (1 clic):** [Desplegar en Render](https://render.com/deploy?repo=https://github.com/brookszack58-lgtm/luminaslide-studio)
- **Configuración manual en Render:**
  - **Build Command:** `npm install && npm run build`
  - **Publish Directory:** `./dist`
  - **Rewrite SPA:** `/*` → `/index.html`
