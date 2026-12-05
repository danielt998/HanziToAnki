import { Download, FileImage, Image as ImageIcon, LoaderCircle, WandSparkles } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { type DictEntry, dictionaryService } from '../lib/dictionary';
import { segmentText } from '../lib/segmentation';

export interface PosterSvg {
  markup: string;
  width: number;
  height: number;
}

export interface PosterOptions {
  includePinyin: boolean;
  includeDefinitions: boolean;
}

const CELL_WIDTH = 220;
const CELL_HEIGHT = 100;
const LEFT_MARGIN = 100;
const BOTTOM_PADDING = 72;
const TARGET_ASPECT_RATIO = Math.sqrt(2);
const MAX_DEFINITION_LENGTH = 35;
const OUTPUT_SCALE = 3;
const TWO_SLOT_WORD_LENGTH = 5;

function slotCount(word: string): number {
  return Array.from(word).length >= TWO_SLOT_WORD_LENGTH ? 2 : 1;
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function createPosterSvg(
  entries: DictEntry[],
  options: PosterOptions = { includePinyin: true, includeDefinitions: true },
): PosterSvg {
  const totalSlots = entries.reduce((total, entry) => total + slotCount(entry.simplified), 0);
  const columnCount = Math.max(
    2,
    Math.round(Math.sqrt((totalSlots * TARGET_ASPECT_RATIO) / (CELL_WIDTH / CELL_HEIGHT))),
  );
  const placements: Array<{ entry: DictEntry; column: number; row: number }> = [];
  let column = 0;
  let row = 0;

  for (const entry of entries) {
    const span = slotCount(entry.simplified);
    if (column + span > columnCount) {
      row += 1;
      column = 0;
    }
    placements.push({ entry, column, row });
    column += span;
  }

  const rowCount = entries.length === 0 ? 1 : row + 1;
  const gridWidth = LEFT_MARGIN + columnCount * CELL_WIDTH;
  const gridHeight = rowCount * CELL_HEIGHT + BOTTOM_PADDING;
  const width = Math.max(gridWidth, Math.ceil(gridHeight * TARGET_ASPECT_RATIO));
  const height = Math.ceil(width / TARGET_ASPECT_RATIO);
  const text = placements
    .map(({ entry, column: entryColumn, row: entryRow }) => {
      const x = LEFT_MARGIN + entryColumn * CELL_WIDTH;
      const y = CELL_HEIGHT * (entryRow + 1);
      const definition = entry.definition.slice(0, MAX_DEFINITION_LENGTH);
      const pinyin = options.includePinyin
        ? `<text x="${x}" y="${y + 25}" class="pinyin">${escapeXml(entry.pinyinAccented)}</text>`
        : '';
      const definitionText = options.includeDefinitions
        ? `<text x="${x}" y="${y + 50}" class="definition">${escapeXml(definition)}</text>`
        : '';
      return (
        `<text x="${x}" y="${y}" class="word">${escapeXml(entry.simplified)}</text>` +
        pinyin +
        definitionText
      );
    })
    .join('');
  const markup =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width * OUTPUT_SCALE}" ` +
    `height="${height * OUTPUT_SCALE}" viewBox="0 0 ${width} ${height}">` +
    '<rect width="100%" height="100%" fill="#ffffff"/>' +
    '<style>' +
    'text { fill: #000000; font-family: "Noto Sans SC", "PingFang SC", sans-serif; font-weight: 700; }' +
    '.word { font-size: 40px; } .pinyin { font-size: 15px; } .definition { font-size: 10px; }' +
    `</style>${text}</svg>`;

  return { markup, width: width * OUTPUT_SCALE, height: height * OUTPUT_SCALE };
}

