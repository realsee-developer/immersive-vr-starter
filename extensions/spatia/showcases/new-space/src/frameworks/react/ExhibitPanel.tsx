import { useCallback, useEffect, useRef, useState } from 'react';
import type { exhibitCatalog } from '../../exhibition';
import type { GalleryLanguage } from '../../../shared/exhibition-scene';
type Exhibit = (typeof exhibitCatalog)[number];
type AudioState = 'idle' | 'starting' | 'playing' | 'paused' | 'error';
interface ExhibitPanelProps {
  exhibit: Exhibit;
  language: GalleryLanguage;
  notice: string;
  index: number;
  total: number;
  onClose: () => void;
  onMove?: () => void;
  onPrevious: () => void;
  onNext: () => void;
}
function AudioIcon({ paused }: { paused: boolean }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
    {paused ? <path d="M9 5H6v14h3zM18 5h-3v14h3z" /> : <path d="m8 4 12 8-12 8V4Z" />}
  </svg>;
}

export function ExhibitPanel({ exhibit, language, notice, index, total, onClose, onMove, onPrevious, onNext }: ExhibitPanelProps) {
  const english = language === 'en';
  const closeButton = useRef<HTMLButtonElement>(null);
  const utterance = useRef<SpeechSynthesisUtterance | null>(null);
  const speechGeneration = useRef(0);
  const startTimer = useRef<number | null>(null);
  const [audioState, setAudioState] = useState<AudioState>('idle');
  const [audioError, setAudioError] = useState('');
  const audioAvailable = typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  const title = english ? exhibit.titleEn : exhibit.title;
  const subtitle = english ? exhibit.subtitleEn : exhibit.subtitle;
  const description = english ? exhibit.descriptionEn : exhibit.description;
  const details = english ? exhibit.detailsEn : exhibit.details;

  const clearSpeech = useCallback(() => {
    speechGeneration.current++;
    if (startTimer.current !== null) window.clearTimeout(startTimer.current);
    startTimer.current = null;
    if (utterance.current && audioAvailable) window.speechSynthesis.cancel();
    utterance.current = null;
  }, [audioAvailable]);
  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    closeButton.current?.focus({ preventScroll: true });
    return () => { if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true }); };
  }, []);
  useEffect(() => {
    clearSpeech();
    setAudioState('idle');
    setAudioError('');
    return clearSpeech;
  }, [exhibit.id, language, clearSpeech]);

  function stopAudio() { clearSpeech(); setAudioState('idle'); setAudioError(''); }
  function playAudio() {
    if (!audioAvailable) return;
    const synth = window.speechSynthesis;
    if (audioState === 'playing') { synth.pause(); setAudioState('paused'); return; }
    if (audioState === 'paused' && utterance.current) { synth.resume(); setAudioState('playing'); return; }
    clearSpeech();
    setAudioError('');
    const generation = speechGeneration.current;
    const speech = new SpeechSynthesisUtterance([title, subtitle, description, ...details].join(english ? '. ' : '。'));
    speech.lang = english ? 'en-US' : 'zh-CN';
    speech.rate = english ? 0.94 : 0.92;
    const voices = synth.getVoices();
    const matching = voices.filter((voice) => voice.lang.toLowerCase().startsWith(english ? 'en' : 'zh'));
    const voice = matching.find((item) => item.localService) || matching[0];
    if (voice) speech.voice = voice;
    const current = () => utterance.current === speech && speechGeneration.current === generation;
    speech.onstart = () => { if (current()) { setAudioState('playing'); if (startTimer.current !== null) window.clearTimeout(startTimer.current); } };
    speech.onpause = () => { if (current()) setAudioState('paused'); };
    speech.onresume = () => { if (current()) setAudioState('playing'); };
    speech.onend = () => { if (current()) { utterance.current = null; setAudioState('idle'); } };
    speech.onerror = (event) => {
      if (!current()) return;
      utterance.current = null;
      if (startTimer.current !== null) window.clearTimeout(startTimer.current);
      if (event.error === 'canceled' || event.error === 'interrupted') { setAudioState('idle'); return; }
      setAudioState('error');
      setAudioError(english ? 'Audio is unavailable in this browser. You can read the exhibit notes below.' : '当前浏览器暂时无法播放讲解，你仍可阅读下方展品介绍。');
    };
    utterance.current = speech;
    setAudioState('starting');
    try {
      synth.speak(speech);
      startTimer.current = window.setTimeout(() => {
        if (!current() || synth.speaking) return;
        clearSpeech();
        setAudioState('error');
        setAudioError(english ? 'Audio did not start. Try again or read the notes below.' : '讲解未能开始，请重试或阅读下方文字。');
      }, 10_000);
    } catch {
      clearSpeech();
      setAudioState('error');
      setAudioError(english ? 'Audio could not start. Please try again.' : '讲解暂时无法播放，请重试。');
    }
  }
  const audioLabel = audioState === 'playing' ? (english ? 'Pause audio' : '暂停讲解')
    : audioState === 'paused' ? (english ? 'Resume audio' : '继续讲解')
      : audioState === 'starting' ? (english ? 'Starting…' : '正在开始…')
        : (english ? 'Listen to this story' : '听展品讲解');

  return <aside className="gallery-exhibit-panel" role="dialog" aria-modal="false"
    aria-labelledby={`exhibit-title-${exhibit.id}`} onKeyDown={(event) => {
      if (event.key === 'Escape') { event.stopPropagation(); onClose(); }
    }}>
    <header className="gallery-panel-topline">
      <span className="gallery-overline">{english ? 'HIGHLIGHTS TOUR' : '精选导览'} <span>{String(index + 1).padStart(2, '0')} / {String(total).padStart(2, '0')}</span></span>
      <button ref={closeButton} type="button" className="gallery-panel-close" onClick={onClose} aria-label={english ? 'Close exhibit details' : '关闭展品详情'}>×</button>
    </header>
    <div className="gallery-panel-content">
      <span className="gallery-category">{english ? exhibit.categoryEn : exhibit.category}</span>
      <h2 id={`exhibit-title-${exhibit.id}`}>{title}</h2>
      <p className="gallery-exhibit-subtitle">{subtitle}</p>
      <div className="gallery-audio">
        <button type="button" className="gallery-audio-play" onClick={playAudio}
          disabled={!audioAvailable || audioState === 'starting'} aria-label={audioLabel}>
          <AudioIcon paused={audioState === 'playing'} /><span>{audioLabel}</span>
        </button>
        <button type="button" className="gallery-audio-stop" onClick={stopAudio}
          disabled={audioState === 'idle' || audioState === 'error' || !audioAvailable}
          aria-label={english ? 'Stop audio' : '停止讲解'}><span aria-hidden="true">■</span></button>
      </div>
      {!audioAvailable && <p className="gallery-audio-feedback" role="status">{english ? 'Audio narration is not supported by this browser. The full notes are available below.' : '此浏览器不支持语音讲解，下方文字可完整阅读。'}</p>}
      {audioError && <p className="gallery-audio-feedback" role="status">{audioError}</p>}
      {notice && <p className="gallery-audio-feedback" role="status">{notice}</p>}
      {details.length > 0 && <div className="gallery-detail-notes"><h3>{english ? 'What to look for' : '观察重点'}</h3><ul>{details.map((detail) => <li key={detail}>{detail}</li>)}</ul></div>}
      <p className="gallery-description">{description}</p>
      {onMove && <button type="button" className="gallery-primary-button gallery-move-exhibit" onClick={onMove}>
        {english ? 'Arrange this exhibit' : '布置这件展品'}
      </button>}
      {exhibit.sourceUrl && <a className="gallery-source" href={exhibit.sourceUrl} target="_blank" rel="noreferrer">{exhibit.sourceLabel}<span aria-hidden="true">↗</span></a>}
    </div>
    <footer className="gallery-panel-pagination">
      <button type="button" onClick={onPrevious}>{english ? 'Previous stop' : '上一展项'}</button>
      <span>{String(index + 1).padStart(2, '0')} / {String(total).padStart(2, '0')}</span>
      <button type="button" onClick={onNext}>{english ? 'Next stop' : '下一展项'}</button>
    </footer>
  </aside>;
}
