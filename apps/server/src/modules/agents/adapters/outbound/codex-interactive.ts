import { randomUUID } from "node:crypto";
import { z } from "zod";
import { pinkyToolProcess } from "./pinky-tool.js";
import { codexGeneratedImage } from "../../../../platform/process/codex-generated-image.js";
import { CLI_DEFAULT_PERMISSION, TURN_RESULT_MISSING, codexSandbox, sampledAgentInput } from "@palmagent/shared";
import type { AgentEventKind, AgentEventPayloads } from "@palmagent/shared";
import type { InputAttachment, QuestionRequest } from "@palmagent/shared";
import type { Emit, RawEvent, StartArgs } from "../../domain/execution.js";
import type { RunHandle } from "../../domain/run-handle.js";
import type { ProcessBackend } from "../../application/ports/outbound/provider-process.js";
import { codexHookStop } from "./codex-hooks.js";

const asyncQuestions = z.array(z.object({
  title: z.string().trim().min(1), options: z.array(z.string()).nullish(),
})).min(1);

const messagePhase = (phase: unknown) => phase === "commentary" ? "progress"
  : phase === "partial_answer" ? "partial" : phase === "final_answer" ? "final" : undefined;

export const codexInput = (text: string, images?: InputAttachment[], skills?: StartArgs["skills"]) => {
  const input = sampledAgentInput(text, images);
  return [
    { type: "text", text: [...(skills ?? []).map(s => `$${s.name}`), input.text].join("\n"), text_elements: [] },
    ...(skills ?? []).map(s => ({ type: "skill", name: s.name, path: s.path })),
    ...input.images.map(i => ({ type: "image", url: `data:${i.mediaType};base64,${i.data}` })),
  ];
};

