import { ChatLine, ColoredChunk } from '../types/editor';

/**
 * Preserves existing line visibility states when re-parsing rawText from textarea
 */
export function parseRawTextToLines(rawText: string, existingLines: ChatLine[] = []): ChatLine[] {
  const rawArr = rawText
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  return rawArr.map((text, idx) => {
    const prevSameIndex = existingLines[idx];
    const prevByText = existingLines.find((l) => l.text === text);
    const visible =
      prevSameIndex && prevSameIndex.text === text
        ? prevSameIndex.visible
        : prevByText
        ? prevByText.visible
        : true;

    return {
      id: `${idx}-${ Date.now() }-${Math.random().toString(36).slice(2, 6)}`,
      text,
      visible,
    };
  });
}

/**
 * Cleans SAMP / GTA:World / FiveM chatlog timestamps, IDs, and system clutter
 * e.g. "[21:14:05] * Arina Belov..." -> "* Arina Belov..."
 */
export function cleanChatlogText(rawText: string): string {
  return rawText
    .split('\n')
    .map((line) => {
      let cleaned = line.trim();
      // Remove leading [HH:MM:SS] or [HH:MM:SS.mmm] or (HH:MM:SS) or [HH:MM]
      cleaned = cleaned.replace(/^(\[\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?\]|\(\d{1,2}:\d{2}(?::\d{2})?\))\s*/g, '');
      // Remove leading [ID: 123] tags if present
      cleaned = cleaned.replace(/^\[ID:\s*\d+\]\s*/gi, '');
      // Normalize "*  " double spaces
      cleaned = cleaned.replace(/^\*\s+/, '* ');
      return cleaned.trim();
    })
    .filter((line) => line.length > 0)
    .join('\n');
}

/**
 * Splits emote text so quoted speech "..." inside a * /me or /do line renders in white (#ffffff)
 * while the action remains purple (#c2a2da)
 */
export function splitByQuotes(text: string, baseColor: string, shouldHighlightQuotes: boolean): ColoredChunk[] {
  if (!shouldHighlightQuotes) {
    return [{ color: baseColor, text }];
  }

  const subChunks: ColoredChunk[] = [];
  const regex = /("[^"]*")/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const beforeQuote = text.substring(lastIndex, match.index);
    if (beforeQuote) {
      subChunks.push({ color: baseColor, text: beforeQuote });
    }
    const quoteText = match[1];
    subChunks.push({ color: '#ffffff', text: quoteText });
    lastIndex = regex.lastIndex;
  }

  const afterQuote = text.substring(lastIndex);
  if (afterQuote) {
    subChunks.push({ color: baseColor, text: afterQuote });
  }

  return subChunks.length > 0 ? subChunks : [{ color: baseColor, text }];
}

/**
 * Detects default line color based on GTA:World / SAMP conventions
 */
function detectDefaultLineColor(lineText: string): { isEmote: boolean; defaultColor: string } {
  const stripped = lineText.replace(/^(\{[0-9A-Fa-f]{6}\}\s*)+/, '').trim();
  const isEmote =
    stripped.startsWith('*') ||
    stripped.startsWith('>') ||
    /\(\(\s*[^)]+\s*\)\)$/.test(stripped);

  if (isEmote) {
    return { isEmote: true, defaultColor: '#c2a2da' };
  }

  // Radio lines e.g. ** [CH: 911]
  if (stripped.startsWith('** [') || stripped.startsWith('**[CH')) {
    return { isEmote: false, defaultColor: '#ffec8b' };
  }

  // Whisper / low voice e.g. (fısıldayarak) or (kısık sesle)
  if (/\((fısıldayarak|kısık sesle|sessizce)\)\s*:/i.test(stripped)) {
    return { isEmote: false, defaultColor: '#d0d0d8' };
  }

  return { isEmote: false, defaultColor: '#ffffff' };
}

export function parseLineColorChunks(lineText: string, parseColorsEnabled: boolean): ColoredChunk[] {
  const { isEmote, defaultColor } = detectDefaultLineColor(lineText);

  if (!parseColorsEnabled) {
    const plainText = lineText.replace(/\{[0-9A-Fa-f]{6}\}/g, '');
    return splitByQuotes(plainText, defaultColor, isEmote);
  }

  const chunks: ColoredChunk[] = [];
  const regex = /\{([0-9A-Fa-f]{6})\}/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let currentColor = defaultColor;
  let hasExplicitColor = false;

  while ((match = regex.exec(lineText)) !== null) {
    const textChunk = lineText.substring(lastIndex, match.index);
    if (textChunk) {
      const subChunks = splitByQuotes(textChunk, currentColor, isEmote && !hasExplicitColor);
      chunks.push(...subChunks);
    }
    currentColor = '#' + match[1].toLowerCase();
    hasExplicitColor = true;
    lastIndex = regex.lastIndex;
  }

  const remainingText = lineText.substring(lastIndex);
  if (remainingText || chunks.length === 0) {
    const subChunks = splitByQuotes(remainingText, currentColor, isEmote && !hasExplicitColor);
    chunks.push(...subChunks);
  }

  return chunks;
}

