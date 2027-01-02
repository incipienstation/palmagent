import { memo } from "react";
import { AppBar } from "@/components/AppShell";
import { TaskCollection } from "@/components/TaskCollection";
import { TaskGroupingControl } from "@/design-system/product/TaskFilters";
import type { Inbox } from "@/hooks/useInbox";
import { goBackTo } from "@/router";
import { sessionSearchScope } from "@/session-search";
import { useTaskGrouping } from "../model/useTaskGrouping";

export const InboxView = memo(function InboxView({ inbox, sessionSearch }: { inbox: Inbox; sessionSearch?: boolean }) {
  const [grouping, setGrouping] = useTaskGrouping("mobile");
  return <TaskCollection inbox={inbox} grouping={grouping} scopeKey={sessionSearch ? sessionSearchScope : "all"}
    header={(filters, notice) => (
      <AppBar title={sessionSearch ? "All tasks" : "Tasks"} back={sessionSearch} onBack={() => goBackTo("/")}
        conn={inbox.conn} notice={notice}>
        {!sessionSearch && <TaskGroupingControl variant="inline" value={grouping} onChange={setGrouping} />}
        {filters}
      </AppBar>
    )} />;
});
