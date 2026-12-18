"use client";

import { brand } from "@/brand";
import type { AccountKind } from "@/brand/types";

/**
 * The classic TTS site has a login page per account type; here it is one page
 * with this selector. Renders nothing on a site with a single account type.
 */
export function AccountKindPicker({
  value,
  onChange,
}: {
  value: AccountKind;
  onChange: (kind: AccountKind) => void;
}) {
  if (brand.loginKinds.length < 2) return null;
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium">Account type</legend>
      <div className="grid grid-cols-2 gap-2">
        {brand.loginKinds.map(({ kind, label }) => (
          <label
            key={kind}
            className="flex cursor-pointer items-center justify-center rounded-md border border-border bg-surface px-3 py-2 text-center text-sm font-medium text-muted has-checked:border-brand has-checked:bg-brand/5 has-checked:text-brand-strong has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand"
          >
            <input
              type="radio"
              name="kind"
              value={kind}
              checked={value === kind}
              onChange={() => onChange(kind)}
              className="sr-only"
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export const isLoginKind = (value: unknown): value is AccountKind =>
  brand.loginKinds.some(({ kind }) => kind === value);

export const kindLabel = (kind: AccountKind) =>
  brand.loginKinds.find((entry) => entry.kind === kind)?.label ?? kind;
