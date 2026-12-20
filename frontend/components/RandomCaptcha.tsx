"use client";

import { lazy, startTransition, useEffect, useLayoutEffect, useRef, useState, type ComponentType } from "react";
import Image from "next/image";
import { X } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { CONFIG } from "@/lib/config";
import DoomCaptcha from "./DoomCaptcha";

interface CaptchaProps {
  onSolved: () => void;
  onClose: () => void;
}

interface CaptchaType {
  name: string;
  logo: string;
  component: ComponentType<CaptchaProps>;
}

// Для новой капчи добавьте её окно с обработчиками onSolved и onClose.
const captchas: [CaptchaType, ...CaptchaType[]] = [
  { name: "DOOM", logo: "/doom/logo.png", component: DoomCaptcha },
  {
    name: "Верстак",
    logo: "/craft/logo.png",
    component: lazy(() => import("./craft-captcha/CraftCaptcha")),
  },
];
if (CONFIG.geoCaptcha.provider !== "off" && CONFIG.geoCaptcha.key) {
  captchas.push({
    name: "Угадай место",
    logo: "/geo-captcha/logo.svg",
    component: lazy(() => import("./geo-captcha/GeoCaptcha")),
  });
}

const start = 3;
const finish = 21;
const step = 136; // Карточка 128 px и отступ 8 px.

function createReel() {
  return Array.from({ length: finish + 4 }, () =>
    captchas[Math.floor(Math.random() * captchas.length)]
  );
}

export default function RandomCaptcha(props: CaptchaProps) {
  const [reel] = useState(createReel);
  const [landed, setLanded] = useState(false);
  const [playing, setPlaying] = useState(false);
  const reduceMotion = useReducedMotion();
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const winner = reel[finish];

  useLayoutEffect(() => {
    const element = dialog.current;
    if (element && document.activeElement instanceof HTMLElement) opener.current = document.activeElement;
    element?.showModal();
    return () => element?.close();
  }, [playing]);

  useEffect(() => () => opener.current?.focus({ preventScroll: true }), []);

  useEffect(() => {
    if (!landed && !reduceMotion) return;
    // Пока загружается выбранная игра, рулетку всё ещё можно закрыть.
    const timer = window.setTimeout(() => startTransition(() => setPlaying(true)), 650);
    return () => window.clearTimeout(timer);
  }, [landed, reduceMotion]);

  if (playing) return <winner.component {...props} />;

  const stopped = landed || reduceMotion;
  return (
    <dialog
      ref={dialog}
      aria-label="Выбор капчи"
      onCancel={props.onClose}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) props.onClose();
      }}
      className="m-auto w-[min(720px,94vw)] overflow-hidden rounded-xl bg-zinc-950 text-white shadow-2xl backdrop:bg-black/65"
    >
      <div className="relative border border-white/10 rounded-xl pb-6">
        <button
          type="button"
          aria-label="Закрыть"
          onClick={props.onClose}
          className="absolute right-3 top-3 grid size-9 place-items-center rounded-md text-zinc-400 hover:bg-white/10 hover:text-white"
        >
          <X size={20} />
        </button>
        <h2 aria-live="polite" className="py-5 text-center font-semibold">
          {stopped ? `Выпала капча: ${winner.name}` : "Выбираем капчу…"}
        </h2>
        <div aria-hidden="true" className="relative overflow-hidden bg-black py-3">
          <motion.div
            className="relative left-1/2 flex w-max gap-[8px] -ml-[64px]"
            initial={{ x: -(reduceMotion ? finish : start) * step }}
            animate={{ x: -finish * step }}
            transition={{ duration: reduceMotion ? 0 : 2.6, ease: [0.12, 0.65, 0.16, 1] }}
            onAnimationComplete={() => setLanded(true)}
          >
            {reel.map((item, index) => (
              <div
                key={index}
                className={`grid h-28 w-[128px] place-items-center rounded-md border bg-gradient-to-t transition-colors ${
                  stopped && index === finish
                    ? "border-amber-400 from-amber-900/80 to-zinc-900"
                    : "border-white/10 from-zinc-800 to-zinc-950"
                }`}
              >
                <Image unoptimized src={item.logo} width={104} height={72} alt=""
                  className="h-[72px] w-[104px] object-contain" />
              </div>
            ))}
          </motion.div>
          <div className="absolute inset-0 bg-gradient-to-r from-black/90 via-transparent to-black/90" />
          <div className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-amber-400 shadow-[0_0_10px_#f59e0b]">
            <div className="absolute left-1/2 -translate-x-1/2 border-x-8 border-t-[12px] border-x-transparent border-t-amber-400" />
            <div className="absolute bottom-0 left-1/2 -translate-x-1/2 border-x-8 border-b-[12px] border-x-transparent border-b-amber-400" />
          </div>
        </div>
      </div>
    </dialog>
  );
}