// One app-server process per Palmagent run keeps the existing daemon ownership
// boundary. Native turn completion closes stdin; a process exit by itself never
// establishes success. The daemon's stdout replay reconstructs RPC/turn IDs.
export function startCodexInteractive(args: StartArgs, emit: Emit, backend: ProcessBackend): RunHandle {
  const compacting = args.operation === "compact";
  if (args.ephemeral && (args.resumeId || compacting)) throw new Error("A temporary thread cannot resume a saved session.");
  if (compacting && !args.resumeId) throw new Error("Context compaction requires an existing session.");
  let compactionCompleted = false;
  const { taskId, reattach } = args;
  let sessionId = args.resumeId;
  let turnId: string | undefined;
  let completed = false;
  let stoppedHook: ReturnType<typeof codexHookStop>;
  let usage: Record<string, number> | undefined;
  const pending = new Map<string, { resolve: (s: "delivered" | "rejected" | "unknown") => void; timer: ReturnType<typeof setTimeout> }>();
  const questions = new Map<string, QuestionRequest>();
  const asyncItems = new Map<string, "started" | "completed">();
  if (reattach && args.pendingInput) questions.set(args.pendingInput.requestId, args.pendingInput);
  let approval = reattach ? args.pendingApproval : undefined;
  const permission = args.permission;
  const inherited = permission === CLI_DEFAULT_PERMISSION;
  const { mode: sandbox, network } = codexSandbox(permission);
  const pinky = pinkyToolProcess(args);
  const proc = reattach ? backend.attach(taskId, 0) : backend.start({
    turnId: taskId, command: "codex", cwd: args.cwd,
    argv: ["app-server", "--listen", "stdio://",
      ...(taskId.startsWith("pinky-worker-") ? ["-c", "features.default_mode_request_user_input=true"] : []),
      ...(pinky ? ["-c", `mcp_servers.pinky.command=${JSON.stringify(pinky.command)}`,
        "-c", `mcp_servers.pinky.args=${JSON.stringify(pinky.args)}`,
        "-c", 'mcp_servers.pinky.tools.schedule_reminder.approval_mode="approve"',
        "-c", 'mcp_servers.pinky.tools.remember_reply_language.approval_mode="approve"',
        "-c", 'mcp_servers.pinky.tools.begin_background_work.approval_mode="approve"'] : []),
      ...(inherited ? [] : ["-c", 'approval_policy="never"', "-c", `sandbox_mode=${JSON.stringify(sandbox)}`]),
      ...(args.additionalDirectories?.length ? ["-c", `sandbox_workspace_write.writable_roots=${JSON.stringify(args.additionalDirectories)}`] : []),
      ...(network ? ["-c", "sandbox_workspace_write.network_access=true"] : [])],
    ...(args.providerHome ? { env: { CODEX_HOME: args.providerHome } } : {}),
  });
  if (!proc) {
    emit({ taskId, kind: "status", sessionId, payload: { subtype: "reattach_failed" } });
    return { steer: () => false, interrupt: () => false, approve: () => false, answer: () => false, cancel() {}, done: Promise.resolve() };
  }
  const write = (v: unknown) => proc.writeStdin(JSON.stringify(v) + "\n");
  const rpc = (id: string, method: string, params: unknown) => write({ jsonrpc: "2.0", id, method, params });
  const openThread = (permissions: Record<string, unknown>) => {
    rpc("session", args.resumeId ? "thread/resume" : "thread/start", {
      ...(args.resumeId ? { threadId: args.resumeId } : {}), cwd: args.cwd, ...permissions,
      ...(args.ephemeral ? { ephemeral: true } : {}),
      ...(args.model ? { model: args.model } : {}),
      ...(args.effort ? { config: { model_reasoning_effort: args.effort } } : {}),
    });
  };
  const event = <K extends AgentEventKind>(kind: K, payload: AgentEventPayloads[K], seq?: number) => emit({ taskId, sessionId, kind, payload } as RawEvent, seq);
  const settle = (id: string, result: "delivered" | "rejected" | "unknown") => {
    const p = pending.get(id);
    if (p) { clearTimeout(p.timer); pending.delete(id); p.resolve(result); }
  };
  const delivery = (messageId: string, seq?: number) => {
    event("status", { subtype: "message_delivered", messageId }, seq);
    settle(`message:${messageId}`, "delivered");
  };
  const steer = (input: ReturnType<typeof codexInput>, messageId?: string) => {
    if (compacting || !turnId || completed || !proc.stdinWritable()) return Promise.resolve("rejected" as const);
    const id = messageId ? `message:${messageId}` : `answer:${randomUUID()}`;
    return new Promise<"delivered" | "rejected" | "unknown">(resolve => {
      const timer = setTimeout(() => settle(id, "unknown"), 15_000).unref();
      pending.set(id, { resolve, timer });
      if (!rpc(id, "turn/steer", { threadId: sessionId, expectedTurnId: turnId, clientUserMessageId: messageId, input }))
        settle(id, "unknown");
    });
  };
  let startup = setTimeout(() => {
    if (!turnId && !completed) { event("error", { message: "Codex did not start a turn; the request will not be replayed automatically." }); proc.kill("SIGINT"); }
  }, 30_000);
  startup.unref();
  proc.onLine((seq, line) => {
    let ev: any;
    try { ev = JSON.parse(line); } catch { return; }
    const p = ev.params ?? {};
    // RPC responses are also in daemon replay, including delivery receipts.
    if (typeof ev.id === "string" && ("result" in ev || "error" in ev)) {
      if (ev.id.startsWith("answer:")) {
        settle(ev.id, ev.error ? "rejected" : ev.result?.turnId === turnId ? "delivered" : "unknown");
      } else if (ev.id.startsWith("message:")) {
        if (ev.error) settle(ev.id, "rejected");
        else delivery(ev.id.slice(8), seq);
      } else if (ev.error) {
        event("error", { message: ev.error.message ?? "Codex request failed" }, seq);
        completed = true; proc.closeStdin();
      } else if (ev.id === "initialize" && !reattach) {
        write({ jsonrpc: "2.0", method: "initialized", params: {} });
        if (inherited && args.resumeId) {
          // Resume restores the last turn's permissions. Ask this CLI to resolve its
          // current account, workspace trust and permission profile without running a turn.
          rpc("defaults", "thread/start", { cwd: args.cwd, ephemeral: true });
        } else openThread(inherited ? {} : { approvalPolicy: "never", sandbox });
      } else if (ev.id === "defaults" && !reattach) {
        const defaults = ev.result;
        rpc("unsubscribe-defaults", "thread/unsubscribe", { threadId: defaults.thread.id });
        const profile = defaults.activePermissionProfile?.id;
        const modes: Record<string, string> = { readOnly: "read-only", workspaceWrite: "workspace-write", dangerFullAccess: "danger-full-access" };
        const mode = modes[defaults.sandbox?.type];
        if ((!profile && !mode) || !defaults.approvalPolicy) {
          event("error", { message: "Codex could not resolve the local permission settings for this conversation." }, seq);
          completed = true; proc.closeStdin(); return;
        }
        openThread({ ...(profile ? { permissions: profile } : { sandbox: mode }),
          approvalPolicy: defaults.approvalPolicy, approvalsReviewer: defaults.approvalsReviewer });
      } else if (ev.id === "session") {
        if (args.ephemeral && ev.result.thread?.ephemeral !== true) {
          event("error", { message: "Codex did not confirm a temporary thread. The message was not sent." }, seq);
          completed = true; proc.closeStdin(); return;
        }
        sessionId = ev.result.thread.id;
        event("status", { subtype: "thread_started", providerTitle: ev.result.thread.name }, seq);
        if (!reattach && compacting) rpc("compact", "thread/compact/start", { threadId: sessionId });
        else if (!reattach) rpc("start", "turn/start", { threadId: sessionId, input: codexInput(args.prompt, args.images, args.skills),
          ...(args.messageId ? { clientUserMessageId: args.messageId } : {}),
          ...(args.effort ? { effort: args.effort } : {}) });
      } else if (ev.id === "start") {
        turnId = ev.result.turn.id; clearTimeout(startup);
        if (args.messageId) delivery(args.messageId, seq);
      }
      return;
    }
    const sourceThread = p.threadId ?? p.thread?.id;
    if (sourceThread && sessionId && sourceThread !== sessionId) return;
    // request_user_input_async has no server RPC to answer. Codex publishes
    // the structured message at both boundaries, sometimes without text deltas.
    if ((ev.method === "item/started" || ev.method === "item/completed") &&
        p.item?.type === "agentMessage" && p.item.delivery === "async" && typeof p.item.id === "string") {
      const parsed = asyncQuestions.safeParse(p.item.questions);
      if (parsed.success) {
        if (!turnId || p.turnId !== turnId || completed) return;
        const id = p.item.id;
        if (!id || asyncItems.get(id) === "completed") return;
        if (ev.method === "item/started") { asyncItems.set(id, "started"); return; }
        asyncItems.set(id, "completed");
        if (reattach && seq <= (args.resumeFromSeq ?? 0)) return;
        const requestId = `async:${id}`; // Disjoint from JSON-encoded server request IDs.
        const question = { requestId, questions: parsed.data.map((q, index) => ({
          id: String(index), question: q.title, options: (q.options ?? []).map(label => ({ label })),
        })) };
        questions.set(requestId, question);
        event("question", question, seq);
        return;
      }
    }
    switch (ev.method) {
      case "thread/started":
        sessionId = p.thread.id; event("status", { subtype: "thread_started", providerTitle: p.thread.name }, seq); break;
      case "thread/name/updated":
        if (p.threadId === sessionId) event("status", { subtype: "provider_title", providerTitle: p.threadName ?? null }, seq);
        break;
      case "turn/started":
        turnId = p.turn.id; clearTimeout(startup); event("status", { subtype: "turn_started", turnId }, seq); break;
      case "hook/completed": {
        const stopped = codexHookStop(p);
        if (stopped && (!turnId || stopped.turnId === turnId)) { stoppedHook = stopped; event("error", stopped, seq); }
        break;
      }
      case "item/agentMessage/delta":
        if (asyncItems.has(p.itemId)) break;
        event("assistant_text", { text: p.delta, messageId: p.itemId }, seq); break;
      case "item/started":
        if (p.item?.type === "contextCompaction") event("status", { subtype: "context_compaction_started" }, seq);
        if (p.item?.type === "commandExecution") event("tool_call", { id: p.item.id, name: "bash", command: p.item.command }, seq);
        if (taskId.startsWith("pinky-worker-")) {
          const item = p.item;
          if (item?.type === "mcpToolCall") event("tool_call", { id: item.id, name: "mcp_tool_call",
            item: { server: item.server, tool: item.tool } }, seq);
          if (item?.type === "webSearch" || item?.type === "imageGeneration" || item?.type === "fileChange")
            event("tool_call", { id: item.id, name: item.type === "fileChange" ? "file_change" : item.type }, seq);
        }
        if (p.item?.type === "agentMessage" && messagePhase(p.item.phase)) event("status", {
          subtype: "assistant_message", messageId: p.item.id, phase: messagePhase(p.item.phase),
        }, seq);
        break;
      case "item/completed": {
        const item = p.item;
        if (item?.type === "imageGeneration") {
          if (taskId.startsWith("pinky-worker-")) event("tool_result", { tool_use_id: item.id }, seq);
          const image = codexGeneratedImage(item);
          if (image) event("output_image", image, seq);
          break;
        }
        if (item?.type === "contextCompaction") compactionCompleted = true;
        if (item?.type === "userMessage" && item.clientId) delivery(item.clientId, seq);
        else if (item?.type === "agentMessage") event("status", { subtype: "assistant_message", messageId: item.id,
          phase: messagePhase(item.phase) }, seq);
        else if (item?.type === "commandExecution") event("tool_result", { tool_use_id: item.id, output: item.aggregatedOutput, exit_code: item.exitCode }, seq);
        else if (item?.type === "fileChange") event("tool_call", { id: item.id, name: "file_change", changes: item.changes, ...(taskId.startsWith("pinky-worker-") && {status: "completed"}) }, seq);
        else if (item?.type === "mcpToolCall" || item?.type === "webSearch") event("tool_result", { tool_use_id: item.id, content: item.result ?? item.action, name: item.tool ?? item.type }, seq);
        // Reasoning payloads are never converted into assistant text.
        break;
      }
      case "turn/completed": {
        completed = true; turnId = undefined; questions.clear(); clearTimeout(startup);
        const missingCompaction = compacting && p.turn.status === "completed" && !compactionCompleted;
        if (p.turn.status === "failed" || missingCompaction) event("error", { message: p.turn.error?.message ?? (missingCompaction ? "Codex did not confirm context compaction." : "Codex turn failed.") }, seq);
        const hookStopped = !!stoppedHook && p.turn.status === "completed" && stoppedHook.turnId === p.turn.id;
        event("result", { is_error: p.turn.status !== "completed" || missingCompaction || hookStopped,
          subtype: hookStopped ? "hook_stopped" : p.turn.status,
          error: hookStopped ? { message: stoppedHook!.message } : p.turn.error,
          ...(hookStopped ? { providerStatus: p.turn.status } : {}), usage }, seq);
        proc.closeStdin(); break;
      }
      case "thread/tokenUsage/updated":
        if (p.tokenUsage?.last) usage = { input_tokens: p.tokenUsage.last.inputTokens, cached_input_tokens: p.tokenUsage.last.cachedInputTokens, output_tokens: p.tokenUsage.last.outputTokens };
        event("status", { subtype: "usage", usage: p.tokenUsage }, seq); break;
      case "error": event("error", { message: p.error?.message ?? p.message }, seq); break;
      case "item/commandExecution/requestApproval":
      case "item/fileChange/requestApproval":
      case "item/permissions/requestApproval": {
        if (typeof ev.id !== "string" && typeof ev.id !== "number") break;
        if (reattach && seq <= (args.resumeFromSeq ?? 0)) break;
        const grant = ev.method === "item/permissions/requestApproval";
        if (!inherited || approval || questions.size || completed) {
          write({ jsonrpc: "2.0", id: ev.id, result: grant ? { permissions: {} } : { decision: "decline" } });
          break;
        }
        approval = { requestId: JSON.stringify(ev.id), tool: grant ? "permissions" :
          ev.method === "item/fileChange/requestApproval" ? "file_change" : "bash", input: p, reason: p.reason };
        event("approval_request", approval, seq);
        break;
      }
      case "item/tool/requestUserInput": {
        if (typeof ev.id !== "string" && typeof ev.id !== "number") break;
        // Encode the RPC id without losing whether it was numeric or a string.
        const requestId = JSON.stringify(ev.id);
        if (reattach && seq <= (args.resumeFromSeq ?? 0)) break;
        if (approval) {
          write({ jsonrpc: "2.0", id: ev.id, result: { answers: {} } }); break;
        }
        if (!Array.isArray(p.questions)) break;
        const question: QuestionRequest = { requestId, questions: p.questions.map((q: any) => ({
          id: q.id, question: q.question, header: q.header, options: q.options ?? [],
        })) };
        questions.set(requestId, question);
        event("question", question, seq);
        break;
      }
      case "serverRequest/resolved": {
        const requestId = JSON.stringify(p.requestId);
        questions.delete(requestId);
        if (approval?.requestId === requestId) {
          approval = undefined;
          event("status", { subtype: "approval_resolved", requestId }, seq);
        } else event("status", { subtype: "input_resolved", requestId }, seq);
        break;
      }
    }
  });
  proc.onStderr(text => event("status", { subtype: "stderr", text }));
  const done = new Promise<void>(resolve => proc.onExit(code => {
    clearTimeout(startup);
    for (const p of pending.values()) { clearTimeout(p.timer); p.resolve("unknown"); }
    pending.clear(); questions.clear();
    if (!completed) event("error", { code: TURN_RESULT_MISSING, message: "Codex exited before a terminal turn result." });
    event("status", { subtype: "process_exit", code }); resolve();
  }));
  if (!reattach) rpc("initialize", "initialize", { clientInfo: { name: "palmagent", version: "1.0.0" }, capabilities: inherited && args.resumeId ? { experimentalApi: true } : {} });
  return {
    send: (text, images, messageId, skills) => steer(codexInput(text, images, skills), messageId),
    steer: () => false,
    interrupt: () => !!turnId && !completed && rpc(`stop:${turnId}`, "turn/interrupt", { threadId: sessionId, turnId }),
    approve: (decision, _scope, requestId) => {
      if (!approval || requestId !== approval.requestId || completed || !proc.stdinWritable()) return false;
      const allowed = decision === "approve";
      const input = approval.input as { permissions?: unknown };
      const result = approval.tool === "permissions"
        ? { permissions: allowed ? input.permissions : {}, scope: "turn" }
        : { decision: allowed ? "accept" : "decline" };
      if (!write({ jsonrpc: "2.0", id: JSON.parse(requestId), result })) return false;
      approval = undefined;
      return true;
    },
    answer: (req) => {
      const question = questions.get(req.requestId);
      if (!question || completed || !proc.stdinWritable()) return false;
      const answers: Record<string, { answers: string[] }> = {};
      let matched = 0;
      for (const q of question.questions) {
        if (!q.id) return false;
        const matching = req.answers.filter(a => a.questionId ? a.questionId === q.id : a.question === q.question);
        // Legacy clients can identify unique question text, but must not guess
        // when two provider questions have the same wording.
        const a = matching[0];
        if (matching.length > 1 || (a && !a.questionId && question.questions.filter(other => other.question === q.question).length > 1)) return false;
        if (a) matched++;
        const values = [...(a?.selected ?? []), ...[a?.notes?.trim(), req.response?.trim()].filter((s): s is string => !!s)];
        if (values.length) answers[q.id] = { answers: values };
      }
      if (req.requestId.startsWith("async:")) {
        const replies = question.questions.map(q => ({ question: q.question, answers: answers[q.id!]?.answers ?? [] }));
        const skipped = !Object.keys(answers).length;
        if (matched !== req.answers.length || (skipped && matched)) return false;
        const text = skipped ? "User skipped these questions: " : "User answers: ";
        // Reserve while in flight. Only a definite rejection permits another attempt.
        questions.delete(req.requestId);
        return steer(codexInput(text + JSON.stringify(replies))).then(result => {
          if (result === "rejected" && !completed) questions.set(req.requestId, question);
          if (result === "unknown") throw new Error("Codex did not confirm answer delivery.");
          return result === "delivered";
        });
      }
      if (!write({ jsonrpc: "2.0", id: JSON.parse(req.requestId), result: { answers } })) return false;
      questions.delete(req.requestId);
      return true;
    },
    cancel: () => proc.kill("SIGINT"), done,
  };
}
