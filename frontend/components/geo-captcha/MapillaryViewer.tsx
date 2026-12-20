import { useEffect, useRef, useState } from "react";
import type { Viewer } from "mapillary-js";
import "mapillary-js/dist/mapillary.css";
import { CONFIG } from "@/lib/config";
import type { ViewerProps } from "./locations";

export default function MapillaryViewer({ location, resetKey, onError }: ViewerProps<"mapillary">) {
  const container = useRef<HTMLDivElement>(null);
  const dial = useRef<HTMLDivElement>(null);
  const [readyKey, setReadyKey] = useState<number | null>(null);

  useEffect(() => {
    let viewer: Viewer | undefined;
    let disposed = false;
    const timeout = window.setTimeout(onError, 20000);
    async function start() {
      const { Viewer, isSupported, NavigationDirection } = await import("mapillary-js");
      if (disposed || !container.current) return;
      if (!isSupported()) return onError();

      viewer = new Viewer({
        container: container.current,
        accessToken: CONFIG.geoCaptcha.key,
        component: {
          cover: false,
          bearing: false,
          direction: true,
          // Фильтр SDK применяется к пространственным стрелкам, но не к плееру серии.
          sequence: false,
          keyboard: { keyPlay: false, keySequenceNavigation: false },
        },
      });
      viewer.on("bearing", ({ bearing }) => {
        if (dial.current && !disposed) dial.current.style.transform = `translateX(${-bearing * 1.4}px)`;
      });
      await viewer.setFilter(["==", "cameraType", "spherical"]);
      if (disposed) return;
      let checkedStart = false;
      viewer.on("spatialedges", ({ status }) => {
        if (disposed || checkedStart || !status.cached) return;
        checkedStart = true;
        window.clearTimeout(timeout);
        const exits = status.edges.filter(edge => edge.data.direction === NavigationDirection.Spherical);
        if (exits.length < 2) onError();
        else setReadyKey(resetKey);
      });
      const image = await viewer.moveTo(location.imageId);
      if (!disposed && image.cameraType !== "spherical") onError();
    }
    start().catch(() => { if (!disposed) onError(); });
    return () => {
      disposed = true;
      window.clearTimeout(timeout);
      viewer?.remove();
    };
  }, [location.imageId, resetKey, onError]);

  return (
    <>
      {readyKey !== resetKey && (
        <p role="status" className="absolute inset-0 grid place-items-center text-sm text-zinc-300">
          Загружаем панораму и проверяем переходы…
        </p>
      )}
      <div className={`size-full ${readyKey === resetKey ? "" : "invisible"}`}>
        <div key={resetKey} ref={container} className="relative size-full" />
        <div className="geo-compass" aria-hidden>
          <div ref={dial}>
            {["W","NW","N","NE","E","SE","S","SW","W","NW","N","NE","E"].map((name, i) =>
              <span key={i}>{name}</span>)}
          </div>
        </div>
      </div>
    </>
  );
}
