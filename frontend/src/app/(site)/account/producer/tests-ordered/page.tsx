import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { shortDate } from "@/lib/dashboard-types";
import { fedexTracking, type OrderedTest } from "@/lib/producer-types";
import { backendGet } from "@/lib/server-api";
import {
  cell,
  DataTable,
  Empty,
  PageSkeleton,
  ProducerPage,
  PRODUCER_HOME,
  requireProducer,
  textLink,
  Unavailable,
} from "../frame";

export const metadata: Metadata = { title: "Tests Ordered", robots: { index: false } };

// Classic testingpurchases.asp: the orders this producer placed and paid for
// on a talent's behalf.
async function TestsOrdered() {
  await requireProducer(`${PRODUCER_HOME}/tests-ordered`);
  const view = await backendGet<{ orders: OrderedTest[] }>("/producer/tests-ordered").catch(
    () => null,
  );
  if (!view) {
    return (
      <Unavailable>
        Your orders are not available right now. Please try again in a few minutes.
      </Unavailable>
    );
  }
  if (view.orders.length === 0) {
    return <Empty>You have not ordered a test for a talent.</Empty>;
  }
  return (
    <DataTable
      caption="Tests you ordered for talents"
      head={["Order", "Talent", "Draw date", "Facility", "Tests", "Payment", "Status"]}
    >
      {view.orders.map((order) => (
        <tr key={order.orderId}>
          <td className={`${cell} whitespace-nowrap`}>
            <span className="font-medium tabular-nums">CT-{order.orderId}</span>
            {order.orderedOn ? (
              <span className="block text-muted">{shortDate(order.orderedOn)}</span>
            ) : null}
          </td>
          <td className={cell}>
            <Link href={`${PRODUCER_HOME}/talents/${order.talentId}`} className={textLink}>
              {order.firstName} {order.lastName}
            </Link>
            <span className="block text-muted tabular-nums">ID {order.talentId}</span>
          </td>
          <td className={`${cell} whitespace-nowrap`}>
            {order.drawDate ? shortDate(order.drawDate) : "Not set"}
          </td>
          <td className={cell}>
            {order.facility}
            {order.shippingMethod ? (
              <span className="block text-muted">{order.shippingMethod}</span>
            ) : null}
            {order.trackingNumber ? (
              <a
                href={fedexTracking(order.trackingNumber)}
                target="_blank"
                rel="noreferrer"
                className="block underline hover:text-brand"
              >
                Track {order.trackingNumber}
              </a>
            ) : null}
          </td>
          <td className={cell}>{order.tests.join(", ")}</td>
          <td className={cell}>
            {order.paymentMethod}
            {order.transactionId ? (
              <span className="block text-muted tabular-nums">{order.transactionId}</span>
            ) : null}
          </td>
          <td className={cell}>{order.status}</td>
        </tr>
      ))}
    </DataTable>
  );
}

export default function TestsOrderedPage() {
  return (
    <ProducerPage title="Tests Ordered">
      <Suspense fallback={<PageSkeleton />}>
        <TestsOrdered />
      </Suspense>
    </ProducerPage>
  );
}
