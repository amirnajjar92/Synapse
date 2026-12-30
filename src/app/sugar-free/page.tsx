'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import BurgerMenuButton from '@/components/BurgerMenuButton';
import FloatingNavBar from '@/components/FloatingNavBar';
import { FRAME_H, FRAME_W, SugarScene } from './sugarScene';

const DAY_MS = 24 * 60 * 60 * 1000;
const START_KEY = 'sugar_free_start'; // when the streak began (ms)
const PILED_KEY = 'sugar_free_piled'; // finished days already shown in the pile

const read = (key: string) => {
  const v = Number(localStorage.getItem(key));
  return Number.isFinite(v) && v > 0 ? v : 0;
};

/** Value for <input type="datetime-local"> in the viewer's own time zone. */
const toLocalInput = (ms: number) =>
  new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16);

type OrientationEventWithPermission = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<'granted' | 'denied'>;
};

export default function SugarFreePage() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<SugarScene | null>(null);

  const [start, setStart] = useState<number | null>(null);
  const [piled, setPiled] = useState(0);
  const [percent, setPercent] = useState(0);
  const [completing, setCompleting] = useState(false);
  const [praise, setPraise] = useState(false);
  const [ready, setReady] = useState(false);
  const [unit, setUnit] = useState(1);
  const [sheet, setSheet] = useState(false);
  const [draft, setDraft] = useState('');
  const [needsTilt, setNeedsTilt] = useState(false);
  // ?demo in development: play with the day without touching the saved streak
  const [demo, setDemo] = useState(false);

  const piledRef = useRef(0);
  const demoRef = useRef(false);

  const savePiled = useCallback((n: number) => {
    piledRef.current = n;
    setPiled(n);
    if (!demoRef.current) localStorage.setItem(PILED_KEY, String(n));
  }, []);

  // ── scene ──
  useEffect(() => {
    const canvas = canvasRef.current!;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const scene = new SugarScene(
      canvas,
      {
        onPraise: setPraise,
        onCubeLanded: () => {
          savePiled(piledRef.current + 1);
          setCompleting(false);
          if (demoRef.current) setPercent(0);
        },
      },
      calm,
    );
    sceneRef.current = scene;

    const measure = () => {
      const { width, height } = stageRef.current!.getBoundingClientRect();
      setUnit(Math.min(width / FRAME_W, height / FRAME_H));
      scene.resize();
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stageRef.current!);

    const params = new URLSearchParams(window.location.search);
    if (process.env.NODE_ENV === 'development' && params.has('demo')) {
      const day = Math.max(1, Number(params.get('demo')) || 24);
      const pct = Number(params.get('p') ?? 34);
      demoRef.current = true;
      piledRef.current = day - 1;
      setDemo(true);
      setPiled(day - 1);
      setPercent(pct);
      setStart(Date.now());
      scene.setPile(day - 1);
      scene.setProgress(pct / 100);
    } else {
      const saved = read(START_KEY);
      if (saved) {
        const done = Math.max(0, Math.floor((Date.now() - saved) / DAY_MS));
        const shown = Math.min(read(PILED_KEY), done);
        piledRef.current = shown;
        setPiled(shown);
        setStart(saved);
        scene.setPile(shown);
      }
    }
    scene.start();
    setReady(true);

    return () => {
      observer.disconnect();
      scene.destroy();
      sceneRef.current = null;
    };
  }, [savePiled]);

  // ── the day passing ──
  useEffect(() => {
    if (!start || demo) return;
    const tick = () => {
      const scene = sceneRef.current;
      if (!scene || scene.busy) return;
      const elapsed = Math.max(0, Date.now() - start);
      const done = Math.floor(elapsed / DAY_MS);
      const missed = done - piledRef.current;
      if (missed > 0) {
        // several days went by while away: pour all but the last, then celebrate that one
        if (missed > 1) {
          scene.rainCubes(missed - 1);
          savePiled(done - 1);
        }
        setPercent(100);
        setCompleting(true);
        scene.completeDay();
        return;
      }
      const p = (elapsed % DAY_MS) / DAY_MS;
      setPercent(Math.floor(p * 100));
      scene.setProgress(p);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [start, demo, savePiled]);

  // ── tilt ──
  useEffect(() => {
    if (typeof DeviceOrientationEvent === 'undefined') return;
    const onTilt = (e: DeviceOrientationEvent) => {
      if (e.beta === null || e.gamma === null) return;
      setNeedsTilt(false);
      const beta = (e.beta * Math.PI) / 180;
      const gamma = (e.gamma * Math.PI) / 180;
      // gravity along the device's own right / bottom edges…
      const x = Math.cos(beta) * Math.sin(gamma);
      const y = Math.sin(beta);
      // …turned to match the way the screen is currently rotated
      const angle = window.screen.orientation?.angle ?? 0;
      const [sx, sy] =
        angle === 90 ? [y, -x] : angle === 180 ? [-x, -y] : angle === 270 ? [-y, x] : [x, y];
      sceneRef.current?.setGravity(sx, sy);
    };
    window.addEventListener('deviceorientation', onTilt);
    // iOS only sends motion after the person allows it from a tap
    setNeedsTilt(typeof (DeviceOrientationEvent as OrientationEventWithPermission).requestPermission === 'function');
    return () => window.removeEventListener('deviceorientation', onTilt);
  }, []);

  const allowTilt = async () => {
    try {
      await (DeviceOrientationEvent as OrientationEventWithPermission).requestPermission?.();
    } catch (e) {
      console.error('Motion permission failed:', e);
    }
    setNeedsTilt(false);
  };

  // ── streak controls ──
  const begin = (ms: number) => {
    const from = Math.min(ms, Date.now());
    const done = Math.floor((Date.now() - from) / DAY_MS);
    localStorage.setItem(START_KEY, String(from));
    savePiled(done);
    sceneRef.current?.setPile(done);
    setStart(from);
    setSheet(false);
  };

  const openSheet = () => {
    if (completing) return;
    setDraft(toLocalInput(start ?? Date.now()));
    setSheet(true);
  };

  const demoComplete = () => {
    if (sceneRef.current?.busy) return;
    setPercent(100);
    setCompleting(true);
    sceneRef.current?.completeDay();
  };

  const at = (x: number, y: number): React.CSSProperties => ({
    position: 'absolute',
    left: `calc(50% + ${(x - FRAME_W / 2) * unit}px)`,
    top: y * unit,
  });
  const label: React.CSSProperties = {
    fontFamily: 'var(--font-sugar-label), sans-serif',
    fontWeight: 400,
    fontSize: 17.5 * unit,
    letterSpacing: '0.05em',
    lineHeight: 1,
  };
  const display: React.CSSProperties = { fontFamily: 'var(--font-hanalei-fill)', lineHeight: 1 };

  return (
    <div className="fixed inset-0 bg-[#151515] text-white overflow-hidden select-none">
      <div ref={stageRef} className="relative mx-auto h-full w-full max-w-[480px] [@media(max-height:500px)]:max-w-none">
        <button
          type="button"
          onClick={start ? openSheet : () => begin(Date.now())}
          aria-label={start ? `Sugar free, day ${piled + 1}, ${percent}% done. Edit streak` : 'Start counting sugar-free days'}
          className="text-left whitespace-nowrap transition-opacity duration-500"
          style={{ ...at(105, 144), opacity: ready ? 1 : 0 }}
        >
          <span className="block" style={label}>SUGAR FREE</span>
          <span className="block" style={{ ...display, fontSize: 68 * unit, marginTop: 4 * unit }}>
            {start ? `DAY ${piled + 1}` : 'START'}
          </span>
          {start && (
            <span
              className="block transition-colors duration-500"
              style={{ ...display, fontSize: 45 * unit, marginTop: -8 * unit, color: percent >= 100 ? '#D0D0D0' : '#757575' }}
            >
              {percent}%
            </span>
          )}
        </button>

        <span
          role="status"
          className="transition-opacity duration-500"
          style={{ ...at(265, 404), ...label, opacity: praise ? 1 : 0 }}
        >
          {praise ? 'GOOD JOB' : ''}
        </span>

        <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />

        {needsTilt && start && (
          <button
            type="button"
            onClick={allowTilt}
            className={`absolute right-4 z-10 rounded-full bg-white/10 px-4 py-2 text-xs text-white/80 ${demo ? 'top-[136px]' : 'top-6'}`}
          >
            Let cubes roll with tilt
          </button>
        )}

        {demo && (
          <div className="absolute right-3 top-3 z-10 flex w-36 flex-col gap-1 rounded-lg bg-white/10 p-2 text-[10px] text-white/80">
            <label>
              Day {percent}%
              <input type="range" min={0} max={99} value={Math.min(percent, 99)} disabled={completing} className="w-full"
                onChange={(e) => { setPercent(+e.target.value); sceneRef.current?.setProgress(+e.target.value / 100); }} />
            </label>
            <label>
              Tilt
              <input type="range" min={-180} max={180} defaultValue={0} className="w-full"
                onChange={(e) => { const a = (+e.target.value * Math.PI) / 180; sceneRef.current?.setGravity(Math.sin(a), Math.cos(a)); }} />
            </label>
            <button type="button" onClick={demoComplete} disabled={completing} className="rounded bg-white py-1 text-black disabled:opacity-40">
              Complete day
            </button>
          </div>
        )}
      </div>

      <div className="absolute left-4 top-4 z-10"><BurgerMenuButton /></div>
      <FloatingNavBar />

      {sheet && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/60" onClick={() => setSheet(false)}>
          <div
            role="dialog"
            aria-label="Edit streak"
            className="w-full max-w-[480px] rounded-t-2xl bg-[#222] p-6 pb-10 flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <label className="flex flex-col gap-2 text-sm text-white/70">
              Sugar free since
              <input
                type="datetime-local"
                value={draft}
                max={toLocalInput(Date.now())}
                onChange={(e) => setDraft(e.target.value)}
                className="rounded-lg bg-black/40 px-3 py-3 text-base text-white [color-scheme:dark]"
              />
            </label>
            <button
              type="button"
              disabled={demo || !draft}
              onClick={() => begin(new Date(draft).getTime())}
              className="rounded-lg bg-white py-3 font-medium text-black disabled:opacity-40"
            >
              Save
            </button>
            <button
              type="button"
              disabled={demo}
              onClick={() => { if (window.confirm('Restart from day 1? Your collected cubes will be cleared.')) begin(Date.now()); }}
              className="py-2 text-sm text-white/60 disabled:opacity-40"
            >
              I had sugar, restart
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
