import { PlusIcon } from "@phosphor-icons/react/ssr";
import type { ReactNode } from "react";

export function FaqList({ children }: { children: ReactNode }) {
  return <div className="not-prose divide-y divide-border border-y border-border">{children}</div>;
}

/** One question. Uses <details>, so it works without JavaScript and is searchable in-page. */
export function FaqItem({
  question,
  children,
}: {
  question: ReactNode;
  children: ReactNode;
}) {
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-start justify-between gap-4 py-4 text-base font-medium hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand [&::-webkit-details-marker]:hidden">
        <span>{question}</span>
        <PlusIcon
          size={20}
          aria-hidden
          className="mt-0.5 shrink-0 text-brand transition-transform duration-200 group-open:rotate-45"
        />
      </summary>
      <div className="prose pb-5 pr-8">{children}</div>
    </details>
  );
}
