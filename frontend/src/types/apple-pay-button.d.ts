import type { DetailedHTMLProps, HTMLAttributes } from "react";

// Apple's own button element, defined by apple-pay-sdk.js (see src/lib/payments.ts).
declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "apple-pay-button": DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & {
        buttonstyle?: "black" | "white" | "white-outline";
        type?: "plain" | "buy" | "pay" | "check-out" | "order";
        locale?: string;
      };
    }
  }
}
