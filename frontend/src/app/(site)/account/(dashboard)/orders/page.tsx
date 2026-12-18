import type { Metadata } from "next";
import { Suspense } from "react";
import type { Order } from "@/lib/order-types";
import { backendGet } from "@/lib/server-api";
import { DashboardSkeleton, DashboardUnavailable, OrderList } from "../../dashboard";
import { requireTalent } from "../data";

export const metadata: Metadata = { title: "Your Orders", robots: { index: false } };

// One order opens on /account/orders/<id>, which is outside this layout: it
// is also the confirmation shown right after ordering.
async function Orders() {
  const view = await requireTalent("/account/orders");
  if (!view) return <DashboardUnavailable />;
  const orders = await backendGet<Order[]>("/order/history").catch(() => null);
  return <OrderList orders={orders} />;
}

export default function OrdersPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <Orders />
    </Suspense>
  );
}
