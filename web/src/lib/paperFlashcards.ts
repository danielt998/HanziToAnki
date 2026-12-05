import type { DictEntry } from './dictionary';

export type PaperSize = 'letter' | 'a4';
export type DuplexFlip = 'long' | 'short';
export type CardOrientation = 'horizontal' | 'vertical';
export type PrintMethod = 'fold' | 'duplex';

interface PageSize {
  width: number;
  height: number;
}

interface CardPosition {
  x: number;
  y: number;
}

interface CardDimensions {
  width: number;
  height: number;
}

interface CardLayout {
  dimensions: CardDimensions;
  positions: CardPosition[];
}

const PAGE_SIZES: Record<PaperSize, PageSize> = {
  letter: { width: 612, height: 792 },
  a4: { width: 595.28, height: 841.89 },
};

const MIN_PAGE_GAP = 12;
const RASTER_SCALE = 3;
const CARD_ASPECT_RATIO = 5 / 3;
const CARD_COUNT_OPTIONS = [1, 2, 4, 6, 8] as const;
const PINYIN_HORIZONTAL_PADDING = 32;

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function getCardLayout(
  pageSize: PageSize,
  orientation: CardOrientation,
  printMethod: PrintMethod,
  cardsPerPage?: number,
): CardLayout {
  const requestedCards = Math.max(1, Math.floor(cardsPerPage ?? 1));
  const aspectRatio = orientation === 'horizontal' ? CARD_ASPECT_RATIO : 1 / CARD_ASPECT_RATIO;
  let bestLayout:
    | { columns: number; rows: number; dimensions: CardDimensions; area: number }
    | undefined;

  for (let rows = 1; rows <= requestedCards; rows += 1) {
    if (requestedCards % rows !== 0) continue;
    const columns = requestedCards / rows;
    const cellWidth = (pageSize.width - (columns + 1) * MIN_PAGE_GAP) / columns;
    const cellHeight =
      (pageSize.height - (rows + 1) * MIN_PAGE_GAP) / (rows * (printMethod === 'fold' ? 2 : 1));
    const width = Math.min(cellWidth, cellHeight * aspectRatio);
    const height = width / aspectRatio;
    const area = width * height;
    if (
      width > 0 &&
      height > 0 &&
      (!bestLayout ||
        area > bestLayout.area ||
        (area === bestLayout.area && orientation === 'horizontal' && columns > bestLayout.columns))
    ) {
      bestLayout = { columns, rows, dimensions: { width, height }, area };
    }
  }

  if (!bestLayout) {
    throw new Error('The selected paper flashcard layout does not fit on the page.');
  }

  const { columns: cardsPerRow, rows: cardsPerColumn, dimensions } = bestLayout;
  const templateHeight = printMethod === 'fold' ? dimensions.height * 2 : dimensions.height;
  const horizontalGap = (pageSize.width - cardsPerRow * dimensions.width) / (cardsPerRow + 1);
  const verticalGap = (pageSize.height - cardsPerColumn * templateHeight) / (cardsPerColumn + 1);
  const positions = Array.from({ length: requestedCards }, (_, index) => {
    const column = index % cardsPerRow;
    const row = Math.floor(index / cardsPerRow);
    return {
      x: horizontalGap + column * (dimensions.width + horizontalGap),
      y: verticalGap + row * (templateHeight + verticalGap),
    };
  });
  return { dimensions, positions };
}

function mirrorPosition(
  position: CardPosition,
  pageSize: PageSize,
  duplexFlip: DuplexFlip,
  dimensions: CardDimensions,
): CardPosition {
  return duplexFlip === 'long'
    ? { x: pageSize.width - position.x - dimensions.width, y: position.y }
    : { x: position.x, y: pageSize.height - position.y - dimensions.height };
}

function wrapText(text: string, maxCharacters: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.replaceAll('/', '; ').split(/\s+/).filter(Boolean)) {
    let remaining = word;
    while (remaining.length > maxCharacters) {
      if (line) {
        lines.push(line);
        line = '';
      }
      lines.push(remaining.slice(0, maxCharacters));
      remaining = remaining.slice(maxCharacters);
    }
    if (!remaining) continue;
    const candidate = line ? `${line} ${remaining}` : remaining;
    if (candidate.length > maxCharacters && line) {
      lines.push(line);
      line = remaining;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 6);
}

function wrapHanzi(word: string, maxCharacters: number): string[] {
  const characters = Array.from(word);
  const lines: string[] = [];
  for (let index = 0; index < characters.length; index += maxCharacters) {
    lines.push(characters.slice(index, index + maxCharacters).join(''));
  }
  return lines;
}