export function wrapColoredChunks(
  ctx: CanvasRenderingContext2D,
  chunks: ColoredChunk[],
  maxWidth: number
): ColoredChunk[][] {
  if (maxWidth <= 100) return [chunks];

  const wrappedLines: ColoredChunk[][] = [];
  let currentLine: ColoredChunk[] = [];
  let currentWidth = 0;

  chunks.forEach((chunk) => {
    const tokens = chunk.text.split(/(\s+)/);
    tokens.forEach((token) => {
      if (!token) return;
      const tokenWidth = ctx.measureText(token).width;

      if (
        currentWidth + tokenWidth > maxWidth &&
        currentLine.length > 0 &&
        token.trim().length > 0
      ) {
        wrappedLines.push(currentLine);
        currentLine = [];
        currentWidth = 0;
      }

      if (currentLine.length === 0 && token.trim().length === 0) {
        return;
      }

      currentLine.push({ color: chunk.color, text: token });
      currentWidth += tokenWidth;
    });
  });

  if (currentLine.length > 0) {
    wrappedLines.push(currentLine);
  }

  return wrappedLines.length > 0 ? wrappedLines : [chunks];
}

/**
 * Generates high-contrast atmospheric GTA Night RP demo scenes so the user can test
 * the canvas, stitching, filters, and chatlog formatting with 1 click.
 */
export function generateSyntheticSceneImage(
  variant: 1 | 2,
  width = 1280,
  height = 720
): Promise<{ img: HTMLImageElement; src: string }> {
  return new Promise((resolve) => {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const g = c.getContext('2d')!;

    if (variant === 1) {
      // Scene 1: Little Seoul / Industrial Alley Night Ambience
      const sky = g.createLinearGradient(0, 0, 0, height);
      sky.addColorStop(0, '#090d18');
      sky.addColorStop(0.55, '#161d31');
      sky.addColorStop(1, '#0d1017');
      g.fillStyle = sky;
      g.fillRect(0, 0, width, height);

      // Distant city neon glow
      const neon1 = g.createRadialGradient(width * 0.72, height * 0.42, 10, width * 0.72, height * 0.42, 360);
      neon1.addColorStop(0, 'rgba(124, 77, 255, 0.32)');
      neon1.addColorStop(1, 'rgba(124, 77, 255, 0)');
      g.fillStyle = neon1;
      g.fillRect(0, 0, width, height);

      const neon2 = g.createRadialGradient(width * 0.28, height * 0.5, 10, width * 0.28, height * 0.5, 290);
      neon2.addColorStop(0, 'rgba(255, 111, 60, 0.22)');
      neon2.addColorStop(1, 'rgba(255, 111, 60, 0)');
      g.fillStyle = neon2;
      g.fillRect(0, 0, width, height);

      // Buildings silhouette
      g.fillStyle = '#0b0e16';
      const buildings = [
        [0, 140, 210, 580],
        [190, 90, 180, 630],
        [350, 180, 220, 540],
        [740, 110, 240, 610],
        [960, 60, 320, 660],
      ];
      buildings.forEach(([bx, by, bw, bh]) => {
        g.fillRect(bx, by, bw, bh);
      });

      // Lit windows
      g.fillStyle = 'rgba(255, 214, 140, 0.28)';
      for (let wx = 770; wx < 1220; wx += 42) {
        for (let wy = 140; wy < 460; wy += 36) {
          if ((wx + wy) % 3 === 0) {
            g.fillRect(wx, wy, 16, 20);
          }
        }
      }

      // Wet asphalt reflection
      const road = g.createLinearGradient(0, height * 0.65, 0, height);
      road.addColorStop(0, '#10131d');
      road.addColorStop(1, '#07080d');
      g.fillStyle = road;
      g.fillRect(0, height * 0.65, width, height * 0.35);

      // Vehicle headlights silhouette on right
      const headlightL = g.createRadialGradient(width * 0.66, height * 0.68, 4, width * 0.66, height * 0.68, 120);
      headlightL.addColorStop(0, 'rgba(255, 244, 214, 0.85)');
      headlightL.addColorStop(0.3, 'rgba(255, 210, 140, 0.25)');
      headlightL.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = headlightL;
      g.fillRect(0, 0, width, height);

      const headlightR = g.createRadialGradient(width * 0.78, height * 0.68, 4, width * 0.78, height * 0.68, 120);
      headlightR.addColorStop(0, 'rgba(255, 244, 214, 0.85)');
      headlightR.addColorStop(0.3, 'rgba(255, 210, 140, 0.25)');
      headlightR.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = headlightR;
      g.fillRect(0, 0, width, height);
    } else {
      // Scene 2: Interior / Safehouse Table Warm Low-key Lighting
      const bg = g.createLinearGradient(0, 0, width, height);
      bg.addColorStop(0, '#120f16');
      bg.addColorStop(0.5, '#1d1724');
      bg.addColorStop(1, '#09080c');
      g.fillStyle = bg;
      g.fillRect(0, 0, width, height);

      const lamp = g.createRadialGradient(width * 0.62, height * 0.28, 15, width * 0.62, height * 0.28, 450);
      lamp.addColorStop(0, 'rgba(255, 183, 94, 0.38)');
      lamp.addColorStop(0.5, 'rgba(124, 77, 255, 0.14)');
      lamp.addColorStop(1, 'rgba(0, 0, 0, 0)');
      g.fillStyle = lamp;
      g.fillRect(0, 0, width, height);

      // Venetian blinds light stripes
      g.fillStyle = 'rgba(255, 220, 170, 0.04)';
      for (let y = 100; y < 520; y += 28) {
        g.fillRect(width * 0.45, y, 460, 10);
      }

      // Table surface
      const table = g.createLinearGradient(0, height * 0.7, 0, height);
      table.addColorStop(0, '#1b1412');
      table.addColorStop(1, '#0b0807');
      g.fillStyle = table;
      g.fillRect(0, height * 0.7, width, height * 0.3);
    }

    const src = c.toDataURL('image/jpeg', 0.92);
    const img = new Image();
    img.onload = () => resolve({ img, src });
    img.src = src;
  });
}
