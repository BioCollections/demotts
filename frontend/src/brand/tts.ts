import type { Brand } from "./types";

// Classic nav items whose pages are not rebuilt yet are left out until they
// exist: News, Testimonials, Purchase Testing Credits, Authenticate.
// Login was a menu (Talent, Producer/Agent, Crew Member, Associated Draw
// Facility); it is one link until those sign-in pages exist.
export const tts: Brand = {
  id: "tts",
  name: "Talent Testing Service",
  shortName: "TTS",
  legalName: "Talent Testing Service, Inc.",
  domain: "talenttestingservice.com",
  email: "info@talenttestingservice.com",
  social: {
    facebook: "https://www.facebook.com/TalentTestingService",
    twitter: "https://twitter.com/talenttesting",
  },
  logo: { src: "/brands/tts/logo.png", width: 500, height: 110 },
  favicon: "/brands/tts/favicon.ico",
  loginKinds: [
    { kind: "talent", label: "Talent" },
    { kind: "producer", label: "Producer/Agent" },
    { kind: "facility", label: "Associated Draw Facility" },
  ],
  nav: [
    { label: "Home", href: "/" },
    { label: "Login", href: "/login" },
    { label: "Sign Up", href: "/signup" },
    { label: "Locations", href: "/locations" },
    {
      label: "Information",
      children: [
        { label: "FAQ", href: "/faq" },
        { label: "How To Videos", href: "/how-to-videos" },
        {
          label: "Results Availability Schedule",
          href: "/results-availability-schedule",
        },
        { label: "Service Comparison Chart", href: "/service-comparison" },
        { label: "Test & Prices", href: "/tests-and-prices" },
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
