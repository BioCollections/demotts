import { CheckIcon, XIcon } from "@phosphor-icons/react/ssr";

/** Marks for comparison tables. Read out as "Yes" / "No". */
export function Yes() {
  return (
    <CheckIcon
      size={20}
      weight="bold"
      role="img"
      aria-label="Yes"
      className="mx-auto text-emerald-700"
    />
  );
}

export function No() {
  return (
    <XIcon
      size={20}
      weight="bold"
      role="img"
      aria-label="No"
      className="mx-auto text-muted"
    />
  );
}
