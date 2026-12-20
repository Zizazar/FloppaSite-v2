"use client";

import { useEffect } from "react";
import { X } from "lucide-react";

interface DoomCaptchaProps {
  /** Вызывается, когда игрок убил 3 монстров (капча пройдена). */
  onSolved: () => void;
  /** Закрыть капчу без прохождения. */
  onClose: () => void;
}

/**
 * DOOM-капча: перед сменой скина пользователь должен убить трёх монстров.
 *
 * Сама игра (Emscripten-сборка DOOM) живёт в iframe (/doom/index.html), чтобы
 * её глобальные объекты (Module, canvas) и повторное подключение скриптов не
 * конфликтовали с React/StrictMode. Об успехе iframe сообщает через postMessage
 * ({ type: "doom-captcha-solved" }) — см. public/doom/doom_manager.js.
 */
export default function DoomCaptcha({ onSolved, onClose }: DoomCaptchaProps) {
  useEffect(() => {
    const handleMessage = (e: MessageEvent) => {
      // Принимаем сообщение только от нашего же origin (iframe того же сайта).
      if (e.origin !== window.location.origin) return;
      if (e.data?.type === "doom-captcha-solved") {
        onSolved();
      }
    };
    window.addEventListener("message", handleMessage);

    // Закрытие по Esc.
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);

    return () => {
      window.removeEventListener("message", handleMessage);
      window.removeEventListener("keydown", handleKey);
    };
  }, [onSolved, onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 overflow-auto"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label="DOOM Captcha" className="relative my-auto shadow-xl w-full max-w-[440px] [container-type:inline-size]">
        <button
          onClick={onClose}
          aria-label="Закрыть"
          className="absolute top-2 right-2 z-10 flex items-center justify-center size-9 text-white hover:bg-black/10"
        >
          <X className="w-5 h-5" />
        </button>
        <iframe
          src="/doom/index.html"
          title="DOOM Captcha"
          scrolling="no"
          className="block w-full h-[calc(62.5cqw+172px)] border-0"
        />
      </div>
    </div>
  );
}
