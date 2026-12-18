import { brand } from "@/brand";
import { IkmsHome } from "@/home/ikms-home";
import { TtsHome } from "@/home/tts-home";

// The two sites share everything below the hero except the Bliss Panel (IKMS)
// and the dashboards feature (TTS), so each has its own home component.
export default function HomePage() {
  return brand.id === "tts" ? <TtsHome /> : <IkmsHome />;
}
