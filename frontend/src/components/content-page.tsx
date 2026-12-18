import type { ReactNode } from "react";

/** Title band used by every inner page. */
export function PageTitle({ title }: { title: string }) {
  return (
    <div className="border-b border-border bg-surface">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 md:py-10">
        <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">
          {title}
        </h1>
      </div>
    </div>
  );
}

type Props = {
  title: string;
  /** "prose" (default) keeps long text at a readable width; "wide" is for tables and grids. */
  width?: "prose" | "wide";
  children: ReactNode;
};

/** An inner page: title band plus body. Text pages get the .prose styles from globals.css. */
export function ContentPage({ title, width = "prose", children }: Props) {
  return (
    <>
      <PageTitle title={title} />
      <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 md:py-14">
        <div className={width === "prose" ? "prose max-w-3xl" : "prose"}>
          {children}
        </div>
      </div>
    </>
  );
}
