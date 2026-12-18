"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * A preview of a file the visitor chose, from the browser's own copy of it:
 * nothing is sent anywhere. Returns the address to show and the function
 * that sets (or clears) the file.
 */
export function useFilePreview() {
  const [preview, setPreview] = useState<string | null>(null);
  const current = useRef<string | null>(null);

  const show = useCallback((file: File | null) => {
    if (current.current) URL.revokeObjectURL(current.current);
    current.current = file ? URL.createObjectURL(file) : null;
    setPreview(current.current);
  }, []);

  // The browser keeps the copy until it is released.
  useEffect(
    () => () => {
      if (current.current) URL.revokeObjectURL(current.current);
    },
    [],
  );

  return [preview, show] as const;
}