function cardMarkup(
  entry: DictEntry | undefined,
  position: CardPosition,
  dimensions: CardDimensions,
  front: boolean,
): string {
  const border =
    `<rect x="${position.x}" y="${position.y}" width="${dimensions.width}" height="${dimensions.height}" ` +
    'fill="#ffffff" stroke="#111111" stroke-width="1.5"/>';
  if (!entry) return border;

  const centerX = position.x + dimensions.width / 2;
  if (front) {
    const baseFontSize = Math.min(56, Math.max(24, dimensions.height * 0.28));
    const maxCharacters = Math.max(1, Math.floor((dimensions.width - 24) / baseFontSize));
    const lines = wrapHanzi(entry.simplified, maxCharacters);
    const fontSize = Math.min(baseFontSize, (dimensions.height * 0.78) / lines.length);
    const lineHeight = fontSize * 1.15;
    const hanziMarkup = lines
      .map(
        (line, index) =>
          `<text x="${centerX}" y="${position.y + dimensions.height / 2 + (index - (lines.length - 1) / 2) * lineHeight}" ` +
          'text-anchor="middle" dominant-baseline="middle" class="hanzi" ' +
          `font-size="${fontSize}">${escapeXml(line)}</text>`,
      )
      .join('');
    return border + hanziMarkup;
  }

  let pinyinFontSize = Math.min(30, Math.max(14, dimensions.width * 0.14));
  let pinyinLines = wrapText(
    entry.pinyinAccented,
    Math.max(
      8,
      Math.floor((dimensions.width - PINYIN_HORIZONTAL_PADDING) / (pinyinFontSize * 0.6)),
    ),
  );
  while (
    pinyinLines.length * pinyinFontSize * 1.15 > dimensions.height * 0.2 &&
    pinyinFontSize > 10
  ) {
    pinyinFontSize -= 1;
    pinyinLines = wrapText(
      entry.pinyinAccented,
      Math.max(
        8,
        Math.floor((dimensions.width - PINYIN_HORIZONTAL_PADDING) / (pinyinFontSize * 0.6)),
      ),
    );
  }
  const pinyinLineHeight = pinyinFontSize * 1.15;
  const pinyinStartY =
    position.y + dimensions.height * 0.3 - ((pinyinLines.length - 1) * pinyinLineHeight) / 2;
  const pinyinMarkup = pinyinLines
    .map(
      (line, index) =>
        `<tspan x="${centerX}" dy="${index === 0 ? 0 : pinyinLineHeight}">${escapeXml(line)}</tspan>`,
    )
    .join('');
  let definitionFontSize = Math.min(18, Math.max(9, dimensions.width * 0.08));
  let lines = wrapText(
    entry.definition,
    Math.max(12, Math.floor(dimensions.width / (definitionFontSize * 0.55))),
  );
  while (
    lines.length * definitionFontSize * 1.25 > dimensions.height * 0.42 &&
    definitionFontSize > 8
  ) {
    definitionFontSize -= 1;
    lines = wrapText(
      entry.definition,
      Math.max(12, Math.floor(dimensions.width / (definitionFontSize * 0.55))),
    );
  }
  const definitionLineHeight = definitionFontSize * 1.25;
  const definitionStartY =
    position.y + dimensions.height * 0.55 - ((lines.length - 1) * definitionLineHeight) / 2;
  const definitionMarkup = lines
    .map(
      (line, index) =>
        `<tspan x="${centerX}" dy="${index === 0 ? 0 : definitionLineHeight}">${escapeXml(line)}</tspan>`,
    )
    .join('');
  return (
    border +
    `<text x="${centerX}" y="${pinyinStartY}" text-anchor="middle" ` +
    `class="pinyin" font-size="${pinyinFontSize}">${pinyinMarkup}</text>` +
    `<text x="${centerX}" y="${definitionStartY}" text-anchor="middle" ` +
    `class="definition" font-size="${definitionFontSize}">${definitionMarkup}</text>`
  );
}

function svgDocument(pageSize: PageSize, content: string): string {
  const width = pageSize.width * RASTER_SCALE;
  const height = pageSize.height * RASTER_SCALE;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" ` +
    `viewBox="0 0 ${pageSize.width} ${pageSize.height}">` +
    '<rect width="100%" height="100%" fill="#ffffff"/>' +
    '<style>' +
    'text { fill: #000000; font-family: "Noto Sans SC", "PingFang SC", sans-serif; font-weight: 700; }' +
    '.definition { font-weight: 400; }' +
    '</style>' +
    content +
    '</svg>'
  );
}

