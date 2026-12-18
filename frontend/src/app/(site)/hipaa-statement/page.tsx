import type { Metadata } from "next";
import { ContentPage } from "@/components/content-page";
import { HipaaStatement } from "@/components/hipaa-statement";

export const metadata: Metadata = { title: "HIPAA Statement" };

export default function HipaaStatementPage() {
  return (
    <ContentPage title="HIPAA Statement">
      <HipaaStatement language="en" />
    </ContentPage>
  );
}
