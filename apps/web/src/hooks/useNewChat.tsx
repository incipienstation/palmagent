import { usePinkyLanguage } from "../pinky-language";
import { isPinkyReminderCommand, parsePinkyReminderCommand } from "../pinky-reminder-command";
import { selectedBrain } from "../pinky-preference";
import { pinkyDevice } from "../push";
import { PINKY_WORKSPACE_ID, taskAccount } from "@palmagent/shared";
import { TaskAccountPicker } from "../components/TaskAccountPicker";
import { useTaskAccounts } from "./useTaskAccounts";
import { Pending } from "@/components/ui/spinner";
import { sameAttachments } from "../images";
import { gameDelivery } from "../games/play-events";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import type { AgentKind, InputAttachment, PendingMessage, Permission, TaskState } from "@palmagent/shared";
import { Folder, GitBranch, Plus } from "lucide-react";
import { ApiError, DEFAULT_OPTION, DEFAULT_PERMISSION } from "../api";
import { SubmissionCheckpointError, checkpointNewChatSubmission, useNewChatSubmission, type NewChatSubmission as Submission } from "../new-chat-state";
import { peekActionState, useActionState } from "../action-state";
import { cacheSession } from "../query-lifecycle";
import { beginTaskAction, useTaskActivity } from "../task-activity";
import { stopTaskTurn } from "../task-stop";
import { useRepoMutations } from "../repo-mutations";
import { modelSelection, useAgentCatalog } from "../model-catalog";
import { navigate } from "../router";
import { SpaceSelectOptions } from "../components/SpaceSelectOptions";
import { newTaskPath } from "../space-context";
import { useUpdateState } from "../update-state";
import { clearDraft, readDraft, useDraft, usePersistedMapEntry, usePersistedString } from "./useDraft";
import { useRepos } from "./useRepos";
import { useDispatchOperations } from "./remote-operations";
import { useImageAttachments } from "../components/Attachments";
import { Composer } from "../components/Composer";
import { useSkillDraft } from "../components/SkillPicker";
import { selectablePermission } from "../components/AgentSettings";
import { RepoPicker } from "../components/RepoPicker";
import type { DeliveryControls } from "../components/MessageDelivery";
import { Button } from "../components/ui/button";
import { Drawer, DrawerContent, DrawerFooter, DrawerHeader, DrawerTitle, DrawerDescription } from "../components/ui/drawer";
import { Alert } from "../components/ui/alert";
import { Badge } from "../components/ui/badge";
import { FieldDescription } from "../components/ui/field";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { SettingsSwitchRow } from "../components/SettingsLayout";

function skillDraftKey(repoId: string, agent: AgentKind, accountId?: string, scope = "dispatch") {
  const key = `draft:${scope}-skills:${repoId}:${agent}`;
  return accountId && accountId !== "local-" + agent ? key + ":" + accountId : key;
}

