import { useEffect, useRef, useState } from "react";
import { ArrowDownRight, ArrowUpLeft, Crosshair, Pin, PinOff, X } from "lucide-react";
import type { Marker } from "leaflet";
import "leaflet/dist/leaflet.css";
import { normalizeLongitude, type Point } from "./distance";

export type Result = { start: Point; guess: Point; distance: number };
type Props = { onError: () => void } & (
  | { result: Result; onCheck?: never }
  | { result?: never; onCheck: (point: Point) => void }
);

export default function GuessMap({ result, onCheck, onError }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const [guess, setGuess] = useState<Point>();
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [size, setSize] = useState(1);
  const expanded = open || pinned;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function init() {
      const [L, response] = await Promise.all([
        import("leaflet"), fetch("/geo-captcha/labels.json", { signal }),
      ]);
      const labels: [number, number, number, string, number][] = await response.json();
      const element = container.current;
      if (!element || signal.aborted) return;
      const map = L.map(element, {
        minZoom: -1, maxZoom: 5, zoomSnap: 0.05, zoomDelta: 0.75,
        zoomAnimation: false, markerZoomAnimation: false, doubleClickZoom: false,
        attributionControl: false, maxBoundsViscosity: 1,
      });
      signal.addEventListener("abort", () => map.remove());
      const center = result
        ? result.start.lng + normalizeLongitude(result.guess.lng - result.start.lng) / 2
        : 0;
      // На результате у линии перемены дат показываем соседнюю копию мира.
      const wrap = (lng: number) => center + normalizeLongitude(lng - center);
      map.setMaxBounds([[-85, center - 180], [85, center + 180]]);
      for (const offset of center === 0 ? [0] : [0, Math.sign(center) * 360]) {
        L.imageOverlay("/geo-captcha/world.webp", [[-85.05113, offset - 180], [85.05113, offset + 180]])
          .on("error", onError).addTo(map);
      }
      const names = L.layerGroup().addTo(map);
      function label(lat: number, lng: number, text: string, kind: string) {
        const span = document.createElement("span");
        span.textContent = text;
        const icon = L.divIcon({ html: span, className: `geo-label ${kind}`, iconSize: [0, 0] });
        L.marker([lat, wrap(lng)], { icon, interactive: false, keyboard: false, pane: "overlayPane" }).addTo(names);
      }
      function drawLabels() {
        names.clearLayers();
        const zoom = map.getZoom();
        if (zoom < 1.5) {
          if (zoom < 0) return;
          label(48, -104, "Сев. Америка", "continent");
          label(-15, -60, "Юж. Америка", "continent");
          label(52, 19, "Европа", "continent");
          label(54, 96, "Азия", "continent");
          label(9, 19, "Африка", "continent");
          label(-25, 134, "Австралия", "continent");
          label(20, -40, "Атлантика", "ocean");
          return;
        }
        const boxes: number[][] = [];
        const bounds = map.getBounds().pad(0.15);
        for (const [min, lat, lng, text, city] of labels) {
          if (zoom < min || !bounds.contains([lat, wrap(lng)])) continue;
          const { x, y } = map.latLngToContainerPoint([lat, wrap(lng)]);
          const half = text.length * 3.4 + 6;
          if (boxes.some(([cx, cy, width]) => Math.abs(y - cy) < 17 && Math.abs(x - cx) < half + width)) continue;
          boxes.push([x, y, half]);
          label(lat, lng, text, city ? "city" : "country");
        }
      }
      map.on("moveend", drawLabels);
      const pin = (point: Point, start = false) => L.marker(point, {
        icon: L.divIcon({ className: `geo-pin ${start ? "start" : ""}`, iconSize: [24, 24], iconAnchor: [12, 27] }),
        interactive: false, keyboard: false,
      }).addTo(map);
      let marker: Marker | undefined;
      if (result) {
        const answer = { lat: result.guess.lat, lng: wrap(result.guess.lng) };
        L.polyline([answer, result.start], { color: "#542497", dashArray: "6 8", weight: 3 }).addTo(map);
        pin(result.start, true).bindTooltip("Старт", { permanent: true, direction: "bottom" });
        pin(answer).bindTooltip(`${Math.round(result.distance).toLocaleString("ru-RU")} км`,
          { permanent: true, direction: "top", offset: [0, -27], className: "geo-distance" });
      } else {
        function choose({ lat, lng }: Point) {
          if (Math.abs(lng) > 180 || Math.abs(lat) > 85) return;
          const point = { lat, lng };
          if (marker) marker.setLatLng(point);
          else marker = pin(point);
          setGuess(point);
        }
        map.on("click", event => choose(event.latlng));
        map.on("keydown", ({ originalEvent }) => {
          if (originalEvent.key === "Enter" && originalEvent.target === element) {
            originalEvent.preventDefault();
            choose(map.getCenter());
          }
        });
      }
      function resize() {
        const overview = map.getZoom() == null || map.getZoom() <= map.getMinZoom() + 0.05;
        map.invalidateSize({ animate: false });
        const { x, y } = map.getSize();
        const min = Math.log2(Math.max(x, y) / 256);
        map.setMinZoom(min);
        if (result) {
          map.fitBounds([[result.start.lat, result.start.lng], [result.guess.lat, wrap(result.guess.lng)]], {
            paddingTopLeft: [54, 64], paddingBottomRight: [54, 98], maxZoom: 4, animate: false,
          });
        } else if (overview) map.setView([16, 0], min, { animate: false });
        drawLabels();
      }
      resize();
      const observer = new ResizeObserver(resize);
      observer.observe(element);
      signal.addEventListener("abort", () => observer.disconnect());
    }
    init().catch(() => { if (!signal.aborted) onError(); });
    return () => controller.abort();
  }, [onError, result]);

  return (
    <div className={result ? "geo-summary" : `geo-dock ${expanded ? "expanded" : ""}`} data-size={size}
      onPointerEnter={e => { if (!result && e.pointerType === "mouse") setOpen(true); }}
      onPointerLeave={e => { if (e.pointerType === "mouse" && !e.buttons) setOpen(false); }}
      onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}>
      {!result && expanded && (
        <div className="geo-resize">
          <button aria-label="Увеличить карту" disabled={size === 2} onClick={() => setSize(size + 1)}><ArrowUpLeft /></button>
          <button aria-label="Уменьшить карту" disabled={size === 0} onClick={() => setSize(size - 1)}><ArrowDownRight /></button>
          <button aria-label="Закрепить карту" aria-pressed={pinned} onClick={() => setPinned(!pinned)}>
            {pinned ? <PinOff /> : <Pin />}
          </button>
          <button aria-label="Свернуть карту" onClick={() => { setPinned(false); setOpen(false); }}><X /></button>
        </div>
      )}
      <div className="relative isolate min-h-0 flex-1 overflow-hidden rounded-[inherit]">
        <div ref={container} tabIndex={0} role="application" inert={!result && !expanded}
          aria-label={result ? "Старт и твой ответ" : "Карта мира. Стрелки — перемещение, плюс и минус — масштаб, Enter — отметить центр."}
          className="peer size-full" />
        {!result && <Crosshair aria-hidden className="pointer-events-none absolute top-1/2 left-1/2 z-[1000] hidden size-5 -translate-1/2 text-violet-900 peer-focus-visible:block" />}
        {!result && !expanded && <button className="absolute inset-0 z-[1001]" aria-label="Карта"
          onClick={() => { setOpen(true); requestAnimationFrame(() => container.current?.focus()); }} />}
      </div>
      {!result && <button className="geo-action" disabled={!guess} onClick={() => guess && onCheck(guess)}>
        {guess ? "Угадать" : "Поставь метку на карте"}
      </button>}
    </div>
  );
}
