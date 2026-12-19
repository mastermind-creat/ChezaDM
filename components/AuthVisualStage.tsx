import React, { useEffect, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useMotionTemplate,
  useTransform,
  type MotionValue,
} from 'framer-motion';
import {
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Lock,
  MessageSquare,
  Palette,
  Pause,
  Play,
  Phone,
  Sparkles,
} from 'lucide-react';
import type { ThemeType } from '../types';
import authHumanDarkImg from '../src/assets/images/auth_human_dark_1797667826368.jpg';
import authHumanLightImg from '../src/assets/images/auth_human_light_1797667827084.jpg';
import authHumanFriendsImg from '../src/assets/images/auth_human_friends_1797668303108.jpg';
import authHumanCallImg from '../src/assets/images/auth_human_call_1797668303796.jpg';

export interface AuthAtmosphere {
  label: string;
  baseHex: string;
  accentHex: string;
  accentGlowHex: string;
  orbA: string;
  orbB: string;
  orbC: string;
  gridColor: string;
  photoTint: string;
  spotlightRgb: string;
  isDark: boolean;
  defaultSlideIndex: number;
  outBubbleBg: string;
  inBubbleBg: string;
  inBubbleText: string;
}

export interface AuthStorySlide {
  id: string;
  image: string;
  alt: string;
  objectPosition: string;
  followUp: string;
  bubbleIn: string;
  bubbleInTime: string;
  bubbleOut: string;
  bubbleOutTime: string;
  icon: 'lock' | 'message' | 'sparkles' | 'phone';
}

export const AUTH_SLIDES: AuthStorySlide[] = [
  {
    id: 'midnight',
    image: authHumanDarkImg,
    alt: 'Young woman smiling while messaging on a smartphone beside a twilight city window',
    objectPosition: 'center 25%',
    followUp: 'Instant whispers, even after midnight.',
    bubbleIn: 'Still up?',
    bubbleInTime: '11:42',
    bubbleOut: 'Always for you',
    bubbleOutTime: '11:42',
    icon: 'lock',
  },
  {
    id: 'morning',
    image: authHumanLightImg,
    alt: 'Young man smiling while reading a message on a sunlit terrace',
    objectPosition: 'center 22%',
    followUp: 'Fast, warm, built for real talk.',
    bubbleIn: 'Coffee in 10?',
    bubbleInTime: '9:14',
    bubbleOut: 'Already here',
    bubbleOutTime: '9:15',
    icon: 'message',
  },
  {
    id: 'friends',
    image: authHumanFriendsImg,
    alt: 'Two close friends laughing together while sharing a photo on a smartphone',
    objectPosition: 'center 26%',
    followUp: 'Moments shared closer with friends.',
    bubbleIn: 'Send that photo',
    bubbleInTime: '2:38',
    bubbleOut: 'Dropped in HD',
    bubbleOutTime: '2:38',
    icon: 'sparkles',
  },
  {
    id: 'calls',
    image: authHumanCallImg,
    alt: 'Young man smiling on a golden-hour rooftop video call',
    objectPosition: 'center 22%',
    followUp: 'Crystal voice & video calls anywhere.',
    bubbleIn: 'Joining call',
    bubbleInTime: '6:07',
    bubbleOut: 'Sounds so clear',
    bubbleOutTime: '6:08',
    icon: 'phone',
  },
];

export const SLIDE_DURATION_MS = 6200;

export const AUTH_THEME_ORDER: ThemeType[] = [
  'dark',
  'light',
  'kenya',
  'midnight',
  'sunset',
  'amoled',
  'matrix',
];

