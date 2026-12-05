import type React from 'react';
import { useEffect, useState } from 'react';
import { ClipboardReader } from './components/ClipboardReader';
import { FlashcardTuner } from './components/FlashcardTuner';
import { type ActiveTab, Navbar } from './components/Navbar';
import { PosterGenerator } from './components/PosterGenerator';
import { SettingsModal } from './components/SettingsModal';
import { TextToDeck } from './components/TextToDeck';
import { type DictStatus, dictionaryService } from './lib/dictionary';
import type { TonePalette } from './lib/toneHelper';

const THEME_STORAGE_KEY = 'hanzitoanki-theme';

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ActiveTab>('text-to-deck');
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
      if (savedTheme === 'dark') return true;
      if (savedTheme === 'light') return false;
    } catch {
      // Storage may be unavailable in restricted/private browsing contexts
    }
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [tonePalette, setTonePalette] = useState<TonePalette>('standard');
  const [colorHanziGlyphs, setColorHanziGlyphs] = useState<boolean>(false);
  const [hskStandard, setHskStandard] = useState<'HSK2' | 'HSK3'>('HSK3');
  const [dictStatus, setDictStatus] = useState<DictStatus>(() => dictionaryService.getStatus());

  // Sync dark mode class on <html> and persist theme preference
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Storage write may fail when blocked or quota is exceeded
    }
  }, [isDark]);

  // Subscribe to dictionary service status
  useEffect(() => {
    const unsubscribe = dictionaryService.subscribeStatus(setDictStatus);
    dictionaryService.init();
    return unsubscribe;
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-paper-light dark:bg-paper-dark text-chinese-ink dark:text-gray-100 transition-colors">
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        isDark={isDark}
        toggleDark={() => setIsDark((prev) => !prev)}
        openSettings={() => setIsSettingsOpen(true)}
      />

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-12">
        {!dictStatus.isReady ? (
          <div className="flex flex-col items-center justify-center min-h-[300px] text-center">
            <div className="w-12 h-12 border-4 border-chinese-red border-t-transparent rounded-full animate-spin mb-4" />
            <p className="font-bold text-chinese-ink dark:text-white font-display text-lg">
              正在加载词典... Loading CC-CEDICT
            </p>
            <p className="text-xs text-gray-700 dark:text-gray-400 mt-1 font-medium">
              Indexing vocabulary for 100% offline client-side lookup
            </p>
          </div>
        ) : (
          <>
            {activeTab === 'text-to-deck' && (
              <TextToDeck tonePalette={tonePalette} colorHanziGlyphs={colorHanziGlyphs} />
            )}
            {activeTab === 'tuner' && <FlashcardTuner />}
            {activeTab === 'reader' && (
              <ClipboardReader tonePalette={tonePalette} colorHanziGlyphs={colorHanziGlyphs} />
            )}
            {activeTab === 'poster' && <PosterGenerator />}
          </>
        )}
      </main>

      {/* Ambient lazy-download indicator */}
      {dictStatus.isExtendedLoading && (
        <div className="fixed bottom-20 md:bottom-6 right-4 md:right-6 z-30 flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-paper-card dark:bg-paper-cardDark border border-paper-border dark:border-paper-borderDark shadow-xl text-xs font-semibold text-chinese-ink dark:text-white animate-fade-in">
          <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-ping" />
          <span>Fetching full CC-CEDICT (~4 MB)...</span>
        </div>
      )}

      {/* Footer */}
      <footer className="border-t border-paper-border dark:border-paper-borderDark py-6 text-center text-xs text-gray-700 dark:text-gray-400 font-medium">
        <p className="flex items-center justify-center gap-1.5 font-medium flex-wrap">
          <span>🎋 HanziToAnki Web</span>
          <span>•</span>
          <span>
            Native <code className="text-chinese-red">Intl.Segmenter</code>
          </span>
          <span>•</span>
          <span>
            Dictionary data by{' '}
            <a
              href="https://cc-cedict.org/wiki/"
              target="_blank"
              rel="noreferrer"
              className="text-chinese-red underline hover:text-chinese-redHover font-semibold"
            >
              CC-CEDICT
            </a>{' '}
            (
            <a
              href="https://creativecommons.org/licenses/by-sa/3.0/"
              target="_blank"
              rel="noreferrer"
              className="underline hover:text-chinese-red"
            >
              CC BY-SA 3.0
            </a>
            )
          </span>
          <span>•</span>
          <span>100% Client-Side Sandbox</span>
        </p>
      </footer>

      {/* Settings Modal */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        tonePalette={tonePalette}
        setTonePalette={setTonePalette}
        colorHanziGlyphs={colorHanziGlyphs}
        setColorHanziGlyphs={setColorHanziGlyphs}
        hskStandard={hskStandard}
        setHskStandard={setHskStandard}
      />
    </div>
  );
};
