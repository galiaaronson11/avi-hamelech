import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  LampDesk,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  ORIGINAL_PHOTO_URL,
  prepareTattooSceneAssets,
  type TattooSceneAssets,
} from './engine/tattooExtractor';
import {
  getBounceTimes,
  renderAnimationFrame,
  TIMELINE,
  type CompareMode,
  type SceneConfig,
} from './engine/animationRenderer';
import { soundEngine } from './engine/soundEffects';

const CHAPTERS = [
  { id: 'bare', label: 'יד ריקה', time: 0.4 },
  { id: 'hops', label: 'הקפיצות', time: 1.55 },
  { id: 'stick', label: 'הצמדה לעור', time: 4.15 },
  { id: 'light', label: 'הדלקת האור', time: 5.55 },
] as const;

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const assetsRef = useRef<TattooSceneAssets | null>(null);

  const [isReady, setIsReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [isPlaying, setIsPlaying] = useState(true);
  const [loopEnabled, setLoopEnabled] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<0.75 | 1 | 1.25>(1);
  const [currentTime, setCurrentTime] = useState(0);

  const [config, setConfig] = useState<SceneConfig>({
    hopCount: 4,
    lightIntensity: 1.05,
    lightWarmth: 0.78,
    ambientDim: 0.42,
    viewMode: 'animate',
  });

  const [exportProgress, setExportProgress] = useState<number | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const exportAbortRef = useRef(false);

  const timeRef = useRef(0);
  const prevTimeRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const lastTickRef = useRef<number | null>(null);

  const bounceEvents = useMemo(
    () => getBounceTimes(config.hopCount),
    [config.hopCount]
  );

  // Respect user's reduced-motion preference on initial load
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (mq.matches) {
      setIsPlaying(false);
      timeRef.current = TIMELINE.LIGHT_ON + 0.6;
      setCurrentTime(TIMELINE.LIGHT_ON + 0.6);
    }
  }, []);

  // Load and calibrate bare-arm + lamp sprite assets
  useEffect(() => {
    let active = true;
    prepareTattooSceneAssets()
      .then((assets) => {
        if (!active) return;
        assetsRef.current = assets;
        setIsReady(true);
      })
      .catch(() => {
        if (!active) return;
        setLoadError('לא ניתן לטעון את תמונת המקור מהסטודיו.');
      });

    return () => {
      active = false;
    };
  }, []);

  const drawCurrentFrame = useCallback(
    (t: number) => {
      const canvas = canvasRef.current;
      const assets = assetsRef.current;
      if (!canvas || !assets) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      renderAnimationFrame(ctx, assets, t, config);
    },
    [config]
  );

  // Trigger synchronized audio cues when crossing timeline milestones
  const checkAudioCues = useCallback(
    (prevT: number, nextT: number) => {
      if (!soundEnabled || config.viewMode !== 'animate') return;
      if (nextT < prevT) return; // wrapped loop

      for (let i = 0; i < bounceEvents.length; i++) {
        const ev = bounceEvents[i];
        if (prevT < ev.time && nextT >= ev.time) {
          if (i === bounceEvents.length - 1) {
            soundEngine.playStickSettle();
          } else {
            soundEngine.playHopBounce(ev.energy);
          }
        }
      }
      if (prevT < TIMELINE.LIGHT_ON && nextT >= TIMELINE.LIGHT_ON) {
        soundEngine.playLampSwitchOn();
      }
    },
    [bounceEvents, config.viewMode, soundEnabled]
  );

  // Main animation loop
  useEffect(() => {
    if (!isReady) return;
    drawCurrentFrame(timeRef.current);

    if (!isPlaying || config.viewMode !== 'animate') {
      lastTickRef.current = null;
      return;
    }

    const tick = (now: number) => {
      if (lastTickRef.current === null) {
        lastTickRef.current = now;
      }
      const dt = Math.min(0.08, (now - lastTickRef.current) / 1000) * playbackSpeed;
      lastTickRef.current = now;

      const prevT = timeRef.current;
      let nextT = prevT + dt;

      if (nextT >= TIMELINE.TOTAL_DURATION) {
        if (loopEnabled) {
          // Hold glowing finale briefly via TOTAL_DURATION then wrap cleanly
          nextT = 0;
        } else {
          nextT = TIMELINE.TOTAL_DURATION;
          setIsPlaying(false);
        }
      }

      checkAudioCues(prevT, nextT);
      prevTimeRef.current = prevT;
      timeRef.current = nextT;
      setCurrentTime(nextT);
      drawCurrentFrame(nextT);

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
      lastTickRef.current = null;
    };
  }, [
    isReady,
    isPlaying,
    loopEnabled,
    playbackSpeed,
    config.viewMode,
    drawCurrentFrame,
    checkAudioCues,
  ]);

  // Redraw immediately when sliders/settings change while paused
  useEffect(() => {
    if (!isReady) return;
    drawCurrentFrame(timeRef.current);
  }, [isReady, config, drawCurrentFrame]);

  const handleTogglePlay = () => {
    if (config.viewMode !== 'animate') {
      setConfig((prev) => ({ ...prev, viewMode: 'animate' }));
      timeRef.current = 0;
      setCurrentTime(0);
      setIsPlaying(true);
      return;
    }
    if (!isPlaying && timeRef.current >= TIMELINE.TOTAL_DURATION - 0.05) {
      timeRef.current = 0;
      setCurrentTime(0);
    }
    setIsPlaying((p) => !p);
  };

  const handleReplay = () => {
    setConfig((prev) => ({ ...prev, viewMode: 'animate' }));
    timeRef.current = 0;
    prevTimeRef.current = 0;
    setCurrentTime(0);
    lastTickRef.current = null;
    setIsPlaying(true);
  };

  const handleJumpToTime = (t: number) => {
    setConfig((prev) => ({ ...prev, viewMode: 'animate' }));
    timeRef.current = t;
    prevTimeRef.current = t;
    setCurrentTime(t);
    drawCurrentFrame(t);
  };

  const handleScrub = (val: number) => {
    setConfig((prev) => ({ ...prev, viewMode: 'animate' }));
    setIsPlaying(false);
    timeRef.current = val;
    prevTimeRef.current = val;
    setCurrentTime(val);
    drawCurrentFrame(val);
  };

  const handleToggleSound = () => {
    const next = !soundEnabled;
    soundEngine.setEnabled(next);
    setSoundEnabled(next);
  };

  const handleExportVideo = async () => {
    const assets = assetsRef.current;
    if (!assets || exportProgress !== null) return;

    setExportError(null);

    if (typeof MediaRecorder === 'undefined') {
      setExportError('הדפדפן אינו תומך בייצוא וידאו ישיר.');
      return;
    }

    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = CANVAS_WIDTH;
    exportCanvas.height = CANVAS_HEIGHT;
    const exportCtx = exportCanvas.getContext('2d');
    if (!exportCtx) return;

    const mimeCandidates = [
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
    ];
    const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m));
    if (!mimeType) {
      setExportError('פורמט הקלטת וידאו אינו נתמך בדפדפן זה.');
      return;
    }

    exportAbortRef.current = false;
    setExportProgress(0);

    const stream = exportCanvas.captureStream(30);
    const recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: 8_000_000,
    });

    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };

    const exportConfig: SceneConfig = { ...config, viewMode: 'animate' };
    const totalSec = TIMELINE.TOTAL_DURATION;
    const fps = 30;
    const frameIntervalMs = 1000 / fps;
    const totalFrames = Math.ceil(totalSec * fps);

    recorder.onstop = () => {
      if (exportAbortRef.current) {
        setExportProgress(null);
        return;
      }
      const blob = new Blob(chunks, { type: mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'tattoo-lamp-animation.webm';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      setExportProgress(null);
    };

    recorder.start();

    for (let f = 0; f <= totalFrames; f++) {
      if (exportAbortRef.current) break;
      const t = Math.min(totalSec, (f / totalFrames) * totalSec);
      renderAnimationFrame(exportCtx, assets, t, exportConfig);
      setExportProgress(Math.round((f / totalFrames) * 100));
      await new Promise((r) => setTimeout(r, frameIntervalMs));
    }

    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
  };

  const activeStageIndex = useMemo(() => {
    if (config.viewMode === 'before') return 0;
    if (config.viewMode === 'after') return 3;
    if (currentTime < TIMELINE.BARE_END) return 0;
    if (currentTime < TIMELINE.HOPS_END) return 1;
    if (currentTime < TIMELINE.LIGHT_ON) return 2;
    return 3;
  }, [config.viewMode, currentTime]);

  const isLampLit =
    config.viewMode === 'animate' && currentTime >= TIMELINE.LIGHT_ON;

  return (
    <div className="min-h-screen bg-[#0A0A0C] text-[#F4F2EE] flex flex-col">
      {/* Top Navigation Bar — 3-Zone Contract */}
      <header className="w-full border-b border-white/[0.08] bg-[#0A0A0C]/90 backdrop-blur-sm sticky top-0 z-30">
        <div className="max-w-[1320px] mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <a
            href="#top"
            className="font-display text-xl font-bold tracking-tight text-[#F4F2EE] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#F2B705] rounded"
          >
            סטודיו דיו
          </a>

          {/* Zone 2: Chapter Navigation Links */}
          <nav
            aria-label="שלבי האנימציה"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-[#A19F99]"
          >
            {CHAPTERS.map((ch, idx) => (
              <button
                key={ch.id}
                type="button"
                onClick={() => handleJumpToTime(ch.time)}
                className={`whitespace-nowrap shrink-0 transition-colors duration-150 py-1 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#F2B705] rounded ${
                  activeStageIndex === idx
                    ? 'text-[#F2B705]'
                    : 'hover:text-[#F4F2EE]'
                }`}
              >
                {ch.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Primary Action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={
                exportProgress !== null
                  ? () => {
                      exportAbortRef.current = true;
                    }
                  : handleExportVideo
              }
              disabled={!isReady}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium rounded-lg bg-[#F2B705] text-[#0A0A0C] hover:bg-[#FFD038] disabled:opacity-40 transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F2B705]"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>
                {exportProgress !== null
                  ? `מייצא ${exportProgress}% · ביטול`
                  : 'הורד סרטון 9:16'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Studio Workspace */}
      <main
        id="top"
        className="flex-1 max-w-[1320px] w-full mx-auto px-5 sm:px-8 py-6 lg:py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start"
      >
        {/* Primary Visual Stage (Left/Center in RTL -> col-span-7) */}
        <section
          aria-label="תצוגת האנימציה"
          className="lg:col-span-7 flex flex-col items-center"
        >
          {/* 9:16 Vertical Film Frame */}
          <div className="relative w-full max-w-[410px] aspect-[9/16] rounded-2xl overflow-hidden bg-[#141418] border border-white/[0.1] shadow-2xl">
            {/* Subtle warm studio ambient bleed behind frame only when lamp turns on */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 transition-opacity duration-500"
              style={{
                opacity: isLampLit ? 0.35 : 0,
                boxShadow: 'inset 0 0 80px rgba(242, 183, 5, 0.25)',
              }}
            />

            {!isReady && !loadError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center bg-[#141418]">
                <img
                  src={ORIGINAL_PHOTO_URL}
                  alt="תצוגת מקור של קעקוע המנורה"
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover opacity-20 blur-sm"
                />
                <div className="relative z-10 flex flex-col items-center gap-2">
                  <LampDesk className="w-7 h-7 text-[#F2B705]" />
                  <p className="text-sm font-medium text-[#F4F2EE]">
                    מכין את שכבות העור והקעקוע...
                  </p>
                </div>
              </div>
            )}

            {loadError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-[#141418]">
                <p className="text-sm text-rose-400">{loadError}</p>
              </div>
            )}

            <canvas
              ref={canvasRef}
              width={CANVAS_WIDTH}
              height={CANVAS_HEIGHT}
              onClick={handleTogglePlay}
              className="w-full h-full block cursor-pointer select-none"
            />
          </div>

          {/* Transport Bar & Story Scrubber */}
          <div className="w-full max-w-[410px] mt-4 flex flex-col gap-3">
            {/* Scrubber + Beat Markers */}
            <div className="flex items-center gap-3">
              <span className="text-xs text-[#A19F99] tabular-nums w-11 text-left shrink-0">
                {currentTime.toFixed(1)}s
              </span>
              <input
                type="range"
                aria-label="ציר זמן של האנימציה"
                min={0}
                max={TIMELINE.TOTAL_DURATION}
                step={0.02}
                value={currentTime}
                onChange={(e) => handleScrub(parseFloat(e.target.value))}
                disabled={!isReady}
                className="studio-range flex-1"
              />
              <span className="text-xs text-[#6E6C66] tabular-nums w-11 shrink-0">
                {TIMELINE.TOTAL_DURATION.toFixed(1)}s
              </span>
            </div>

            {/* Playback Buttons */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleTogglePlay}
                  disabled={!isReady}
                  aria-label={isPlaying ? 'השהה אנימציה' : 'נגן אנימציה'}
                  className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] rounded-lg bg-[#1A1A20] hover:bg-[#23232B] text-sm font-medium text-[#F4F2EE] border border-white/[0.08] transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#F2B705]"
                >
                  {isPlaying ? (
                    <>
                      <Pause className="w-4 h-4 text-[#F2B705]" />
                      <span>השהה</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4 text-[#F2B705]" />
                      <span>נגן</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleReplay}
                  disabled={!isReady}
                  aria-label="התחל מחדש"
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg bg-[#141418] hover:bg-[#1E1E24] text-sm text-[#C7C4BC] border border-white/[0.08] transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#F2B705]"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>מהתחלה</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setLoopEnabled((v) => !v)}
                  aria-label="נגינה בלופ"
                  aria-pressed={loopEnabled}
                  title="נגינה בלופ"
                  className={`inline-flex items-center justify-center w-10 h-10 rounded-lg border transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#F2B705] ${
                    loopEnabled
                      ? 'bg-[#F2B705]/15 border-[#F2B705]/40 text-[#F2B705]'
                      : 'bg-[#141418] border-white/[0.08] text-[#8A8882] hover:text-[#F4F2EE]'
                  }`}
                >
                  <Repeat className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={handleToggleSound}
                  aria-label={soundEnabled ? 'השתק צלילים' : 'הפעל צלילים'}
                  aria-pressed={soundEnabled}
                  title={soundEnabled ? 'צלילים פעילים' : 'צלילים מושתקים'}
                  className={`inline-flex items-center justify-center w-10 h-10 rounded-lg border transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#F2B705] ${
                    soundEnabled
                      ? 'bg-[#F2B705]/15 border-[#F2B705]/40 text-[#F2B705]'
                      : 'bg-[#141418] border-white/[0.08] text-[#8A8882] hover:text-[#F4F2EE]'
                  }`}
                >
                  {soundEnabled ? (
                    <Volume2 className="w-4 h-4" />
                  ) : (
                    <VolumeX className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Studio Direction & Lighting Controls Column (col-span-5) */}
        <aside className="lg:col-span-5 flex flex-col gap-7 pt-1">
          {/* Editorial Heading & Unboxed Metadata */}
          <div className="flex flex-col gap-3 border-b border-white/[0.08] pb-6">
            <div className="flex items-center gap-2 text-xs text-[#A19F99]">
              <span>אנימציית קעקוע</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">9:16 אנכי</span>
              <span aria-hidden="true">·</span>
              <span>אפקט מנורה</span>
            </div>

            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#F4F2EE] text-balance">
              המנורה קופצת פנימה ומאירה את הזרוע
            </h1>

            <p className="text-[15px] leading-relaxed text-[#A19F99] max-w-prose">
              הסצנה מתחילה מזרוע נקייה לפני הקעקוע, המנורה המקורית קופצת במספר
              דילוגים פנימה, נצמדת חזרה לעור ומדליקה אלומת אור חמה מתוך האהיל על
              קעקוע המכחולים.
            </p>
          </div>

          {/* Compare View Mode Segmented Control */}
          <div className="flex flex-col gap-2.5">
            <span className="text-sm font-medium text-[#E2DFD7]">מצב תצוגה</span>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#131318] border border-white/[0.07]">
              {(
                [
                  { id: 'animate', label: 'אנימציה מלאה' },
                  { id: 'before', label: 'לפני (יד ריקה)' },
                  { id: 'after', label: 'אחרי (קעקוע)' },
                ] as { id: CompareMode; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setConfig((prev) => ({ ...prev, viewMode: tab.id }));
                    if (tab.id === 'animate') {
                      setIsPlaying(true);
                    }
                  }}
                  className={`py-2 px-2.5 text-xs font-medium rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#F2B705] ${
                    config.viewMode === tab.id
                      ? 'bg-[#23232B] text-[#F4F2EE] shadow-sm'
                      : 'text-[#8E8C86] hover:text-[#E2DFD7]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Hop Count & Speed */}
          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium text-[#E2DFD7]">
                קפיצות פנימה
              </span>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#131318] border border-white/[0.07]">
                {([3, 4, 5] as const).map((count) => (
                  <button
                    key={count}
                    type="button"
                    onClick={() =>
                      setConfig((prev) => ({ ...prev, hopCount: count }))
                    }
                    className={`py-2 text-xs font-medium tabular-nums rounded-lg transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#F2B705] ${
                      config.hopCount === count
                        ? 'bg-[#23232B] text-[#F2B705]'
                        : 'text-[#8E8C86] hover:text-[#E2DFD7]'
                    }`}
                  >
                    {count}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium text-[#E2DFD7]">
                קצב תנועה
              </span>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#131318] border border-white/[0.07]">
                {([0.75, 1, 1.25] as const).map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => setPlaybackSpeed(spd)}
                    className={`py-2 text-xs font-medium tabular-nums rounded-lg transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#F2B705] ${
                      playbackSpeed === spd
                        ? 'bg-[#23232B] text-[#F4F2EE]'
                        : 'text-[#8E8C86] hover:text-[#E2DFD7]'
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Lamp Lighting Controls */}
          <div className="flex flex-col gap-5 pt-2 border-t border-white/[0.08]">
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-sm">
                <label
                  htmlFor="light-intensity"
                  className="font-medium text-[#E2DFD7]"
                >
                  עוצמת אור המנורה
                </label>
                <span className="text-xs text-[#A19F99] tabular-nums">
                  {Math.round(config.lightIntensity * 100)}%
                </span>
              </div>
              <input
                id="light-intensity"
                type="range"
                min={0.35}
                max={1.5}
                step={0.05}
                value={config.lightIntensity}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    lightIntensity: parseFloat(e.target.value),
                  }))
                }
                className="studio-range w-full"
              />
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-sm">
                <label
                  htmlFor="light-warmth"
                  className="font-medium text-[#E2DFD7]"
                >
                  גוון חמימות האלומה
                </label>
                <span className="text-xs text-[#A19F99] tabular-nums">
                  {Math.round(4200 - config.lightWarmth * 1800)}K
                </span>
              </div>
              <input
                id="light-warmth"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={config.lightWarmth}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    lightWarmth: parseFloat(e.target.value),
                  }))
                }
                className="studio-range w-full"
              />
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-sm">
                <label
                  htmlFor="ambient-dim"
                  className="font-medium text-[#E2DFD7]"
                >
                  החשכת סביבה בהדלקה
                </label>
                <span className="text-xs text-[#A19F99] tabular-nums">
                  {Math.round((config.ambientDim / 0.72) * 100)}%
                </span>
              </div>
              <input
                id="ambient-dim"
                type="range"
                min={0}
                max={0.72}
                step={0.04}
                value={config.ambientDim}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    ambientDim: parseFloat(e.target.value),
                  }))
                }
                className="studio-range w-full"
              />
            </div>
          </div>

          {/* Story Timeline Beats Quick-Jump */}
          <div className="flex flex-col gap-2.5 pt-2 border-t border-white/[0.08]">
            <span className="text-sm font-medium text-[#E2DFD7]">
              שלבי הסיפור
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-2">
              {CHAPTERS.map((ch, idx) => {
                const isActive = activeStageIndex === idx;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => handleJumpToTime(ch.time)}
                    className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-right transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#F2B705] ${
                      isActive
                        ? 'bg-[#1D1C18] border-[#F2B705]/45 text-[#F4F2EE]'
                        : 'bg-[#131318] border-white/[0.07] text-[#A19F99] hover:text-[#F4F2EE] hover:border-white/[0.15]'
                    }`}
                  >
                    <span className="text-xs font-medium whitespace-nowrap">
                      0{idx + 1}. {ch.label}
                    </span>
                    <span className="text-[11px] tabular-nums text-[#7A7872]">
                      {ch.time.toFixed(1)}s
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {exportError && (
            <p className="text-xs text-rose-400">{exportError}</p>
          )}
        </aside>
      </main>
    </div>
  );
}