export const AUTH_ATMOSPHERE: Record<ThemeType, AuthAtmosphere> = {
  dark: {
    label: 'Dark',
    baseHex: '#070D19',
    accentHex: '#007BFF',
    accentGlowHex: '#60A5FA',
    orbA: 'rgba(0, 123, 255, 0.34)',
    orbB: 'rgba(56, 189, 248, 0.2)',
    orbC: 'rgba(99, 102, 241, 0.24)',
    gridColor: 'rgba(148, 163, 184, 0.1)',
    photoTint: 'linear-gradient(155deg, rgba(0, 95, 220, 0.18), rgba(7, 13, 25, 0.22))',
    spotlightRgb: '56, 189, 248',
    isDark: true,
    defaultSlideIndex: 0,
    outBubbleBg: 'rgba(0, 123, 255, 0.86)',
    inBubbleBg: 'rgba(15, 23, 42, 0.72)',
    inBubbleText: 'text-slate-100',
  },
  light: {
    label: 'Light',
    baseHex: '#F3F7FC',
    accentHex: '#007BFF',
    accentGlowHex: '#38BDF8',
    orbA: 'rgba(0, 123, 255, 0.22)',
    orbB: 'rgba(56, 189, 248, 0.22)',
    orbC: 'rgba(129, 140, 248, 0.16)',
    gridColor: 'rgba(51, 65, 85, 0.08)',
    photoTint: 'linear-gradient(160deg, rgba(255, 255, 255, 0.05), rgba(0, 112, 243, 0.14))',
    spotlightRgb: '0, 123, 255',
    isDark: false,
    defaultSlideIndex: 1,
    outBubbleBg: 'rgba(0, 123, 255, 0.9)',
    inBubbleBg: 'rgba(255, 255, 255, 0.84)',
    inBubbleText: 'text-slate-900',
  },
  amoled: {
    label: 'AMOLED',
    baseHex: '#000000',
    accentHex: '#007BFF',
    accentGlowHex: '#93C5FD',
    orbA: 'rgba(0, 123, 255, 0.24)',
    orbB: 'rgba(139, 92, 246, 0.18)',
    orbC: 'rgba(14, 165, 233, 0.14)',
    gridColor: 'rgba(255, 255, 255, 0.06)',
    photoTint: 'linear-gradient(160deg, rgba(0, 0, 0, 0.3), rgba(0, 80, 200, 0.18))',
    spotlightRgb: '96, 165, 250',
    isDark: true,
    defaultSlideIndex: 0,
    outBubbleBg: 'rgba(0, 123, 255, 0.88)',
    inBubbleBg: 'rgba(12, 12, 16, 0.8)',
    inBubbleText: 'text-zinc-100',
  },
  kenya: {
    label: 'Kenya',
    baseHex: '#F7F3EC',
    accentHex: '#C8231D',
    accentGlowHex: '#F59E0B',
    orbA: 'rgba(200, 35, 29, 0.18)',
    orbB: 'rgba(11, 102, 35, 0.18)',
    orbC: 'rgba(217, 119, 6, 0.14)',
    gridColor: 'rgba(87, 83, 78, 0.08)',
    photoTint: 'linear-gradient(155deg, rgba(200, 35, 29, 0.1), rgba(11, 102, 35, 0.14))',
    spotlightRgb: '200, 35, 29',
    isDark: false,
    defaultSlideIndex: 2,
    outBubbleBg: 'rgba(200, 35, 29, 0.88)',
    inBubbleBg: 'rgba(11, 102, 35, 0.86)',
    inBubbleText: 'text-white',
  },
  midnight: {
    label: 'Midnight',
    baseHex: '#040614',
    accentHex: '#6366F1',
    accentGlowHex: '#C084FC',
    orbA: 'rgba(99, 102, 241, 0.36)',
    orbB: 'rgba(168, 85, 247, 0.24)',
    orbC: 'rgba(56, 189, 248, 0.18)',
    gridColor: 'rgba(165, 180, 252, 0.09)',
    photoTint: 'linear-gradient(155deg, rgba(79, 70, 229, 0.24), rgba(4, 6, 20, 0.28))',
    spotlightRgb: '129, 140, 248',
    isDark: true,
    defaultSlideIndex: 0,
    outBubbleBg: 'rgba(79, 70, 229, 0.88)',
    inBubbleBg: 'rgba(15, 23, 42, 0.74)',
    inBubbleText: 'text-indigo-50',
  },
  sunset: {
    label: 'Sunset',
    baseHex: '#FFF5EE',
    accentHex: '#EA580C',
    accentGlowHex: '#FBBF24',
    orbA: 'rgba(249, 115, 22, 0.24)',
    orbB: 'rgba(244, 63, 94, 0.18)',
    orbC: 'rgba(251, 191, 36, 0.22)',
    gridColor: 'rgba(154, 52, 18, 0.07)',
    photoTint: 'linear-gradient(155deg, rgba(249, 115, 22, 0.14), rgba(225, 29, 72, 0.1))',
    spotlightRgb: '249, 115, 22',
    isDark: false,
    defaultSlideIndex: 3,
    outBubbleBg: 'rgba(234, 88, 12, 0.9)',
    inBubbleBg: 'rgba(255, 251, 245, 0.88)',
    inBubbleText: 'text-orange-950',
  },
  matrix: {
    label: 'Matrix',
    baseHex: '#020704',
    accentHex: '#10B981',
    accentGlowHex: '#6EE7B7',
    orbA: 'rgba(16, 185, 129, 0.26)',
    orbB: 'rgba(5, 150, 105, 0.2)',
    orbC: 'rgba(52, 211, 153, 0.12)',
    gridColor: 'rgba(16, 185, 129, 0.12)',
    photoTint: 'linear-gradient(155deg, rgba(6, 78, 59, 0.3), rgba(0, 0, 0, 0.4))',
    spotlightRgb: '16, 185, 129',
    isDark: true,
    defaultSlideIndex: 0,
    outBubbleBg: 'rgba(5, 150, 105, 0.88)',
    inBubbleBg: 'rgba(2, 20, 12, 0.8)',
    inBubbleText: 'text-emerald-200',
  },
};