export function createPosterSvgs(
  entries: DictEntry[],
  options: PosterOptions = { includePinyin: true, includeDefinitions: true },
  maxSlotsPerPoster?: number,
): PosterSvg[] {
  if (!maxSlotsPerPoster || maxSlotsPerPoster <= 0) {
    return [createPosterSvg(entries, options)];
  }

  const chunks: DictEntry[][] = [];
  let chunk: DictEntry[] = [];
  let slots = 0;
  for (const entry of entries) {
    const entrySlots = slotCount(entry.simplified);
    if (chunk.length > 0 && slots + entrySlots > maxSlotsPerPoster) {
      chunks.push(chunk);
      chunk = [];
      slots = 0;
    }
    chunk.push(entry);
    slots += entrySlots;
  }
  if (chunk.length > 0 || chunks.length === 0) chunks.push(chunk);
  return chunks.map((chunkEntries) => createPosterSvg(chunkEntries, options));
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function downloadPosterSvg(
  entries: DictEntry[],
  filename = 'hanzi-poster.svg',
  options?: PosterOptions,
): void {
  const poster = createPosterSvg(entries, options);
  downloadBlob(new Blob([poster.markup], { type: 'image/svg+xml' }), filename);
}

export function downloadPosterSvgFile(poster: PosterSvg, filename = 'hanzi-poster.svg'): void {
  downloadBlob(new Blob([poster.markup], { type: 'image/svg+xml' }), filename);
}

export function downloadPosterPng(poster: PosterSvg, filename = 'hanzi-poster.png'): void {
  const image = new Image();
  const url = URL.createObjectURL(new Blob([poster.markup], { type: 'image/svg+xml' }));
  image.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = poster.width;
    canvas.height = poster.height;
    const context = canvas.getContext('2d');
    if (!context) {
      URL.revokeObjectURL(url);
      return;
    }
    context.drawImage(image, 0, 0);
    canvas.toBlob((blob) => {
      URL.revokeObjectURL(url);
      if (blob) downloadBlob(blob, filename);
    }, 'image/png');
  };
  image.onerror = () => URL.revokeObjectURL(url);
  image.src = url;
}

