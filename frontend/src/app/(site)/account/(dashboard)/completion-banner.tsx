import { ArrowRightIcon, CheckCircleIcon, WarningCircleIcon } from "@phosphor-icons/react/ssr";
import Link from "next/link";
import type { DashboardNeed } from "@/lib/dashboard-types";
import { loadAccount } from "./data";

type Step = { label: string; href: string; done: boolean };

/**
 * The three things ordering a test waits for, finished or not, in the order a
 * new account does them. Classic sends a new account through each before it
 * shows the dashboard; here the dashboard opens at once and this asks for them.
 */
export function completionSteps(needs: DashboardNeed[]): Step[] {
  return [
    {
      label: "Activate your account",
      href: "/account/activate",
      done: !needs.includes("activation"),
    },
    {
      label: needs.includes("mhq-expired")
        ? "Renew your Medical History Questionnaire"
        : "Complete the Medical History Questionnaire",
      href: "/account/questionnaire",
      done: !needs.includes("mhq") && !needs.includes("mhq-expired"),
    },
    {
      label: "Upload a government photo ID",
      href: "/account/government-id",
      done: !needs.includes("government-id"),
    },
  ];
}

/**
 * Under the profile band, on every page of the dashboard, while the account
 * is not complete. It names what is left, links to each, and says that only
 * ordering waits; it cannot be closed, but it is one slim box and goes away
 * once the last step is done.
 */
export async function CompletionBanner() {
  const { view } = await loadAccount();
  if (!view) return null;
  const steps = completionSteps(view.needs);
  const left = steps.filter((step) => !step.done).length;
  if (left === 0) return null;
  return (
    <section
      aria-labelledby="completion-title"
      className="mb-10 flex gap-3 rounded-lg border border-warning-border bg-warning-surface px-4 py-3.5 sm:px-5"
    >
      <WarningCircleIcon size={22} weight="fill" aria-hidden className="mt-0.5 shrink-0 text-warning" />
      <div className="min-w-0 text-sm">
        <h2 id="completion-title" className="font-semibold">
          Complete your account to order a test
        </h2>
        <p className="mt-0.5 text-muted">
          {left === 1 ? "One step is" : `${left} steps are`} left. Everything else on your
          account is ready to use.
        </p>
        <ol className="mt-2.5 flex flex-wrap gap-x-6 gap-y-2">
          {steps.map((step) =>
            step.done ? (
              <li key={step.href} className="flex items-center gap-1.5 text-muted">
                <CheckCircleIcon size={16} weight="fill" aria-hidden className="text-emerald-700" />
                <span>
                  <span className="sr-only">Done: </span>
                  {step.label}
                </span>
              </li>
            ) : (
              <li key={step.href}>
                <Link
                  href={step.href}
                  className="group font-medium underline decoration-warning/40 underline-offset-4 hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                >
                  {step.label}
                  {/* Inline, so it stays after the last word when the label wraps. */}
                  <ArrowRightIcon
                    size={14}
                    weight="bold"
                    aria-hidden
                    className="ml-1.5 inline-block align-[-0.125em] transition-transform group-hover:translate-x-0.5"
                  />
                </Link>
              </li>
            ),
          )}
        </ol>
      </div>
    </section>
  );
}