const NOISE_SVG_DATA_URL =
  "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 180 180' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")";

export function useAuthStoryCarousel(theme: ThemeType) {
  const defaultIdx = (AUTH_ATMOSPHERE[theme] || AUTH_ATMOSPHERE.dark).defaultSlideIndex;
  const [slideIndex, setSlideIndex] = useState(defaultIdx);
  const [isPaused, setIsPaused] = useState(false);

  // Preload all portrait photos once so crossfades are instantaneous
  useEffect(() => {
    AUTH_SLIDES.forEach((slide) => {
      const img = new Image();
      img.src = slide.image;
    });
  }, []);

  // Re-sync starting portrait when user switches theme
  useEffect(() => {
    setSlideIndex((AUTH_ATMOSPHERE[theme] || AUTH_ATMOSPHERE.dark).defaultSlideIndex);
  }, [theme]);

  // Auto-advance timer (pauses cleanly on hover or user toggle)
  useEffect(() => {
    if (isPaused) return;
    const timer = window.setTimeout(() => {
      setSlideIndex((prev) => (prev + 1) % AUTH_SLIDES.length);
    }, SLIDE_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [slideIndex, isPaused]);

  const goTo = (index: number) => {
    setSlideIndex(((index % AUTH_SLIDES.length) + AUTH_SLIDES.length) % AUTH_SLIDES.length);
  };

  const next = () => goTo(slideIndex + 1);
  const prev = () => goTo(slideIndex - 1);
  const togglePause = () => setIsPaused((p) => !p);

  return {
    slideIndex,
    slide: AUTH_SLIDES[slideIndex],
    isPaused,
    setIsPaused,
    goTo,
    next,
    prev,
    togglePause,
  };
}

function renderSlideIcon(icon: AuthStorySlide['icon']) {
  switch (icon) {
    case 'lock':
      return <Lock className="w-3.5 h-3.5" />;
    case 'phone':
      return <Phone className="w-3.5 h-3.5" />;
    case 'sparkles':
      return <Sparkles className="w-3.5 h-3.5" />;
    default:
      return <MessageSquare className="w-3.5 h-3.5" />;
  }
}

interface AuthBackdropProps {
  theme: ThemeType;
  activeSlide: AuthStorySlide;
  pointerX: MotionValue<number>;
  pointerY: MotionValue<number>;
}

export const AuthBackdrop: React.FC<AuthBackdropProps> = ({
  theme,
  activeSlide,
  pointerX,
  pointerY,
}) => {
  const atm = AUTH_ATMOSPHERE[theme] || AUTH_ATMOSPHERE.dark;
  const orbAX = useTransform(pointerX, [-1, 1], [-28, 28]);
  const orbAY = useTransform(pointerY, [-1, 1], [-22, 22]);
  const orbBX = useTransform(pointerX, [-1, 1], [34, -34]);
  const orbBY = useTransform(pointerY, [-1, 1], [24, -24]);
  const orbCX = useTransform(pointerX, [-1, 1], [-18, 18]);
  const orbCY = useTransform(pointerY, [-1, 1], [20, -20]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 overflow-hidden transition-colors duration-700"
      style={{ backgroundColor: atm.baseHex }}
    >
      {/* Mobile subtle auto-transitioning photo echo behind the auth UI */}
      <div className="absolute inset-x-0 top-0 h-[56vh] lg:hidden overflow-hidden">
        <AnimatePresence mode="wait">
          <motion.img
            key={activeSlide.id}
            src={activeSlide.image}
            alt=""
            referrerPolicy="no-referrer"
            initial={{ opacity: 0, scale: 1.09 }}
            animate={{ opacity: atm.isDark ? 0.34 : 0.28, scale: 1.02 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
            className="w-full h-full object-cover blur-[16px] saturate-125"
            style={{ objectPosition: activeSlide.objectPosition }}
          />
        </AnimatePresence>
        <div
          className="absolute inset-0"
          style={{
            background: `linear-gradient(to bottom, transparent 0%, ${atm.baseHex} 92%)`,
          }}
        />
      </div>

      {/* Animated drifting aurora orbs with pointer parallax */}
      <motion.div style={{ x: orbAX, y: orbAY }} className="absolute -top-[18%] -left-[12%]">
        <motion.div
          animate={{
            x: [0, 42, -18, 0],
            y: [0, 26, -24, 0],
            scale: [1, 1.12, 0.96, 1],
          }}
          transition={{ duration: 18, repeat: Infinity, ease: 'easeInOut' }}
          className="w-[56vw] h-[56vw] max-w-[760px] max-h-[760px] rounded-full blur-[95px] transition-colors duration-700"
          style={{ backgroundColor: atm.orbA }}
        />
      </motion.div>

      <motion.div style={{ x: orbBX, y: orbBY }} className="absolute -bottom-[20%] -right-[10%]">
        <motion.div
          animate={{
            x: [0, -36, 22, 0],
            y: [0, -28, 18, 0],
            scale: [1, 1.08, 0.94, 1],
          }}
          transition={{ duration: 22, repeat: Infinity, ease: 'easeInOut' }}
          className="w-[52vw] h-[52vw] max-w-[700px] max-h-[700px] rounded-full blur-[105px] transition-colors duration-700"
          style={{ backgroundColor: atm.orbB }}
        />
      </motion.div>

      <motion.div style={{ x: orbCX, y: orbCY }} className="absolute top-[28%] left-[36%]">
        <motion.div
          animate={{
            x: [0, 28, -28, 0],
            y: [0, -30, 16, 0],
            scale: [1, 1.15, 0.95, 1],
          }}
          transition={{ duration: 16, repeat: Infinity, ease: 'easeInOut' }}
          className="w-[38vw] h-[38vw] max-w-[520px] max-h-[520px] rounded-full blur-[90px] transition-colors duration-700"
          style={{ backgroundColor: atm.orbC }}
        />
      </motion.div>

      {/* Architectural subtle radial-masked dot grid */}
      <div
        className="absolute inset-0 transition-opacity duration-700"
        style={{
          backgroundImage: `radial-gradient(${atm.gridColor} 1px, transparent 1px)`,
          backgroundSize: '26px 26px',
          maskImage: 'radial-gradient(ellipse 75% 75% at 50% 45%, black 25%, transparent 100%)',
          WebkitMaskImage:
            'radial-gradient(ellipse 75% 75% at 50% 45%, black 25%, transparent 100%)',
        }}
      />

      {/* Fine film-grain texture */}
      <div
        className="absolute inset-0 opacity-[0.032] mix-blend-overlay"
        style={{ backgroundImage: NOISE_SVG_DATA_URL }}
      />
    </div>
  );
};

interface AuthHeroCanvasProps {
  theme: ThemeType;
  slideIndex: number;
  slide: AuthStorySlide;
  isPaused: boolean;
  onSelectSlide: (index: number) => void;
  onPrev: () => void;
  onNext: () => void;
  onTogglePause: () => void;
  onHoverChange: (hovered: boolean) => void;
  pointerX: MotionValue<number>;
  pointerY: MotionValue<number>;
}

export const AuthHeroCanvas: React.FC<AuthHeroCanvasProps> = ({
  theme,
  slideIndex,
  slide,
  isPaused,
  onSelectSlide,
  onPrev,
  onNext,
  onTogglePause,
  onHoverChange,
  pointerX,
  pointerY,
}) => {
  const [failedIds, setFailedIds] = useState<Record<string, boolean>>({});
  const atm = AUTH_ATMOSPHERE[theme] || AUTH_ATMOSPHERE.dark;

  // Multi-layer GPU parallax transforms
  const cardRotateY = useTransform(pointerX, [-1, 1], [-3.2, 3.2]);
  const cardRotateX = useTransform(pointerY, [-1, 1], [2.4, -2.4]);
  const imgX = useTransform(pointerX, [-1, 1], [18, -18]);
  const imgY = useTransform(pointerY, [-1, 1], [13, -13]);
  const brandX = useTransform(pointerX, [-1, 1], [-8, 8]);
  const brandY = useTransform(pointerY, [-1, 1], [-6, 6]);
  const bubble1X = useTransform(pointerX, [-1, 1], [-22, 22]);
  const bubble1Y = useTransform(pointerY, [-1, 1], [-16, 16]);
  const bubble2X = useTransform(pointerX, [-1, 1], [-32, 32]);
  const bubble2Y = useTransform(pointerY, [-1, 1], [-22, 22]);
  const glareX = useTransform(pointerX, [-1, 1], ['14%', '86%']);
  const glareY = useTransform(pointerY, [-1, 1], ['14%', '86%']);
  const glareBg = useMotionTemplate`radial-gradient(480px circle at ${glareX} ${glareY}, rgba(${atm.spotlightRgb}, 0.22), transparent 65%)`;

  return (
    <aside
      className="hidden lg:flex lg:col-span-6 p-5 xl:p-7 items-stretch"
      style={{ perspective: '1300px' }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 14 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
        onMouseEnter={() => onHoverChange(true)}
        onMouseLeave={() => onHoverChange(false)}
        style={{
          rotateX: cardRotateX,
          rotateY: cardRotateY,
          transformStyle: 'preserve-3d',
        }}
        className="relative w-full h-full min-h-[620px] rounded-[32px] overflow-hidden shadow-[0_32px_95px_-22px_rgba(0,0,0,0.48)] ring-1 ring-white/15 will-change-transform select-none"
      >
        {/* Depth Layer 0: Auto-transitioning photorealistic scenes with counter-parallax & smooth zoom */}
        <motion.div
          style={{ x: imgX, y: imgY }}
          className="absolute -inset-6 will-change-transform"
        >
          <AnimatePresence mode="sync">
            {!failedIds[slide.id] ? (
              <motion.img
                key={slide.id}
                src={slide.image}
                alt={slide.alt}
                referrerPolicy="no-referrer"
                onError={() => setFailedIds((prev) => ({ ...prev, [slide.id]: true }))}
                initial={{ opacity: 0, scale: 1.09 }}
                animate={{ opacity: 1, scale: 1.02 }}
                exit={{ opacity: 0, scale: 1.05 }}
                transition={{
                  opacity: { duration: 0.95, ease: [0.16, 1, 0.3, 1] },
                  scale: { duration: SLIDE_DURATION_MS / 1000 + 0.8, ease: 'linear' },
                }}
                className="absolute inset-0 w-full h-full object-cover"
                style={{ objectPosition: slide.objectPosition }}
              />
            ) : (
              <div
                key={`${slide.id}-fallback`}
                className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-[#0b1933] via-[#0f2c59] to-[#091426]"
              >
                <MessageSquare className="w-24 h-24 text-white/20" />
              </div>
            )}
          </AnimatePresence>
        </motion.div>

        {/* Depth Layer 1: Theme color-grade glaze & measured scrims */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 transition-all duration-700"
          style={{ background: atm.photoTint }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-black/60 via-black/20 to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-64 bg-gradient-to-t from-black/88 via-black/48 to-transparent"
        />

        {/* Depth Layer 1.5: Live cursor-following specular sheen */}
        <motion.div
          aria-hidden="true"
          style={{ background: glareBg }}
          className="pointer-events-none absolute inset-0 mix-blend-screen"
        />

        {/* Subtle inner glass bezel line */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[32px] ring-1 ring-inset ring-white/20"
        />

        {/* Depth Layer 2: Foreground Content */}
        <div className="relative z-10 h-full flex flex-col justify-between p-8 xl:p-9">
          {/* Top Bar: Story Progress Bars + Brand Mark + Quiet Playback Controls */}
          <div className="space-y-5">
            {/* Story progress rail */}
            <div className="grid grid-cols-4 gap-2" role="tablist" aria-label="Featured scenes">
              {AUTH_SLIDES.map((item, idx) => {
                const isActive = idx === slideIndex;
                const isPast = idx < slideIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    aria-label={`View scene ${idx + 1}: ${item.followUp}`}
                    onClick={() => onSelectSlide(idx)}
                    className="group relative h-4 flex items-center focus:outline-none"
                  >
                    <span className="w-full h-[3px] rounded-full bg-white/25 overflow-hidden block transition-all group-hover:bg-white/40">
                      {isPast ? (
                        <span className="block w-full h-full bg-white rounded-full" />
                      ) : isActive ? (
                        <motion.span
                          key={`${slide.id}-${isPaused ? 'paused' : 'run'}`}
                          initial={{ scaleX: isPaused ? 0.35 : 0 }}
                          animate={{ scaleX: isPaused ? 0.35 : 1 }}
                          transition={{
                            duration: isPaused ? 0.25 : SLIDE_DURATION_MS / 1000,
                            ease: 'linear',
                          }}
                          style={{ transformOrigin: '0% 50%', backgroundColor: atm.accentGlowHex }}
                          className="block w-full h-full rounded-full"
                        />
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-4">
              <motion.div style={{ x: brandX, y: brandY }} className="flex items-center gap-3 w-fit">
                <div
                  className="w-10 h-10 rounded-xl flex items-center justify-center text-white shadow-lg ring-1 ring-white/25 backdrop-blur-md transition-colors duration-500"
                  style={{ backgroundColor: atm.accentHex }}
                >
                  <MessageSquare className="w-5 h-5" />
                </div>
                <span className="text-xl font-bold tracking-tight text-white drop-shadow-sm">
                  ChezaDM
                </span>
              </motion.div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onPrev}
                  aria-label="Previous scene"
                  className="w-8 h-8 rounded-full bg-black/30 hover:bg-black/50 text-white/90 border border-white/15 backdrop-blur-md flex items-center justify-center transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={onTogglePause}
                  aria-label={isPaused ? 'Resume slideshow' : 'Pause slideshow'}
                  className="w-8 h-8 rounded-full bg-black/30 hover:bg-black/50 text-white/90 border border-white/15 backdrop-blur-md flex items-center justify-center transition-colors"
                >
                  {isPaused ? <Play className="w-3.5 h-3.5 ml-0.5" /> : <Pause className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={onNext}
                  aria-label="Next scene"
                  className="w-8 h-8 rounded-full bg-black/30 hover:bg-black/50 text-white/90 border border-white/15 backdrop-blur-md flex items-center justify-center transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Depth Layer 3: Scene-Synced Floating Glass Chat Bubbles */}
          <div className="relative flex flex-col gap-3 items-end my-auto pt-16 pr-1 pointer-events-none">
            <AnimatePresence mode="wait">
              <motion.div
                key={`bubbles-${slide.id}`}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                className="flex flex-col gap-2.5 items-end"
              >
                <motion.div style={{ x: bubble1X, y: bubble1Y }}>
                  <motion.div
                    animate={{ y: [0, -5, 0] }}
                    transition={{ duration: 5.2, repeat: Infinity, ease: 'easeInOut' }}
                    className={`px-4 py-2.5 rounded-2xl rounded-br-sm backdrop-blur-xl border border-white/20 shadow-xl text-sm font-medium ${atm.inBubbleText}`}
                    style={{ backgroundColor: atm.inBubbleBg }}
                  >
                    <span className="flex items-center gap-2.5">
                      <span>{slide.bubbleIn}</span>
                      <span className="text-[11px] opacity-65 tabular-nums">
                        {slide.bubbleInTime}
                      </span>
                    </span>
                  </motion.div>
                </motion.div>

                <motion.div style={{ x: bubble2X, y: bubble2Y }} className="mr-3">
                  <motion.div
                    animate={{ y: [0, 5, 0] }}
                    transition={{ duration: 6.1, repeat: Infinity, ease: 'easeInOut', delay: 0.4 }}
                    className="px-4 py-2.5 rounded-2xl rounded-br-sm backdrop-blur-xl border border-white/25 shadow-2xl text-sm font-medium text-white"
                    style={{ backgroundColor: atm.outBubbleBg }}
                  >
                    <span className="flex items-center gap-2">
                      <span>{slide.bubbleOut}</span>
                      <span className="text-[11px] text-white/75 tabular-nums">
                        {slide.bubbleOutTime}
                      </span>
                      <CheckCheck className="w-3.5 h-3.5 text-sky-200 shrink-0" />
                    </span>
                  </motion.div>
                </motion.div>
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Depth Layer 4: Changing Follow-Up Line + Exquisitely Styled "Private chat. Your Circle." Below */}
          <motion.div style={{ x: brandX, y: brandY }} className="space-y-3.5">
            {/* Animated per-scene follow-up line */}
            <div className="min-h-[26px] flex items-center">
              <AnimatePresence mode="wait">
                <motion.div
                  key={`follow-${slide.id}`}
                  initial={{ opacity: 0, y: 10, filter: 'blur(4px)' }}
                  animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                  exit={{ opacity: 0, y: -8, filter: 'blur(4px)' }}
                  transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
                  className="inline-flex items-center gap-2 text-sm font-medium text-white/90 tracking-[0.01em] drop-shadow"
                >
                  <span style={{ color: atm.accentGlowHex }}>{renderSlideIcon(slide.icon)}</span>
                  <span>{slide.followUp}</span>
                </motion.div>
              </AnimatePresence>
            </div>

            {/* Subtle illuminated divider hairline */}
            <div
              className="h-px w-16 rounded-full transition-colors duration-700"
              style={{
                background: `linear-gradient(90deg, ${atm.accentGlowHex}, rgba(255,255,255,0.12))`,
              }}
            />

            {/* Hero Signature Lockup: "Private chat. Your Circle" */}
            <h1 className="text-[34px] xl:text-[42px] font-extrabold tracking-[-0.035em] leading-[1.06] [text-wrap:balance] drop-shadow-md">
              <span className="text-white block">Private chat.</span>
              <span
                className="bg-clip-text text-transparent block transition-all duration-700"
                style={{
                  backgroundImage: `linear-gradient(100deg, #FFFFFF 0%, ${atm.accentGlowHex} 58%, #FFFFFF 100%)`,
                }}
              >
                Your Circle.
              </span>
            </h1>

            {/* Quiet scene index metadata */}
            <div className="flex items-center gap-2 text-[11px] font-medium text-white/60 tabular-nums pt-0.5">
              <span>{String(slideIndex + 1).padStart(2, '0')} / {String(AUTH_SLIDES.length).padStart(2, '0')}</span>
              <span aria-hidden="true">·</span>
              <span>Encrypted</span>
              <span aria-hidden="true">·</span>
              <span>Real-time</span>
            </div>
          </motion.div>
        </div>
      </motion.div>
    </aside>
  );
};

interface AuthThemeSwitchProps {
  theme: ThemeType;
  onCycleTheme: () => void;
}

export const AuthThemeSwitch: React.FC<AuthThemeSwitchProps> = ({ theme, onCycleTheme }) => {
  const atm = AUTH_ATMOSPHERE[theme] || AUTH_ATMOSPHERE.dark;
  return (
    <motion.button
      type="button"
      onClick={onCycleTheme}
      whileHover={{ scale: 1.05 }}
      whileTap={{ scale: 0.94 }}
      aria-label={`Switch theme (current: ${atm.label})`}
      title={`Theme: ${atm.label}`}
      className={`fixed top-4 right-4 z-30 min-h-[42px] px-3 rounded-2xl backdrop-blur-xl border flex items-center gap-2 text-xs font-semibold transition-colors shadow-lg ${
        atm.isDark
          ? 'bg-slate-900/55 border-white/12 text-slate-100 hover:bg-slate-900/75'
          : 'bg-white/70 border-slate-900/10 text-slate-800 hover:bg-white/90'
      }`}
    >
      <Palette className="w-3.5 h-3.5 shrink-0" style={{ color: atm.accentHex }} />
      <span className="whitespace-nowrap">{atm.label}</span>
    </motion.button>
  );
};
