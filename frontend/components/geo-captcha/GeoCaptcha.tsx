"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Flag, Loader2, MapPin, MapPinOff, Play, Shuffle, X } from "lucide-react";
import { CONFIG } from "@/lib/config";
import DoomCaptcha from "../DoomCaptcha";
import GoogleEmbedViewer from "./GoogleEmbedViewer";
import MapillaryViewer from "./MapillaryViewer";
import GuessMap, { type Result } from "./GuessMap";
import { distanceKm } from "./distance";
import { findLocation, type Location } from "./locations";
import "./geo.css";

interface Props {
  onSolved: () => void;
  onClose: () => void;
}

const radius = CONFIG.geoCaptcha.radiusKm;
const limit = `${radius.toLocaleString("ru-RU")} км`;

export default function GeoCaptcha(props: Props) {
  const [doom, setDoom] = useState(false);
  const [round, setRound] = useState({ number: 0, exclude: "" });
  if (doom) return <DoomCaptcha {...props} />;
  return (
    <Round key={round.number} {...props} exclude={round.exclude}
      onChange={exclude => setRound({ number: round.number + 1, exclude })}
      onDoom={() => setDoom(true)} />
  );
}

interface RoundProps extends Props {
  exclude: string;
  onChange: (exclude: string) => void;
  onDoom: () => void;
}

function Round({ exclude, onChange, onDoom, onSolved, onClose }: RoundProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [finishing, setFinishing] = useState(false);
  const [location, setLocation] = useState<Location | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const passed = result && result.distance <= radius;
  const panoramaError = useCallback(() => setError("Панорама недоступна"), []);
  const mapError = useCallback(() => setError("Не удалось загрузить карту"), []);
  const next = () => onChange(location?.id ?? exclude);

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  useEffect(() => {
    if (error) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      controller.abort();
      panoramaError();
    }, 18000);
    findLocation(exclude, controller.signal)
      .then(place => { if (!controller.signal.aborted) setLocation(place); })
      .catch(() => { if (!controller.signal.aborted) panoramaError(); })
      .finally(() => window.clearTimeout(timer));
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [exclude, error, panoramaError]);

  useEffect(() => {
    if (!finishing) return;
    // Не пропускаем второй клик сквозь закрывающееся окно в профиль.
    const timer = window.setTimeout(onSolved, 300);
    return () => window.clearTimeout(timer);
  }, [finishing, onSolved]);

  return (
    <dialog ref={dialog} aria-labelledby="geo-title" aria-describedby="geo-help" onCancel={onClose}
      className="geo-game">
      <h2 id="geo-title" className="sr-only">Угадай место</h2>
      <p id="geo-help" className="sr-only">Отметь место старта на карте с точностью до {limit}.</p>
      <button type="button" aria-label="Закрыть" className="geo-circle geo-close" onClick={onClose}><X /></button>
      {error ? (
        <div className="grid h-full place-content-center justify-items-center gap-4 text-center">
          <MapPinOff size={32} />
          <p role="alert">{error}</p>
          <button className="geo-action" onClick={next}>Другое место</button>
          <button className="underline" onClick={onDoom}>Пройти DOOM</button>
        </div>
      ) : !location ? (
        <p role="status" className="flex h-full items-center justify-center gap-2 text-sm">
          <Loader2 className="motion-safe:animate-spin" size={18} /> Ищем панораму 360°…
        </p>
      ) : result ? (
        <>
          <GuessMap key="result" result={result} onError={mapError} />
          <div className="geo-result">
            <div role="status">
              <small>{passed ? "Попадание!" : "Далеко от старта"}</small>
              {Math.round(result.distance).toLocaleString("ru-RU")} км
            </div>
            <div><small>Допуск</small>{limit}</div>
            <button className="geo-action" disabled={finishing} onClick={passed ? () => setFinishing(true) : next} autoFocus>
              {finishing ? <Loader2 size={16} className="motion-safe:animate-spin" /> : <Play size={16} fill="currentColor" />}
              {passed ? "Продолжить" : "Ещё раз"}
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="absolute inset-0 isolate">
            {location.provider === "google"
              ? <GoogleEmbedViewer location={location} resetKey={resetKey} onError={panoramaError} />
              : <MapillaryViewer location={location} resetKey={resetKey} onError={panoramaError} />}
          </div>
          <div className="geo-task"><span><MapPin fill="#ff424a" /></span>До {limit}</div>
          <div className="geo-tools">
            <button className="geo-circle" title="К началу" aria-label="К началу"
              onClick={() => setResetKey(key => key + 1)}><Flag /></button>
            <button className="geo-circle" title="Другое место" aria-label="Другое место" onClick={next}><Shuffle /></button>
            <button className="geo-circle" title="Панорама не работает" aria-label="Панорама не работает"
              onClick={panoramaError}><MapPinOff /></button>
          </div>
          <GuessMap key="guess" onCheck={guess => setResult({ start: location, guess, distance: distanceKm(location, guess) })}
            onError={mapError} />
        </>
      )}
    </dialog>
  );
}
