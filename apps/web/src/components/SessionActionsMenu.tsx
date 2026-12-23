import type { ComponentProps } from "react";
import { SessionMenu, SessionNavigationActions } from "@/design-system/product/SessionMenu";
import { mutateTask, useTaskMutations, getRenameDraft, clearRenameDraft } from "../task-mutations";

function useSessionCommands(id: string) {
  return {
    pending: useTaskMutations().get(id)?.pending,
    commit: mutateTask,
    draft: getRenameDraft(id),
    discardDraft: () => clearRenameDraft(id),
  };
}

export function SessionActionsMenu(props: Omit<ComponentProps<typeof SessionMenu>, keyof ReturnType<typeof useSessionCommands> | "navigation">) {
  const commands = useSessionCommands(props.task.taskId);
  return <SessionMenu {...props} {...commands} />;
}

export function NavigationActions(props: Pick<ComponentProps<typeof SessionNavigationActions>, "task" | "qualifier" | "children" | "onArchiveCurrent">) {
  const commands = useSessionCommands(props.task.taskId);
  return <SessionNavigationActions {...props} {...commands} />;
}
