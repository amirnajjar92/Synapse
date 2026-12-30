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

// Test mode (temporary): a made-up streak to try the page with.
const TEST_CUBES = 24;
const TEST_PERCENT = 34;

type SensorWithPermission = { requestPermission?: () => Promise<'granted' | 'denied'> };

/** Device axes (x right, y down) to screen axes for the current rotation. */
const toScreen = (x: number, y: number): [number, number] => {
  const angle = window.screen.orientation?.angle ?? 0;
  return angle === 90 ? [y, -x] : angle === 180 ? [-x, -y] : angle === 270 ? [-y, x] : [x, y];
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
  const [tiltLive, setTiltLive] = useState(false);
  // test mode: play with the day without touching the saved streak
  const [demo, setDemo] = useState(false);

  const piledRef = useRef(0);
  const demoRef = useRef(false);

  const savePiled = useCallback((n: number) => {
    piledRef.current = n;
    setPiled(n);
    if (!demoRef.current) localStorage.setItem(PILED_KEY, String(n));
  }, []);

  const loadSaved = useCallback(() => {
    const scene = sceneRef.current!;
    const saved = read(START_KEY);
    const done = saved ? Math.max(0, Math.floor((Date.now() - saved) / DAY_MS)) : 0;
    const shown = Math.min(read(PILED_KEY), done);
    demoRef.current = false;
    piledRef.current = shown;
    setDemo(false);
    setPiled(shown);
    setPercent(0);
    setStart(saved || null);
    scene.setProgress(0);
    scene.setPile(shown);
  }, []);

  const loadTest = useCallback((cubes: number, pct: number) => {
    const scene = sceneRef.current!;
    demoRef.current = true;
    piledRef.current = cubes;
    setDemo(true);
    setPiled(cubes);
    setPercent(pct);
    setStart(Date.now());
    scene.setPile(cubes);
    scene.setProgress(pct / 100);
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
    if (params.has('demo')) {
      const day = Math.min(400, Math.max(1, Number(params.get('demo')) || TEST_CUBES + 1));
      loadTest(day - 1, Math.min(99, Math.max(0, Number(params.get('p') ?? TEST_PERCENT) || 0)));
    } else {
      loadSaved();
    }
    scene.start();
    setReady(true);

    return () => {
      observer.disconnect();
      scene.destroy();
      sceneRef.current = null;
    };
  }, [savePiled, loadSaved, loadTest]);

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
    let down = { x: 0, y: 1 }; // gravity along the device's own right / bottom edges
    const onTilt = (e: DeviceOrientationEvent) => {
      if (e.beta === null || e.gamma === null) return;
      setNeedsTilt(false);
      setTiltLive(true);
      const beta = (e.beta * Math.PI) / 180;
      const gamma = (e.gamma * Math.PI) / 180;
      down = { x: Math.cos(beta) * Math.sin(gamma), y: Math.sin(beta) };
      sceneRef.current?.setGravity(...toScreen(down.x, down.y));
    };
    const onMove = (e: DeviceMotionEvent) => {
      const a = e.acceleration;
      const g = e.accelerationIncludingGravity;
      if (!a || !g || a.x === null || a.y === null || g.x === null || g.y === null) return;
      if (Math.hypot(a.x, a.y) < 1.2) return; // hand tremble
      // iOS and Android report opposite signs; the gravity part tells which one this is
      const agrees = (g.x - a.x) * -down.x + (g.y - a.y) * down.y;
      const sign = agrees < 0 ? -1 : 1;
      // loose cubes lag behind, so they feel a push against the movement
      sceneRef.current?.setShake(...toScreen((-a.x * sign) / 9.8, (a.y * sign) / 9.8));
    };
    window.addEventListener('deviceorientation', onTilt);
    window.addEventListener('devicemotion', onMove);
    // iOS only sends motion after the person allows it from a tap
    setNeedsTilt(typeof (DeviceOrientationEvent as SensorWithPermission).requestPermission === 'function');
    return () => {
      window.removeEventListener('deviceorientation', onTilt);
      window.removeEventListener('devicemotion', onMove);
    };
  }, []);

  /** Has to run straight from a tap, or iOS refuses to ask. */
  const allowTilt = async () => {
    try {
      await Promise.all([
        (DeviceOrientationEvent as SensorWithPermission).requestPermission?.(),
        (DeviceMotionEvent as SensorWithPermission).requestPermission?.(),
      ]);
    } catch (e) {
      console.error('Motion permission failed:', e);
    }
    setNeedsTilt(false);
  };

  const toggleTest = () => {
    if (completing) return;
    if (demo) {
      window.history.replaceState(null, '', window.location.pathname);
      loadSaved();
      return;
    }
    if (needsTilt) allowTilt();
    loadTest(TEST_CUBES, TEST_PERCENT);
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

        {needsTilt && start && !demo && (
          <button
            type="button"
            onClick={allowTilt}
            className="absolute right-4 top-20 z-10 rounded-full bg-white/10 px-4 py-2 text-xs text-white/80"
          >
            Let cubes roll with tilt
          </button>
        )}

        {demo && (
          <div className="absolute right-4 top-[72px] z-10 flex w-36 flex-col gap-1 rounded-lg bg-[#2a2a2a] p-2 text-[10px] text-white/80">
            <label>
              Day {percent}%
              <input type="range" min={0} max={99} value={Math.min(percent, 99)} disabled={completing} className="block w-full"
                onChange={(e) => { setPercent(+e.target.value); sceneRef.current?.setProgress(+e.target.value / 100); }} />
            </label>
            {tiltLive ? (
              <span>Tilt sensor on</span>
            ) : needsTilt ? (
              <button type="button" onClick={allowTilt} className="rounded bg-white/15 py-1.5">Turn on tilt</button>
            ) : (
              <label>
                Tilt (no sensor)
                <input type="range" min={-180} max={180} defaultValue={0} className="block w-full"
                  onChange={(e) => { const a = (+e.target.value * Math.PI) / 180; sceneRef.current?.setGravity(Math.sin(a), Math.cos(a)); }} />
              </label>
            )}
            <div className="flex gap-1">
              <button type="button" onClick={demoComplete} disabled={completing} className="flex-1 rounded bg-white py-1.5 text-black disabled:opacity-40">
                Finish day
              </button>
              <button type="button" onClick={() => loadTest(TEST_CUBES, TEST_PERCENT)} disabled={completing} className="flex-1 rounded bg-white/15 py-1.5 disabled:opacity-40">
                Reset
              </button>
            </div>
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={toggleTest}
        disabled={completing}
        aria-pressed={demo}
        aria-label={demo ? 'Leave test mode' : 'Open test mode'}
        className="absolute right-4 top-4 z-10 flex h-12 w-12 items-center justify-center rounded-full disabled:opacity-40"
        style={{ background: demo ? '#ffffff' : 'rgba(55, 65, 81, 0.8)', color: demo ? '#000000' : '#ffffff' }}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 3h6M10 3v6L4.5 18.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3M7 15h10" />
        </svg>
      </button>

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
