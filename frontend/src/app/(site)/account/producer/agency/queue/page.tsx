import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { labTime } from "@/lib/dashboard-types";
import { fedexTracking, type QueuedOrder } from "@/lib/producer-types";
import { backendGet } from "@/lib/server-api";
import {
  cell,
  DataTable,
  Empty,
  NotAnAgency,
  PageSkeleton,
  ProducerPage,
  PRODUCER_HOME,
  requireProducer,
  textLink,
  Unavailable,
} from "../../frame";

export const metadata: Metadata = { title: "Results in Queue", robots: { index: false } };

const STATE_TEXT: Record<QueuedOrder["state"], string> = {
  "in-testing": "In Testing Run",
  collected: "Samples Collected",
  scanned: "QR Code Scanned",
  pending: "Pending",
};

// Classic agentqlist.asp: orders of the agency's talents that have no results yet.
async function Queue() {
  await requireProducer(`${PRODUCER_HOME}/agency/queue`);
  const view = await backendGet<{ orders: QueuedOrder[] }>("/producer/agency/queue").catch(
    () => "failed" as const,
  );
  if (view === "failed") {
    return (
      <Unavailable>
        The queue is not available right now. Please try again in a few minutes.
      </Unavailable>
    );
  }
  if (!view) return <NotAnAgency />;
  if (view.orders.length === 0) {
    return <Empty>None of your talents has an order waiting for results.</Empty>;
  }
  return (
    <DataTable
      caption="Orders of your talents that are waiting for results"
      head={["Talent", "Order", "Ordered", "Facility", "Status"]}
    >
      {view.orders.map((order) => {
        const when =
          order.state === "scanned" && order.scannedAt ? ` ${labTime(order.scannedAt)} EST` : "";
        return (
          <tr key={order.orderId}>
            <td className={cell}>
              <Link href={`${PRODUCER_HOME}/talents/${order.talentId}`} className={textLink}>
                {order.firstName} {order.lastName}
              </Link>
              {order.stageNames.length ? (
                <span className="block text-muted">{order.stageNames.join(", ")}</span>
              ) : null}
            </td>
            <td className={`${cell} whitespace-nowrap font-medium tabular-nums`}>
              CT-{order.orderId}
            </td>
            <td className={`${cell} whitespace-nowrap`}>
              {order.createdAt ? `${labTime(order.createdAt)} EST` : ""}
            </td>
            <td className={cell}>{order.facility}</td>
            <td className={cell}>
              {order.state === "scanned" && order.trackingNumber ? (
                <a
                  href={fedexTracking(order.trackingNumber)}
                  target="_blank"
                  rel="noreferrer"
                  title="Track on FedEx.com"
                  className="underline hover:text-brand"
                >
                  {STATE_TEXT.scanned}
                  {when}
                </a>
              ) : (
                `${STATE_TEXT[order.state]}${when}`
              )}
            </td>
          </tr>
        );
      })}
    </DataTable>
  );
}

export default function AgencyQueuePage() {
  return (
    <ProducerPage title="Results in Queue">
      <Suspense fallback={<PageSkeleton />}>
        <Queue />
      </Suspense>
    </ProducerPage>
  );
}
