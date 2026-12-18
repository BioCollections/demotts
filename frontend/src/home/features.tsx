import {
  DevicesIcon,
  MapPinIcon,
  SealCheckIcon,
  TimerIcon,
  UsersThreeIcon,
} from "@phosphor-icons/react/ssr";
import Link from "next/link";
import type { ReactNode } from "react";
import { brand } from "@/brand";

type Feature = { icon: ReactNode; title: string; body: ReactNode };

const linkClass = "font-medium text-brand underline underline-offset-2 hover:text-brand-strong";
const iconProps = { size: 28, "aria-hidden": true } as const;

const features: Feature[] = [
  {
    icon: <TimerIcon {...iconProps} />,
    title: "Blazing Fast Turnaround Times",
    body: (
      <>
        <p>Same day results at Miami office, if you test before noon.</p>
        <p>9:00 am next day results for our LA, and LV tests.</p>
        <p>
          See the{" "}
          <Link href="/results-availability-schedule" className={linkClass}>
            complete results availability
          </Link>
          .
        </p>
      </>
    ),
  },
  {
    icon: <DevicesIcon {...iconProps} />,
    title: "Enhanced Access To Results",
    body: (
      <>
        <p>Accessible from any web-enabled device.</p>
        <p>Online Dashboard results accessibility.</p>
      </>
    ),
  },
  {
    icon: <MapPinIcon {...iconProps} />,
    title: "Convenient Draw locations",
    body: (
      <>
        <p>Over 400+ Draw sites across the US, Canada and Mexico.</p>
        <p>
          <Link href="/locations" className={linkClass}>
            Find a location near you
          </Link>
          .
        </p>
      </>
    ),
  },
  ...(brand.id === "tts"
    ? [
        {
          icon: <UsersThreeIcon {...iconProps} />,
          title: "Free Access To Talents & Producers/Agents",
          body: (
            <>
              <p>
                Online dashboards are free and customizable for talents and
                producers/agents.
              </p>
              <p><Link href="/signup" className={linkClass}>Create a Talent account</Link> to get your own.</p>
              <p>
                As Producer/Agent{" "}
                <Link href="/contact" className={linkClass}>
                  contact us
                </Link>{" "}
                to request your own!
              </p>
            </>
          ),
        },
      ]
    : []),
  {
    icon: <SealCheckIcon {...iconProps} />,
    title: "Authentication Verification Technology",
    body: (
      <p>
        No fake tests: We have implemented encrypted technology to verify the
        authenticity of results.
      </p>
    ),
  },
];

export function Features() {
  // With an odd number of features the first one spans both columns, so the grid has no empty cell.
  const odd = features.length % 2 === 1;
  return (
    <section aria-labelledby="features-heading" className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 md:py-20">
      <h2 id="features-heading" className="sr-only">
        Why test with {brand.name}
      </h2>
      <ul className="grid grid-cols-1 gap-x-12 gap-y-10 md:grid-cols-2">
        {features.map((feature, index) => (
          <li
            key={feature.title}
            className={`flex gap-4 border-t border-border pt-6 ${odd && index === 0 ? "md:col-span-2" : ""}`}
          >
            <span className="mt-0.5 shrink-0 text-brand">{feature.icon}</span>
            <div>
              <h3 className="text-lg font-semibold tracking-tight">{feature.title}</h3>
              <div className="mt-2 max-w-[65ch] space-y-1 text-muted">{feature.body}</div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
