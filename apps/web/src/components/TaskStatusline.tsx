import type { ComponentProps } from "react";
import type { TaskState } from "@palmagent/shared";
import { ContextIndicator } from "@/design-system/product/ContextIndicator";
import { useTaskAccountLimits } from "../hooks/useTaskAccountLimits";

type Props = Pick<ComponentProps<typeof ContextIndicator>, "triggerRef" | "compactionLabel" | "compactReason" | "onCompact">;

export function TaskStatusline({ task, ...props }: Props & { task: TaskState }) {
  const limits = useTaskAccountLimits(task.taskId);
  return <ContextIndicator task={task} {...limits} {...props} />;
}
