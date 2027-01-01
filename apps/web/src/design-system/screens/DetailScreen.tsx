import type { ComponentProps, ReactNode } from "react";
import { Page, PageBody } from "@/shared/ui/patterns/Page";

// Secondary navigation is supplied by the domain. The detail has a single
// scrolling body with a persistent header and an optional restoration ref.
export function DetailScreen({ header, viewportProps, children }: {
  header: ReactNode; children: ReactNode;
  viewportProps?: ComponentProps<typeof PageBody>["viewportProps"];
}) {
  return <Page width="detail">
    {header}
    <PageBody viewportProps={viewportProps}>{children}</PageBody>
  </Page>;
}
