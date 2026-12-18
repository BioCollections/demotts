import Link from "next/link";
import type { ComponentProps } from "react";

const base =
  "inline-flex items-center justify-center whitespace-nowrap rounded-md px-5 py-2.5 text-sm font-semibold transition-transform active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

const variants = {
  primary: "bg-brand text-white hover:bg-brand-strong",
  secondary:
    "border border-border bg-surface text-foreground hover:border-brand hover:text-brand",
};

type Props = ComponentProps<typeof Link> & { variant?: keyof typeof variants };

/** A link styled as a button. Buttons use rounded-md everywhere; cards use rounded-lg. */
export function ButtonLink({ variant = "primary", className = "", ...props }: Props) {
  return <Link {...props} className={`${base} ${variants[variant]} ${className}`} />;
}
