"use client";

import { UserIcon } from "@phosphor-icons/react";
import { useState } from "react";

/**
 * The approved picture of the signed-in profile, or a plain stand-in when
 * there is none. The picture is private: it comes from this site's /api with
 * the visitor's session, never from a public address.
 */
export function ProfilePicture({ size, expected }: { size: number; expected: boolean }) {
  const [missing, setMissing] = useState(!expected);
  return missing ? (
    <div
      style={{ width: size, height: size }}
      className="flex shrink-0 items-center justify-center rounded-lg border border-border bg-background text-muted"
    >
      <UserIcon size={Math.round(size * 0.45)} aria-hidden />
      <span className="sr-only">No profile picture</span>
    </div>
  ) : (
    // A private, per-person image: the image optimizer must not cache it.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/api/identity/picture/image"
      alt="Your profile picture"
      width={size}
      height={size}
      onError={() => setMissing(true)}
      // The picture can fail before the page becomes interactive, and then
      // the error above is never heard: look at how it ended up instead.
      ref={(image) => {
        if (image?.complete && image.naturalWidth === 0) setMissing(true);
      }}
      style={{ width: size, height: size }}
      className="shrink-0 rounded-lg border border-border bg-background object-cover"
    />
  );
}
