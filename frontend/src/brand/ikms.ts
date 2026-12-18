import type { Brand } from "./types";

// Classic nav items whose pages are not rebuilt yet are left out until they
// exist: Sign Up, News, Testimonials, Authenticate.
export const ikms: Brand = {
  id: "ikms",
  name: "iKnowMyStatus",
  shortName: "IKMS",
  legalName: "I Know My Status",
  domain: "iknowmystatus.com",
  email: "info@iknowmystatus.com",
  social: {
    facebook: "https://www.facebook.com/iknowmystatus",
    twitter: "https://twitter.com/iknowmystatus",
  },
  logo: { src: "/brands/ikms/logo.png", width: 205, height: 102 },
  favicon: "/brands/ikms/favicon.ico",
  // An iKnowMyStatus customer is the same account record as a TTS talent.
  loginKinds: [{ kind: "talent", label: "Customer" }],
  nav: [
    { label: "Home", href: "/" },
    { label: "Login", href: "/login" },
    { label: "Locations", href: "/locations" },
    {
      label: "Information",
      children: [
        {
          label: "Results Availability Schedule",
          href: "/results-availability-schedule",
        },
        { label: "Test & Prices", href: "/tests-and-prices" },
        { label: "FAQ", href: "/faq" },
        { label: "How To Videos", href: "/how-to-videos" },
        { label: "Refund Policy", href: "/refund-policy" },
        {
          label: "Delayed & Positive Results Policy",
          href: "/delayed-and-positive-results-policy",
        },
      ],
    },
    { label: "Contact Us", href: "/contact" },
  ],
};
