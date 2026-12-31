import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, Download } from "lucide-react";
import { Button, IconButton } from "@/components/ui/button";
import { Feedback } from "./Feedback";

// A compact toolbar has no room for an error alongside its icons. Keep feedback
// in the same reading flow without resizing the controls or stealing focus.
const FeedbackTarget = createContext<HTMLElement | null>(null);

export function ActionFeedbackArea({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  return <FeedbackTarget.Provider value={target}>
    {children}
    <div ref={setTarget} className="shrink-0 empty:hidden" />
  </FeedbackTarget.Provider>;
}

type Action = {
  label: string;
  size?: "sm" | "default" | "icon-sm" | "icon-lg";
  failure: string | ((error: unknown) => string);
  pendingLabel?: string;
  success: string;
  run: (signal: AbortSignal) => void | Promise<void>;
  kind: "copy" | "download";
  value?: string;
};

function TransferAction({ label, size = "default", failure, pendingLabel, success, run, kind, value }: Action) {
  const target = useContext(FeedbackTarget);
  const active = useRef<AbortController | null>(null);
  // Streaming text can change while the clipboard request is in flight. Keep
  // the button mounted and only report the outcome for the text submitted.
  const [result, setResult] = useState<{ value?: string; state: "pending" | "done" | { error: string } }>();
  const state = result?.value === value ? result?.state : undefined;
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (state !== "done") return;
    const timer = setTimeout(() => setResult(undefined), 2000);
    return () => clearTimeout(timer);
  }, [state, result]);

  async function execute() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setResult({ value, state: "pending" });
    try {
      await run(controller.signal);
      if (!controller.signal.aborted) setResult({ value, state: "done" });
    } catch (error) {
      if (!controller.signal.aborted) setResult({ value, state: { error: typeof failure === "function" ? failure(error) : failure } });
    } finally {
      active.current = null;
    }
  }

  const copy = kind === "copy";
  const Icon = state === "done" ? Check : copy ? Copy : Download;
  const name = state === "pending" && pendingLabel ? pendingLabel : state === "done" && copy ? success : label;
  const feedback = typeof state === "object" && (copy
    ? <p role="status" className="px-3 py-2 text-sm wrap-anywhere">{state.error}</p>
    : <Feedback state="error">{state.error}</Feedback>);

  const action = { title: name, onClick: execute, pending: state === "pending" };
  return <>
    {size === "icon-sm" || size === "icon-lg"
      ? <IconButton {...action} aria-label={name} size={size === "icon-sm" ? "sm" : "lg"}><Icon /></IconButton>
      : <Button {...action} type="button" variant={copy ? "outline" : "default"} size={size}>
        <Icon data-icon="inline-start" />{name}
      </Button>}
    <span className="sr-only" role="status">{state === "done" && success}</span>
    {feedback && (target ? createPortal(feedback, target) : feedback)}
  </>;
}

export function CopyButton({ value, copiedLabel = "Copied", failure = "Couldn’t copy. Select the text to copy it manually.", ...props }:
  Pick<Action, "label" | "size"> & { value: string; copiedLabel?: string; failure?: string }) {
  return <TransferAction value={value} kind="copy" {...props} failure={failure} success={copiedLabel}
    run={() => navigator.clipboard.writeText(value)} />;
}

export function DownloadButton({ download, failure = "Could not download this file. Please try again.", ...props }:
  Pick<Action, "label" | "size" | "pendingLabel"> & { download: Action["run"]; failure?: Action["failure"] }) {
  return <TransferAction kind="download" {...props} failure={failure} success="Download started" run={download} />;
}
