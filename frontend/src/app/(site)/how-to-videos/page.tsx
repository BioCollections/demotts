import { PlayCircleIcon } from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import { brand } from "@/brand";
import { ContentPage } from "@/components/content-page";

export const metadata: Metadata = { title: "How To Videos" };

// Each site has its own recordings on Vimeo.
const videos =
  brand.id === "tts"
    ? [
        { title: "How to create & activate your account", url: "https://vimeo.com/798421927" },
        { title: "How to order & pay for a test", url: "https://vimeo.com/798423761" },
        { title: "What to do once your test is ordered", url: "https://vimeo.com/798424902" },
        { title: "How to purchase a testing credit", url: "https://vimeo.com/798426504" },
        { title: "How to authenticate a test & view results", url: "https://vimeo.com/798428366" },
      ]
    : [
        { title: "How to create account & verify results", url: "https://vimeo.com/1024383503" },
        { title: "How to order & pay for a test", url: "https://vimeo.com/1024385262" },
        { title: "What to do once your test is ordered", url: "https://vimeo.com/1024386315" },
      ];

export default function HowToVideosPage() {
  return (
    <ContentPage title="How To Videos">
      <h2>Check out our How to Videos!</h2>
      <ul className="not-prose mt-6 divide-y divide-border border-y border-border">
        {videos.map((video) => (
          <li key={video.url}>
            <a
              href={video.url}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-3 py-4 font-medium hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              <PlayCircleIcon size={28} aria-hidden className="shrink-0 text-brand" />
              {video.title}
            </a>
          </li>
        ))}
      </ul>
    </ContentPage>
  );
}
