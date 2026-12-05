import type { DictEntry } from './dictionary';

export type PaperSize = 'letter' | 'a4';
export type DuplexFlip = 'long' | 'short';
export type CardSize = 'index3x5' | 'business' | 'postcard';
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

const CARD_SIZES: Record<CardSize, CardDimensions> = {
  index3x5: { width: 360, height: 216 },
  business: { width: 252, height: 144 },
  postcard: { width: 360, height: 216 },
};

const MIN_PAGE_GAP = 12;
const RASTER_SCALE = 3;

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
  cardSize: CardSize,
  orientation: CardOrientation,
  printMethod: PrintMethod,
  cardsPerPage?: number,
): CardLayout {
  const baseDimensions = CARD_SIZES[cardSize];
  const dimensions =
    orientation === 'horizontal'
      ? baseDimensions
      : { width: baseDimensions.height, height: baseDimensions.width };
  const templateHeight = printMethod === 'fold' ? dimensions.height * 2 : dimensions.height;
  const maxCardsPerRow = Math.max(
    1,
    Math.floor(
      (pageSize.width - 2 * MIN_PAGE_GAP + MIN_PAGE_GAP) / (dimensions.width + MIN_PAGE_GAP),
    ),
  );
  const maxCardsPerColumn = Math.max(
    1,
    Math.floor(
      (pageSize.height - 2 * MIN_PAGE_GAP + MIN_PAGE_GAP) / (templateHeight + MIN_PAGE_GAP),
    ),
  );
  const maxCardsPerPage = maxCardsPerRow * maxCardsPerColumn;
  const requestedCards = Math.min(
    maxCardsPerPage,
    Math.max(1, Math.floor(cardsPerPage ?? maxCardsPerPage)),
  );
  const cardsPerRow = Math.min(maxCardsPerRow, requestedCards);
  const cardsPerColumn = Math.ceil(requestedCards / cardsPerRow);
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

function wrapDefinition(definition: string, maxCharacters: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const character of definition.replaceAll('/', '; ')) {
    if (line.length >= maxCharacters && character === ' ') {
      lines.push(line);
      line = '';
    } else {
      line += character;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 6);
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
    const fontSize =
      Math.min(56, Math.max(32, dimensions.height * 0.28)) *
      (entry.simplified.length > 4 ? 0.78 : 1);
    return (
      border +
      `<text x="${centerX}" y="${position.y + dimensions.height / 2}" text-anchor="middle" ` +
      `dominant-baseline="middle" class="hanzi" font-size="${fontSize}">${escapeXml(entry.simplified)}</text>`
    );
  }

  const pinyinFontSize = Math.min(30, Math.max(16, dimensions.width * 0.14));
  const definitionFontSize = Math.min(18, Math.max(10, dimensions.width * 0.08));
  const lines = wrapDefinition(entry.definition, Math.max(12, Math.floor(dimensions.width / 12)));
  const definitionMarkup = lines
    .map(
      (line, index) =>
        `<tspan x="${centerX}" dy="${index === 0 ? 0 : 24}">${escapeXml(line)}</tspan>`,
    )
    .join('');
  return (
    border +
    `<text x="${centerX}" y="${position.y + dimensions.height * 0.3}" text-anchor="middle" ` +
    `class="pinyin" font-size="${pinyinFontSize}">${escapeXml(entry.pinyinAccented)}</text>` +
    `<text x="${centerX}" y="${position.y + dimensions.height * 0.44}" text-anchor="middle" ` +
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
  cardSize: CardSize,
  orientation: CardOrientation,
  cardsPerPage?: number,
): string {
  const layout = getCardLayout(pageSize, cardSize, orientation, 'duplex', cardsPerPage);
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
  cardSize: CardSize,
  orientation: CardOrientation,
  cardsPerPage?: number,
): string {
  const layout = getCardLayout(pageSize, cardSize, orientation, 'fold', cardsPerPage);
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
  cardSize: CardSize = 'index3x5',
  printMethod: PrintMethod = 'fold',
  orientation: CardOrientation = 'horizontal',
  cardsPerPage?: number,
): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib');
  const pageSize = PAGE_SIZES[paperSize];
  const pdf = await PDFDocument.create();
  const cardCount = getCardLayout(pageSize, cardSize, orientation, printMethod, cardsPerPage)
    .positions.length;

  for (let start = 0; start < entries.length; start += cardCount) {
    const pageEntries = entries.slice(start, start + cardCount);
    const pageSvg =
      printMethod === 'fold'
        ? createFoldPageSvg(pageEntries, pageSize, cardSize, orientation, cardsPerPage)
        : createDuplexPageSvg(
            pageEntries,
            pageSize,
            true,
            duplexFlip,
            cardSize,
            orientation,
            cardsPerPage,
          );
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
        cardSize,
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

export function getPaperFlashcardCapacity(
  paperSize: PaperSize,
  cardSize: CardSize,
  printMethod: PrintMethod,
  orientation: CardOrientation,
): number {
  return getCardLayout(PAGE_SIZES[paperSize], cardSize, orientation, printMethod).positions.length;
}

export function createPaperFlashcardPreviewSvg(
  entries: DictEntry[],
  paperSize: PaperSize,
  duplexFlip: DuplexFlip = 'long',
  cardSize: CardSize = 'index3x5',
  printMethod: PrintMethod = 'fold',
  orientation: CardOrientation = 'horizontal',
  cardsPerPage?: number,
): string {
  const pageSize = PAGE_SIZES[paperSize];
  return printMethod === 'fold'
    ? createFoldPageSvg(entries, pageSize, cardSize, orientation, cardsPerPage)
    : createDuplexPageSvg(entries, pageSize, true, duplexFlip, cardSize, orientation, cardsPerPage);
}