export function PosterGenerator() {
  const [text, setText] = useState('');
  const [poster, setPoster] = useState<PosterSvg | null>(null);
  const [status, setStatus] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [includePinyin, setIncludePinyin] = useState(true);
  const [includeDefinitions, setIncludeDefinitions] = useState(true);

  const posterUrl = useMemo(() => {
    if (!poster) return null;
    return URL.createObjectURL(new Blob([poster.markup], { type: 'image/svg+xml' }));
  }, [poster]);

  useEffect(() => {
    return () => {
      if (posterUrl) URL.revokeObjectURL(posterUrl);
    };
  }, [posterUrl]);

  async function generatePoster() {
    if (!text.trim()) {
      setStatus('Paste some Chinese words or text first.');
      return;
    }

    setIsGenerating(true);
    setStatus('Loading dictionary...');
    try {
      await dictionaryService.loadExtendedDictionary();
      const entries = segmentText(text)
        .filter((token) => token.dictEntry)
        .map((token) => token.dictEntry as DictEntry);

      if (entries.length === 0) {
        setPoster(null);
        setStatus('No dictionary words were found in this text.');
      } else {
        setPoster(createPosterSvg(entries, { includePinyin, includeDefinitions }));
        setStatus(`Generated a poster with ${entries.length} words.`);
      }
    } catch {
      setPoster(null);
      setStatus('The poster could not be generated.');
    } finally {
      setIsGenerating(false);
    }
  }

  function downloadSvg() {
    if (!poster) return;
    downloadBlob(new Blob([poster.markup], { type: 'image/svg+xml' }), 'hanzi-poster.svg');
  }

  function downloadPng() {
    if (!poster) return;
    downloadPosterPng(poster);
  }

  return (
    <section className="space-y-6">
      <header className="text-center">
        <div className="inline-flex items-center gap-2 rounded-full bg-chinese-red/10 px-3 py-1 text-xs font-bold uppercase tracking-wider text-chinese-red">
          <FileImage className="h-3.5 w-3.5" aria-hidden="true" />
          Poster Generator
        </div>
        <h1 className="mt-3 font-display text-3xl font-bold text-chinese-ink dark:text-gray-100 sm:text-4xl">
          Poster Generator
        </h1>
        <p className="mx-auto mt-2 max-w-2xl text-sm font-medium text-gray-700 dark:text-gray-400">
          Turn Chinese vocabulary into a scalable, print-ready poster without sending text anywhere.
        </p>
      </header>

      <div className="rounded-2xl border border-paper-border bg-paper-card p-4 shadow-soft dark:border-paper-borderDark dark:bg-paper-cardDark sm:p-6">
        <label
          htmlFor="poster-text"
          className="mb-2 block text-sm font-bold text-chinese-ink dark:text-gray-100"
        >
          Chinese words or text
        </label>
        <textarea
          id="poster-text"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Paste a word list or Chinese passage here..."
          className="min-h-32 w-full resize-y rounded-xl border border-paper-border bg-paper-light p-3 font-hanzi text-lg text-chinese-ink outline-none transition focus:border-chinese-red focus:ring-2 focus:ring-chinese-red/20 dark:border-paper-borderDark dark:bg-paper-dark dark:text-gray-100"
        />
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={generatePoster}
            disabled={isGenerating}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-chinese-red px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-chinese-redHover disabled:cursor-wait disabled:opacity-60"
          >
            {isGenerating ? (
              <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <WandSparkles className="h-4 w-4" aria-hidden="true" />
            )}
            Generate poster
          </button>
          <button
            type="button"
            onClick={downloadSvg}
            disabled={!poster}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-paper-border px-4 py-2.5 text-sm font-bold text-chinese-ink transition hover:border-chinese-red hover:text-chinese-red disabled:cursor-not-allowed disabled:opacity-50 dark:border-paper-borderDark dark:text-gray-100"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Download SVG
          </button>
          <button
            type="button"
            onClick={downloadPng}
            disabled={!poster}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-paper-border px-4 py-2.5 text-sm font-bold text-chinese-ink transition hover:border-chinese-red hover:text-chinese-red disabled:cursor-not-allowed disabled:opacity-50 dark:border-paper-borderDark dark:text-gray-100"
          >
            <ImageIcon className="h-4 w-4" aria-hidden="true" />
            Download PNG
          </button>
        </div>
        <div className="mt-4 flex flex-wrap gap-4 border-t border-paper-border pt-4 dark:border-paper-borderDark">
          <label className="flex items-center gap-2 text-sm font-semibold text-chinese-ink dark:text-gray-100">
            <input
              type="checkbox"
              checked={includePinyin}
              onChange={(event) => setIncludePinyin(event.target.checked)}
              className="h-4 w-4 accent-chinese-red"
            />
            Include pinyin
          </label>
          <label className="flex items-center gap-2 text-sm font-semibold text-chinese-ink dark:text-gray-100">
            <input
              type="checkbox"
              checked={includeDefinitions}
              onChange={(event) => setIncludeDefinitions(event.target.checked)}
              className="h-4 w-4 accent-chinese-red"
            />
            Include definitions
          </label>
        </div>
        <p
          className="mt-3 min-h-5 text-sm font-medium text-gray-700 dark:text-gray-400"
          aria-live="polite"
        >
          {status}
        </p>
      </div>

      <div className="overflow-auto rounded-2xl border border-paper-border bg-gray-100 p-4 dark:border-paper-borderDark dark:bg-gray-800 sm:p-6">
        {posterUrl ? (
          <img
            src={posterUrl}
            alt="Generated Chinese vocabulary poster"
            className="mx-auto h-auto w-full max-w-5xl bg-white shadow-xl"
          />
        ) : (
          <div className="flex min-h-64 items-center justify-center text-center text-sm font-medium text-gray-600 dark:text-gray-400">
            Your poster preview will appear here.
          </div>
        )}
      </div>
    </section>
  );
}
