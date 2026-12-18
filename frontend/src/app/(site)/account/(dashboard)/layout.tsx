import { Suspense, type ReactNode } from "react";
import { AccountHeader, AccountHeaderSkeleton } from "./account-header";
import { CompletionBanner } from "./completion-banner";

/**
 * What the pages of the talent's (IKMS: customer's) dashboard share: the
 * profile band with its submenu on top, the account completion banner while
 * something ordering needs is missing, then the page. The band is not
 * rendered again when moving between those pages, so the picture stays put.
 */
export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <Suspense fallback={<AccountHeaderSkeleton />}>
        <AccountHeader />
      </Suspense>
      <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 md:py-14">
        <Suspense fallback={null}>
          <CompletionBanner />
        </Suspense>
        {children}
      </div>
    </>
  );
}
