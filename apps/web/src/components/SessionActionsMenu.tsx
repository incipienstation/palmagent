import { GitPullRequest } from "lucide-react";
import { DropdownMenuItem } from "@/shared/ui/dropdown-menu";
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

export function NavigationActions({ showPullRequests, ...props }: Pick<ComponentProps<typeof SessionNavigationActions>,
  "task" | "subject" | "children" | "onArchiveCurrent"> & { showPullRequests?: boolean }) {
  const commands = useSessionCommands(props.task.taskId);
  const prs = showPullRequests && props.task.prs;
  return <SessionNavigationActions {...props} {...commands}>
    {prs && prs.length ? <>
      {props.children}
      {prs.map(pr => <DropdownMenuItem key={pr.url} asChild>
        <a href={pr.url} target="_blank" rel="noreferrer"><GitPullRequest />{prs.length > 1 ? pr.repo : "PR "}#{pr.number}</a>
      </DropdownMenuItem>)}
    </> : props.children}
  </SessionNavigationActions>;
}