function createDuplexPageSvg(
  entries: DictEntry[],
  pageSize: PageSize,
  front: boolean,
  duplexFlip: DuplexFlip,
  orientation: CardOrientation,
  cardsPerPage?: number,
): string {
  const layout = getCardLayout(pageSize, orientation, 'duplex', cardsPerPage);
  const content = layout.positions
    .map((position, index) => {
      const cardPosition = front
        ? position
        : mirrorPosition(position, pageSize, duplexFlip, layout.dimensions);
      return cardMarkup(entries[index], cardPosition, layout.dimensions, front);
    })
    .join('');
  return svgDocument(pageSize, content);
}

function createFoldPageSvg(
  entries: DictEntry[],
  pageSize: PageSize,
  orientation: CardOrientation,
  cardsPerPage?: number,
): string {
  const layout = getCardLayout(pageSize, orientation, 'fold', cardsPerPage);
  const content = layout.positions
    .map((position, index) => {
      const backPosition = {
        x: position.x,
        y: position.y + layout.dimensions.height,
      };
      const backCenterX = backPosition.x + layout.dimensions.width / 2;
      const backCenterY = backPosition.y + layout.dimensions.height / 2;
      return (
        cardMarkup(entries[index], position, layout.dimensions, true) +
        `<g transform="rotate(180 ${backCenterX} ${backCenterY})">` +
        cardMarkup(entries[index], backPosition, layout.dimensions, false) +
        '</g>' +
        `<line x1="${position.x}" y1="${backPosition.y}" x2="${position.x + layout.dimensions.width}" ` +
        `y2="${backPosition.y}" stroke="#555555" stroke-width="1" stroke-dasharray="5 4"/>` +
        `<text x="${position.x + layout.dimensions.width - 5}" y="${backPosition.y - 4}" ` +
        'text-anchor="end" font-size="7" font-weight="400">FOLD</text>'
      );
    })
    .join('');
  return svgDocument(pageSize, content);
}

async function svgToPng(svg: string): Promise<Uint8Array> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('The paper flashcard page could not be rendered.'));
      image.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas rendering is not supported by this browser.');
    context.drawImage(image, 0, 0);

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('The paper flashcard page could not be encoded.');
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function generatePaperFlashcardPdf(
  entries: DictEntry[],
  paperSize: PaperSize,
  duplexFlip: DuplexFlip = 'long',
  printMethod: PrintMethod = 'fold',
  orientation: CardOrientation = 'horizontal',
  cardsPerPage = 1,
): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib');
  const pageSize = PAGE_SIZES[paperSize];
  const pdf = await PDFDocument.create();
  const cardCount = getCardLayout(pageSize, orientation, printMethod, cardsPerPage).positions
    .length;

  for (let start = 0; start < entries.length; start += cardCount) {
    const pageEntries = entries.slice(start, start + cardCount);
    const pageSvg =
      printMethod === 'fold'
        ? createFoldPageSvg(pageEntries, pageSize, orientation, cardsPerPage)
        : createDuplexPageSvg(pageEntries, pageSize, true, duplexFlip, orientation, cardsPerPage);
    const pagePng = await svgToPng(pageSvg);
    const page = pdf.addPage([pageSize.width, pageSize.height]);
    const image = await pdf.embedPng(pagePng);
    page.drawImage(image, {
      x: 0,
      y: 0,
      width: pageSize.width,
      height: pageSize.height,
    });

    if (printMethod === 'duplex') {
      const backSvg = createDuplexPageSvg(
        pageEntries,
        pageSize,
        false,
        duplexFlip,
        orientation,
        cardsPerPage,
      );
      const backPng = await svgToPng(backSvg);
      const backPage = pdf.addPage([pageSize.width, pageSize.height]);
      const backImage = await pdf.embedPng(backPng);
      backPage.drawImage(backImage, {
        x: 0,
        y: 0,
        width: pageSize.width,
        height: pageSize.height,
      });
    }
  }

  return pdf.save();
}

export function getPaperFlashcardOptions(): number[] {
  return [...CARD_COUNT_OPTIONS];
}

export function createPaperFlashcardPreviewSvg(
  entries: DictEntry[],
  paperSize: PaperSize,
  duplexFlip: DuplexFlip = 'long',
  printMethod: PrintMethod = 'fold',
  orientation: CardOrientation = 'horizontal',
  cardsPerPage = 1,
): string {
  const pageSize = PAGE_SIZES[paperSize];
  return printMethod === 'fold'
    ? createFoldPageSvg(entries, pageSize, orientation, cardsPerPage)
    : createDuplexPageSvg(entries, pageSize, true, duplexFlip, orientation, cardsPerPage);
}