/** Creation is a phase of the conversation, with a retryable first message. */
export function useNewChat(enabled: boolean, onCreated?: (task: TaskState) => void, initialRepoId?: string, pinkyRoom = false) {
  const operations = useDispatchOperations();
  const mounted = useRef(false);
  useLayoutEffect(() => { mounted.current = enabled; return () => { mounted.current = false; }; }, [enabled]);
  const { repos: registered, loaded, loading: reposLoading, refreshing, error: reposError, refresh } = useRepos();
  const mutations = useRepoMutations();
  const repos = useMemo(() => [...registered.values()].filter(repo => !mutations.removed.has(repo.id)), [registered, mutations.removed]);
  const initialized = useRef(false);
  const routeRepo = useRef(initialRepoId);
  const [lastRepoId, saveRepoId] = usePersistedString<string>("pref:dispatch-repo", "");
  const [chosenRepoId, setRepoId] = useState(initialRepoId ?? lastRepoId);
  const [submission, setSubmission] = useNewChatSubmission(pinkyRoom);
  // A pending first message keeps its original drafts and retry identity across navigation.
  const pinky = pinkyRoom;
  const language = usePinkyLanguage();
  const ko = pinky && language === "ko";
  const repoId = pinky ? PINKY_WORKSPACE_ID : chosenRepoId;
  const draftRepoId = submission?.request.repoId ?? repoId;
  const scope = pinky ? "pinky" : "dispatch";
  const imageScope = pinky ? "pinky" : "new";
  const promptKey = `draft:${scope}-prompt:${draftRepoId || "unassigned"}`;
  const imagesKey = `images:#/${imageScope}:${draftRepoId || "unassigned"}`;
  const [preferredAgent, setAgent] = usePersistedString<AgentKind>("pref:dispatch-agent", "claude");
  const agent = submission?.request.agent ?? preferredAgent;
  const accounts = useTaskAccounts(enabled);
  const [choice, setChoice] = useDraft(`draft:dispatch-account:${draftRepoId}`);
  const selectedId = submission?.request.accountId ?? (choice || undefined);
  const account = accounts.data && taskAccount(accounts.data, agent, repoId, selectedId);
  const [savedPermission, setPermission] = usePersistedMapEntry<Permission>("pref:dispatch-permission", agent, DEFAULT_PERMISSION[agent]);
  const permission = selectablePermission(agent, savedPermission);
  const [savedModel, saveModel] = usePersistedMapEntry<string>("pref:dispatch-model", agent, DEFAULT_OPTION);
  const [savedEffort, setEffort] = usePersistedMapEntry<string>("pref:dispatch-effort", agent, DEFAULT_OPTION);
  const catalog = useAgentCatalog(agent, undefined, enabled && !!account, account?.id);
  const { model, effort, setModel } = modelSelection(catalog, savedModel, savedEffort, saveModel, setEffort);
  const [isolate, setIsolate] = usePersistedMapEntry<boolean>("pref:dispatch-isolate", repoId, false);
  const [legacyPrompt, setLegacyPrompt] = useDraft("draft:dispatch-prompt");
  const [legacyImages, setLegacyImages] = useActionState<InputAttachment[]>("images:#/new", []);
  const [prompt, setPrompt] = useDraft(promptKey);
  const [skills, setSkills] = useSkillDraft(skillDraftKey(draftRepoId, agent, account?.id, scope));
  const [pickerOpen, setPickerOpen] = useUpdateState("dispatch:picker", false);
  const [error, setError] = useState("");
  const att = useImageAttachments(setError, imagesKey);
  function restoreDraft(textKey: string, imageKey: string) {
    const text = peekActionState<string>(textKey) ?? readDraft(textKey);
    const images = peekActionState<InputAttachment[]>(imageKey);
    if (!text && !images?.length) return false;
    if (text) setPrompt(text);
    if (images?.length) att.setImages(images);
    clearDraft(textKey, imageKey);
    return true;
  }
  const checkedPinkyDrafts = useRef(false);
  useEffect(() => {
    if (!enabled || !pinkyRoom || submission || !loaded || checkedPinkyDrafts.current) return;
    checkedPinkyDrafts.current = true;
    if (prompt || att.images.length) return;
    // Restore one pre-global draft per visit. Keep any others until their turn.
    for (const id of new Set([lastRepoId || "unassigned", ...registered.keys()])) {
      if (restoreDraft("draft:pinky-prompt:" + id, "images:#/pinky:" + id)) break;
    }
  }, [enabled, pinkyRoom, submission, loaded, lastRepoId, registered, prompt, att.images]);
  const [conflictingSpace, setConflictingSpace] = useState<string>();
  const [spaceNotice, setSpaceNotice] = useActionState(`dispatch:space-notice:${draftRepoId}`, "");
  const changingRoute = useRef(false);
  const transfer = useRef<{ repoId: string; prompt: string; images: InputAttachment[]; notice: string } | undefined>(undefined);
  useLayoutEffect(() => {
    const pending = transfer.current;
    if (pending?.repoId === repoId) {
      transfer.current = undefined;
      setPrompt(pending.prompt); att.setImages(pending.images); setSkills([]); setSpaceNotice(pending.notice);
    }
    if (changingRoute.current) {
      changingRoute.current = false;
      if (!pinky) navigate(newTaskPath(repoId), { replace: true });
    }
  }, [repoId]);
  useEffect(() => {
    if (!enabled || pinky || !loaded || (repoId && !repos.some(repo => repo.id === repoId))) return;
    if (!submission && !prompt && !att.images.length && !skills.length) {
      // Preserve a pre-Spaces update checkpoint as one draft, including images.
      if (legacyPrompt || legacyImages.length) {
        setPrompt(legacyPrompt); att.setImages(legacyImages);
        setLegacyPrompt(""); setLegacyImages([]);
      } else if (repoId && !lastRepoId && repoId === initialRepoId) {
        // Opening New task from a conversation can assign the first Space
        // without going through the picker. Carry only the unassigned draft.
        restoreDraft("draft:dispatch-prompt:unassigned", "images:#/new:unassigned");
      }
    }
    if (repoId) saveRepoId(repoId);
  }, [enabled, loaded, repoId]);
  function selectSpace(value: string, replace = false, saved = false) {
    if (value === repoId) return;
    const hasDraft = !!prompt.trim() || !!att.images.length || !!skills.length;
    const targetPrompt = peekActionState<string>(`draft:${scope}-prompt:${value}`) ?? readDraft(`draft:${scope}-prompt:${value}`);
    const targetImages = peekActionState<InputAttachment[]>(`images:#/${imageScope}:${value}`);
    const targetAccountKey = `draft:dispatch-account:${value}`;
    const targetAccount = peekActionState<string>(targetAccountKey) ?? readDraft(targetAccountKey);
    const key = skillDraftKey(value, agent, accounts.data && taskAccount(accounts.data, agent, value, targetAccount || undefined)?.id, scope);
    const targetSkills = peekActionState<string>(key) ?? readDraft(key);
    if (hasDraft && !replace && !saved && (targetPrompt || targetImages?.length || targetSkills)) { setConflictingSpace(value); return; }
    if (hasDraft && !saved) {
      transfer.current = { repoId: value, prompt, images: att.images,
        notice: skills.length ? "Your Skills are saved with the previous Space. Choose Skills available in this Space before sending." : "" };
    }
    setConflictingSpace(undefined); changingRoute.current = true; setRepoId(value);
  }
  const [accepted, setAccepted] = useState<Submission | null>(null);
  const activity = useTaskActivity(scope);
  const busy = !!activity.kind;
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!busy) return;
    const timer = setTimeout(() => setSlow(true), 8000);
    return () => clearTimeout(timer);
  }, [busy]);
  const isGit = repos.find(repo => repo.id === repoId)?.vcs === "git";
  // Freeze the submitted payload until creation is resolved. Draft storage is
  // cleared only after success, so navigating away never discards the input.
  const locked = busy || !!submission;
  useEffect(() => {
    if (!enabled || pinky || !loaded || locked) return;
    if (!initialized.current || routeRepo.current !== initialRepoId) {
      initialized.current = true;
      routeRepo.current = initialRepoId;
      setRepoId(current => initialRepoId
        ? repos.some(repo => repo.id === initialRepoId) ? initialRepoId : ""
        : repos.some(repo => repo.id === current) ? current : repos.length === 1 ? repos[0].id : "");
    } else setRepoId(current => repos.some(repo => repo.id === current) ? current : "");
  }, [enabled, loaded, repos, initialRepoId, locked]);

  async function submit(saved?: Submission, checkOnly = false) {
    if (busy) return;
    setError("");
    if (!saved && !pinky && !repos.some(repo => repo.id === repoId)) { setError("Choose a Space first."); return; }
    const text = prompt.trim();
    if (!saved && ((!text && !skills.length && !att.images.length) || !account)) return;
    let reminder: import("@palmagent/shared").CreateTaskRequest["pinkyReminder"];
    if (pinky && !saved && isPinkyReminderCommand(text)) {
      if (skills.length || att.images.length) { setError(ko ? "리마인더를 예약하려면 첨부 파일과 스킬을 제거해 주세요." : "Remove attachments and skills to schedule this reminder."); return; }
      const parsed = parsePinkyReminderCommand(text, Date.now(), language);
      if ("error" in parsed) { setError(parsed.error); return; }
      reminder = { ...parsed, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
    }
    const next: Submission = saved ?? { draft: prompt, status: "sending", request: {
      clientRequestId: crypto.randomUUID(), repoId, agent, accountId: account?.id, prompt: text, authoredText: true, permission,
      ...(pinky ? { origin: "pinky", title: text.split("\n")[0].slice(0, 160) } as const : {}),
      ...(reminder ? { pinkyReminder: reminder } : {}),
      ...(skills.length ? { skills } : {}), ...(att.images.length ? { images: att.images } : {}),
      ...(model !== DEFAULT_OPTION ? { model } : {}), ...(effort !== DEFAULT_OPTION ? { effort } : {}),
      ...(isGit && isolate ? { isolate: true } : {}),
    } };
    const generation = cacheSession();
    let created: TaskState | undefined;
    const finish = beginTaskAction(scope, "dispatch", undefined, async () => {
      if (created) await stopTaskTurn(created.taskId, created.messageQueue?.runId);
      else setSubmission(current => current ? { ...current, stop: true } : current);
    }, "");
    if (!finish) return;
    setSubmission({ ...next, status: "sending", error: undefined });
    if (!checkOnly) gameDelivery({ id: next.request.clientRequestId, state: "sending" });
    try {
      // Always check the durable ID before retrying an uncertain request. A 404
      // can race the original POST; replaying the same ID remains idempotent.
      if (saved) {
        try { created = await operations.getTask((next.request.origin === "pinky" ? "p_" : "t_") + next.request.clientRequestId); }
        catch (cause) { if (!(cause instanceof ApiError && cause.status === 404)) throw cause; }
      }
      if (!created && checkOnly) {
        gameDelivery({ id: next.request.clientRequestId, state: "failed" });
        setSubmission(current => ({ ...next, stop: current?.stop ?? next.stop, status: "unknown", error: "Creation is not confirmed yet. Retry safely to reconnect or finish creating this conversation." }));
        return;
      }
      if (pinky && !saved) {
        const device = await pinkyDevice(selectedBrain());
        if (reminder) reminder.endpoint = device.endpoint;
        else next.request.pinkyDevice = device;
        setSubmission(current => ({ ...next, status: "sending", stop: current?.stop }));
      }
      await checkpointNewChatSubmission(pinky);
      if (generation !== cacheSession()) return;
      created ??= await operations.createTask(next.request);
      if (generation !== cacheSession()) return;
      if (saved && next.request.pinkyReminder) {
        created = await operations.schedulePinkyReminder(created.taskId, { ...next.request.pinkyReminder,
          clientMessageId: next.request.clientRequestId, text: next.request.prompt });
      }
      if (next.stop) await stopTaskTurn(created.taskId, created.messageQueue?.runId);
      gameDelivery({ id: next.request.clientRequestId, taskId: created.taskId, state: "sent" });
      setPrompt(current => current === next.draft ? "" : current);
      att.setImages(current => sameAttachments(current, next.request.images) ? [] : current);
      setSkills(current => JSON.stringify(current) === JSON.stringify(next.request.skills ?? []) ? [] : current);
      setChoice("");
      setSubmission(null);
      if (mounted.current) { setAccepted({ ...next, status: "sending", error: undefined }); onCreated?.(created); }
    } catch (cause) {
      if (generation !== cacheSession()) return;
      gameDelivery({ id: next.request.clientRequestId, state: "failed" });
      const rejected = (!saved || saved.status === "rejected") && (cause instanceof SubmissionCheckpointError || cause instanceof ApiError && cause.status >= 400 && cause.status < 500);
      setSubmission(current => ({ ...next, stop: current?.stop ?? next.stop, status: rejected ? "rejected" : "unknown",
        error: cause instanceof Error ? cause.message : String(cause) }));
    } finally { finish(); }
  }

  const preview = enabled ? submission ?? accepted : accepted;
  const message: PendingMessage | undefined = preview ? { id: preview.request.clientRequestId, version: 0, mode: "send",
    text: preview.request.prompt, authoredText: preview.request.authoredText, imageOnly: preview.request.imageOnly, images: preview.request.images, skills: preview.request.skills,
    status: preview.status, error: preview.error } : undefined;
  const delivery: DeliveryControls = { messages: message ? [message] : [], paused: false, disabled: busy, resumeDisabled: true,
    onDelete: () => {
      if (submission?.status !== "rejected") return;
      setPrompt(submission.draft); att.setImages(submission.request.images ?? []); setSkills(submission.request.skills ?? []);
      setSubmission(null);
    }, onResume: () => {},
    pendingHint: busy && slow ? (ko ? "대화 준비 중…" : "Preparing conversation…") : undefined,
    recovery: { retry: () => { if (submission) void submit(submission); }, check: () => { if (submission) void submit(submission, true); } } };
  const composer: ComponentProps<typeof Composer> = {
    commandActive: pinky && isPinkyReminderCommand(prompt),
    id: "dispatch-prompt", label: ko ? "메시지" : "Prompt", value: locked ? "" : prompt, onChange: setPrompt,
    placeholder: pinky ? (ko ? "Pinky에게 메시지 보내기…" : "Message Pinky…") : "Work with Palmagent", action: ko ? "보내기" : "Send now", onSend: () => void submit(), busy,
    sendDisabled: !account || !pinky && !repos.some(repo => repo.id === repoId),
    disabled: !!submission && !busy, attachments: locked ? { ...att, images: [] } : att,
    skills: locked ? [] : skills, onSkillsChange: setSkills, target: repoId && account ? { repoId, accountId: account.id } : undefined,
    onStop: busy ? () => { setSubmission(current => current ? { ...current, stop: true } : current); void stopTaskTurn(scope); } : undefined, stopping: !!activity.stopping,
    description: ko ? "이 코딩 에이전트에 저장됩니다." : "Saved for this coding tool.", defaultModelLabel: ko ? "모델" : "Model",
    settings: { agent, catalog, model,
      onModelChange: setModel,
      effort, onEffortChange: setEffort, permission, onPermissionChange: setPermission,
      children: isGit && <SettingsSwitchRow label="Isolated worktree" id="dispatch-isolation" aria-describedby="dispatch-isolation-description"
        disabled={locked} checked={isolate} onCheckedChange={setIsolate}>
        <FieldDescription id="dispatch-isolation-description">Run in a separate branch and worktree.</FieldDescription>
      </SettingsSwitchRow> },
  };
  const workspace = <div className="flex min-h-11 max-w-full min-w-0 items-center gap-2">
    {!pinky && <Select value={submission?.request.repoId ?? repoId} disabled={locked || !loaded || att.preparing} onValueChange={value => {
      if (value === "__add__") { setPickerOpen(true); return; }
      selectSpace(value);
    }}>
      <SelectTrigger aria-label="Space" aria-description={isGit && isolate ? "Isolated worktree" : undefined}
        className="min-h-11 w-auto min-w-32 flex-1 justify-start rounded-full bg-transparent px-2 py-0">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2">
          <span className="flex max-w-full min-w-0 items-center gap-1.5">
            <Folder className="size-4" /><span className="truncate"><SelectValue placeholder={reposLoading ? <Pending>Loading Spaces</Pending> : "Choose a Space"} /></span>
          </span>
          {isGit && isolate && <Badge variant="secondary"><GitBranch />Isolated</Badge>}
        </span>
      </SelectTrigger>
      <SelectContent><SelectGroup>
        <SpaceSelectOptions repos={registered} options={repos} />
        <SelectItem value="__add__"><Plus className="size-4" />Add Space</SelectItem>
      </SelectGroup></SelectContent>
    </Select>}
    <TaskAccountPicker settings={accounts.data} agent={agent} account={submission?.request.accountId ? accounts.data?.accounts.find(a => a.id === submission.request.accountId) : account} repoId={draftRepoId} selectedId={selectedId} disabled={locked} onChoose={(next, id) => {
      setAgent(next);
      setChoice(id ?? "");
    }} />
  </div>;
  const notices = <>{accounts.isError && <Alert variant="destructive">Could not load accounts. <Button variant="outline" onClick={() => void accounts.refetch()}>Retry</Button></Alert>}{(error || (!pinky && reposError)) && <Alert variant="destructive">{error || reposError}{reposError && <Button variant="outline" disabled={refreshing} onClick={() => void refresh().catch(() => {})}>Retry Spaces</Button>}</Alert>}{!pinky && spaceNotice && !skills.length && <Alert>{spaceNotice}</Alert>}</>;
  const picker = <><RepoPicker open={enabled && !pinky && pickerOpen} repos={[...registered.values()]} onClose={() => setPickerOpen(false)}
    onRegistered={repo => { setPickerOpen(false); selectSpace(repo.id); }}
    onChanged={() => { void refresh().catch(cause => setError(cause instanceof Error ? cause.message : String(cause))); }} />
    <Drawer open={!!conflictingSpace} onOpenChange={open => { if (!open) setConflictingSpace(undefined); }}>
      <DrawerContent><DrawerHeader><DrawerTitle>A draft is already saved in this Space</DrawerTitle><DrawerDescription>Your current draft will stay saved in its original Space.</DrawerDescription></DrawerHeader>
        <DrawerFooter className="pt-3">
          <Button variant="ghost" onClick={() => setConflictingSpace(undefined)}>Cancel</Button>
          <Button variant="outline" onClick={() => selectSpace(conflictingSpace!, true)}>Replace saved draft with current draft</Button>
          <Button onClick={() => selectSpace(conflictingSpace!, false, true)}>Open saved draft</Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer></>;
  const pinkySettings = account ? { agent, accountId: account.id, permission, model: model === DEFAULT_OPTION ? undefined : model,
    effort: effort === DEFAULT_OPTION ? undefined : effort } : undefined;
  return { composer, workspace, notices, picker, delivery, preview, pinkySettings };
}
