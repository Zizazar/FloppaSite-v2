import { CONFIG } from "@/lib/config";
import type { ViewerProps } from "./locations";

export default function GoogleEmbedViewer({ location, resetKey, onError }: ViewerProps<"google">) {
  const params = new URLSearchParams({ key: CONFIG.geoCaptcha.key, pano: location.panoId });
  if (location.heading !== undefined) params.set("heading", String(location.heading));
  return (
    <iframe
      key={resetKey}
      title="Панорама Google Street View"
      src={`https://www.google.com/maps/embed/v1/streetview?${params}`}
      referrerPolicy="strict-origin-when-cross-origin"
      className="size-full border-0"
      onError={onError}
      allowFullScreen
    />
  );
}
