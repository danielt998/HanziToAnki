import type { DictEntry } from './dictionary';

export type PaperSize = 'letter' | 'a4';
export type DuplexFlip = 'long' | 'short';

interface PageSize {
  width: number;
  height: number;
}

interface CardPosition {
  x: number;
  y: number;
}

const PAGE_SIZES: Record<PaperSize, PageSize> = {
  letter: { width: 612, height: 792 },
  a4: { width: 595.28, height: 841.89 },
};

const CARD_WIDTH = 216;
const CARD_HEIGHT = 360;
const CARDS_PER_ROW = 2;
const CARDS_PER_COLUMN = 2;
const CARDS_PER_PAGE = CARDS_PER_ROW * CARDS_PER_COLUMN;
const RASTER_SCALE = 3;

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function getCardPositions(pageSize: PageSize): CardPosition[] {
  const horizontalGap = (pageSize.width - CARDS_PER_ROW * CARD_WIDTH) / (CARDS_PER_ROW + 1);
  const verticalGap = (pageSize.height - CARDS_PER_COLUMN * CARD_HEIGHT) / (CARDS_PER_COLUMN + 1);
  return Array.from({ length: CARDS_PER_PAGE }, (_, index) => {
    const column = index % CARDS_PER_ROW;
    const row = Math.floor(index / CARDS_PER_ROW);
    return {
      x: horizontalGap + column * (CARD_WIDTH + horizontalGap),
      y: verticalGap + row * (CARD_HEIGHT + verticalGap),
    };
  });
}

function mirrorPosition(
  position: CardPosition,
  pageSize: PageSize,
  duplexFlip: DuplexFlip,
): CardPosition {
  return duplexFlip === 'long'
    ? { x: pageSize.width - position.x - CARD_WIDTH, y: position.y }
    : { x: position.x, y: pageSize.height - position.y - CARD_HEIGHT };
}

function wrapDefinition(definition: string): string[] {
  const lines: string[] = [];
  let line = '';
  for (const character of definition.replaceAll('/', '; ')) {
    if (line.length >= 18 && character === ' ') {
      lines.push(line);
      line = '';
    } else {
      line += character;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 6);
}

function cardMarkup(entry: DictEntry | undefined, position: CardPosition, front: boolean): string {
  const border =
    `<rect x="${position.x}" y="${position.y}" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" ` +
    'fill="#ffffff" stroke="#111111" stroke-width="1.5"/>';
  if (!entry) return border;

  const centerX = position.x + CARD_WIDTH / 2;
  if (front) {
    const fontSize = entry.simplified.length > 4 ? 44 : 56;
    return (
      border +
      `<text x="${centerX}" y="${position.y + CARD_HEIGHT / 2}" text-anchor="middle" ` +
      `dominant-baseline="middle" class="hanzi" font-size="${fontSize}">${escapeXml(entry.simplified)}</text>`
    );
  }

  const lines = wrapDefinition(entry.definition);
  const definitionMarkup = lines
    .map(
      (line, index) =>
        `<tspan x="${centerX}" dy="${index === 0 ? 0 : 24}">${escapeXml(line)}</tspan>`,
    )
    .join('');
  return (
    border +
    `<text x="${centerX}" y="${position.y + 105}" text-anchor="middle" class="pinyin">${escapeXml(entry.pinyinAccented)}</text>` +
    `<text x="${centerX}" y="${position.y + 155}" text-anchor="middle" class="definition">${definitionMarkup}</text>`
  );
}

function createPageSvg(
  entries: DictEntry[],
  pageSize: PageSize,
  front: boolean,
  duplexFlip: DuplexFlip,
): string {
  const positions = getCardPositions(pageSize);
  const cardMarkupText = positions
    .map((position, index) => {
      const cardPosition = front ? position : mirrorPosition(position, pageSize, duplexFlip);
      return cardMarkup(entries[index], cardPosition, front);
    })
    .join('');
  const width = pageSize.width * RASTER_SCALE;
  const height = pageSize.height * RASTER_SCALE;

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" ` +
    `viewBox="0 0 ${pageSize.width} ${pageSize.height}">` +
    '<rect width="100%" height="100%" fill="#ffffff"/>' +
    '<style>' +
    'text { fill: #000000; font-family: "Noto Sans SC", "PingFang SC", sans-serif; font-weight: 700; }' +
    '.pinyin { font-size: 30px; } .definition { font-size: 18px; font-weight: 400; }' +
    '</style>' +
    cardMarkupText +
    '</svg>'
  );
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
): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib');
  const pageSize = PAGE_SIZES[paperSize];
  const pdf = await PDFDocument.create();

  for (let start = 0; start < entries.length; start += CARDS_PER_PAGE) {
    const pageEntries = entries.slice(start, start + CARDS_PER_PAGE);
    const frontPng = await svgToPng(createPageSvg(pageEntries, pageSize, true, duplexFlip));
    const backPng = await svgToPng(createPageSvg(pageEntries, pageSize, false, duplexFlip));

    const frontPage = pdf.addPage([pageSize.width, pageSize.height]);
    const frontImage = await pdf.embedPng(frontPng);
    frontPage.drawImage(frontImage, {
      x: 0,
      y: 0,
      width: pageSize.width,
      height: pageSize.height,
    });

    const backPage = pdf.addPage([pageSize.width, pageSize.height]);
    const backImage = await pdf.embedPng(backPng);
    backPage.drawImage(backImage, {
      x: 0,
      y: 0,
      width: pageSize.width,
      height: pageSize.height,
    });
  }

  return pdf.save();
}
