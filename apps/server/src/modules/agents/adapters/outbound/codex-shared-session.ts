import { codexAnswer, codexQuestion, codexRpcQuestion, messagePhase } from "../../../../platform/process/codex-message.js";
import { codexGeneratedImage } from "../../../../platform/process/codex-generated-image.js";
import { spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import { Duplex } from "node:stream";
import WebSocket from "ws";
import type { AnswerRequest, AssistantPhase, InputAttachment, PermissionRequest, QuestionRequest, SkillSelection } from "@palmagent/shared";
import type { SharedSessionConnection, SharedSessionConnector, SharedSessionEvent, SharedSessionSnapshot } from "../../application/ports/inbound/shared-session.js";
import { codexInput } from "./codex-interactive.js";
import { createInputFiles } from "./input-files.js";
import { codexHookStop } from "./codex-hooks.js";

type Json = Record<string, any>;
class RpcFailure extends Error {}

function openTransport(home: string, cwd: string, socket?: string) {
  const proxy = spawn("codex", ["app-server", "proxy", ...(socket ? ["--sock", socket] : [])],
    { cwd, env: { ...process.env, CODEX_HOME: home }, stdio: ["pipe", "pipe", "ignore"] });
  const stream = Duplex.from({ readable: proxy.stdout, writable: proxy.stdin });
  const ws = new WebSocket("ws://localhost/", { createConnection: () => stream, handshakeTimeout: 3000, maxPayload: 64 * 1024 * 1024 });
  proxy.on("error", () => ws.terminate());
  proxy.on("exit", () => ws.terminate());
  return { ws, close: () => { stream.destroy(); proxy.kill(); } };
}

/** The proxy connects to an existing daemon. It never starts or resumes a second writer. */
export class CodexSharedSessions implements SharedSessionConnector {
  constructor(private readonly socket?: string, private readonly transport = openTransport) {}
  async connect(request: Parameters<SharedSessionConnector["connect"]>[0], changed: () => void): Promise<SharedSessionConnection | undefined> {
    if (request.agent !== "codex") return undefined;
    // The proxy is a byte transport, including the WebSocket HTTP upgrade.
    const transport = this.transport(request.home, request.cwd, request.socket ?? this.socket);
    const connection = new CodexConnection(transport.ws, transport.close, request, changed);
    try {
      await connection.open();
      return connection;
    } catch (error) {
      connection.close();
      // A caller may retain preview mode, but must never claim shared ownership.
      throw error;
    }
  }
}

class CodexConnection implements SharedSessionConnection {
  private nextId = 0;
  private closed = false;
  private ready: Promise<void>;
  private pending = new Map<number, { resolve: (value: Json) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  private requests = new Map<string, { id: string | number; method: string; params: Json }>();
  private responding = new Map<string, { resolve: (value: boolean) => void; timer: ReturnType<typeof setTimeout> }>();
  private initialHistory = true;
  private asyncQuestions = new Map<string, { turnId: string; question: QuestionRequest }>();
  private seenQuestions = new Set<string>();
  private events: SharedSessionEvent[] = [];
  private streamingText = new Map<string, { text: string; phase?: AssistantPhase }>();
  private thread: Json = {};
  private turnId?: string;
  private readonly inputFiles: ReturnType<typeof createInputFiles>;
  constructor(private ws: WebSocket, private dispose: () => void,
    private target: Parameters<SharedSessionConnector["connect"]>[0], private changed: () => void) {
    // Native sessions outlive this web connection and may refer to earlier file
    // paths in later turns. Keep their private, content-addressed copies across
    // disconnects and web restarts; never borrow a managed run's cleanup scope.
    this.inputFiles = createInputFiles(target.cwd, `shared\0${target.home}\0${target.sessionId}`);
    this.ready = new Promise((resolve, reject) => {
      ws.once("open", resolve);
      ws.once("error", () => reject(new Error("The Codex shared server is unavailable.")));
      ws.once("close", () => reject(new Error("The Codex shared server disconnected.")));
    });
    ws.on("error", () => this.fail());
    ws.on("close", () => this.fail());
    ws.on("message", data => {
      let row: Json;
      try { row = JSON.parse(String(data)); } catch { this.close(); return; }
      if (!row || typeof row !== "object") { this.close(); return; }
      if ("result" in row || "error" in row) {
        const pending = this.pending.get(row.id);
        if (!pending) return;
        clearTimeout(pending.timer); this.pending.delete(row.id);
        if (row.error) pending.reject(new RpcFailure(row.error.message ?? "Codex rejected the request."));
        else pending.resolve(row.result ?? {});
        return;
      }
      const p = row.params ?? {};
      if (p.threadId !== this.target.sessionId && p.thread?.id !== this.target.sessionId) return;
      if (row.id === undefined && !["serverRequest/resolved", "turn/started", "turn/completed", "item/started", "item/completed", "item/agentMessage/delta", "thread/status/changed", "thread/name/updated", "hook/completed"].includes(row.method)) return;
      if (row.id !== undefined) this.requests.set(JSON.stringify(row.id), { id: row.id, method: row.method, params: p });
      if (row.method === "serverRequest/resolved") {
        const key = JSON.stringify(p.requestId), pending = this.responding.get(key);
        this.requests.delete(key);
        if (pending) { clearTimeout(pending.timer); this.responding.delete(key); pending.resolve(true); }
      }
      if (row.method === "turn/started") this.turnId = p.turn?.id;
      if (row.method === "hook/completed") {
        const stopped = codexHookStop(p);
        if (stopped) this.events.push(this.event(`turn/${stopped.turnId}/hook/${stopped.hookId}/stopped`, "error", stopped));
      }
      if (row.method === "turn/completed") {
        if (!p.turn?.id) { this.close(); return; }
        this.turnId = undefined; this.requests.clear(); this.asyncQuestions.clear(); this.seenQuestions.clear();
        for (const item of p.turn.items ?? []) this.events.push(...this.itemEvents(p.turn.id, item));
        this.events.push(this.resultEvent(p.turn));
        this.streamingText.clear();
      }
      if (row.method === "item/started") {
        if (p.item?.type === "agentMessage" && !codexQuestion(p.item) && !this.initialHistory) this.streamingText.set(p.item.id,
          { text: p.item.text ?? "", phase: messagePhase(p.item.phase) });
        if (p.item?.type === "commandExecution") this.events.push(this.event(`item/${p.turnId}/${p.item.id}/call`, "tool_call", { id: p.item.id, name: "bash", command: p.item.command }));
      }
      if (row.method === "item/agentMessage/delta" && typeof p.delta === "string" && this.streamingText.has(p.itemId)) {
        const message = this.streamingText.get(p.itemId)!;
        message.text += p.delta;
        this.events.push(this.event(`item/${p.turnId}/${p.itemId}`, "assistant_text",
          { text: message.text, messageId: p.itemId, ...(message.phase ? { phase: message.phase } : {}) }));
      }
      if (row.method === "item/completed") {
        const question = p.item?.type === "agentMessage" && codexQuestion(p.item);
        if (question && this.turnId && p.turnId === this.turnId && !this.seenQuestions.has(question.requestId)) {
          this.seenQuestions.add(question.requestId);
          this.asyncQuestions.set(question.requestId, { turnId: this.turnId, question });
        }
        this.events.push(...this.itemEvents(p.turnId, p.item));
        this.streamingText.delete(p.item?.id);
      }
      if (row.method === "thread/status/changed") this.thread.status = p.status;
      this.changed();
    });
  }
  private fail() {
    if (this.closed) return;
    this.closed = true;
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new Error("The shared connection was lost; delivery is unconfirmed.")); }
    this.pending.clear(); this.dispose(); this.changed();
    for (const pending of this.responding.values()) { clearTimeout(pending.timer); pending.resolve(false); }
    this.responding.clear();
  }
  close() { this.ws.terminate(); this.fail(); }
  private rpc(method: string, params: Json, onSend?: () => void): Promise<Json> {
    if (this.closed || this.ws.readyState !== WebSocket.OPEN) return Promise.reject(new Error("The shared connection is unavailable."));
    const id = ++this.nextId;
    const message = JSON.stringify({ id, method, params });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error("Codex did not confirm the request.")); }, 5000);
      timer.unref();
      this.pending.set(id, { resolve, reject, timer });
      onSend?.();
      this.ws.send(message, error => {
        if (error) { clearTimeout(timer); this.pending.delete(id); reject(error); }
      });
    });
  }
  async open() {
    await this.ready;
    const initialized = await this.rpc("initialize", { clientInfo: { name: "palmagent", version: "1" }, capabilities: { experimentalApi: true } });
    if (!initialized.codexHome || realpathSync(initialized.codexHome) !== realpathSync(this.target.home)) throw new Error("The shared server uses a different provider home.");
    this.ws.send(JSON.stringify({ method: "initialized" }));
    const { thread } = await this.rpc("thread/read", { threadId: this.target.sessionId, includeTurns: false });
    this.validate(thread);
    // An unloaded thread may rejoin its verified original server. Without a
    // process-bound socket we must not load it in an unrelated daemon.
    if (thread.status?.type === "notLoaded" ? !this.target.socket : thread.canAcceptDirectInput !== true) throw new Error("This session is not running on the Codex shared server. Saved messages remain available in preview.");
    const resumed = await this.rpc("thread/resume", { threadId: this.target.sessionId, excludeTurns: true });
    this.validate(resumed.thread);
    if (resumed.thread.canAcceptDirectInput !== true) throw new Error("The connected session does not accept direct input.");
    this.thread = resumed.thread;
  }
  private validate(thread: Json) {
    if (!thread || thread.id !== this.target.sessionId || realpathSync(thread.cwd) !== realpathSync(this.target.cwd)) throw new Error("The shared session identity or directory does not match.");
  }
  async snapshot(): Promise<SharedSessionSnapshot> {
    const { thread } = await this.rpc("thread/read", { threadId: this.target.sessionId, includeTurns: false });
    this.validate(thread); this.thread = thread;
    if (thread.status?.type === "notLoaded" || thread.canAcceptDirectInput !== true) throw new Error("The shared session is no longer available. Reconnect it from the local CLI.");
    if (thread.status?.type === "systemError") throw new Error("The Codex shared session reported an error.");
    const active = thread.status?.type === "active";
    if (!active) { this.turnId = undefined; this.requests.clear(); this.asyncQuestions.clear(); }
    let question: QuestionRequest | undefined, approval: PermissionRequest | undefined;
    for (const [requestId, request] of this.requests) {
      const p = request.params;
      if (request.method === "item/tool/requestUserInput" && Array.isArray(p.questions)) question = codexRpcQuestion(requestId, p.questions);
      if (["item/commandExecution/requestApproval", "item/fileChange/requestApproval"].includes(request.method)) {
        approval = { requestId, tool: request.method === "item/fileChange/requestApproval" ? "file_change" : "bash", input: p, reason: p.reason };
      }
    }
    // Replayed history can contain answered questions. Only a new live
    // notification on this connection can open an actionable request.
    question ??= [...this.asyncQuestions.values()].find(q => q.turnId === this.turnId)?.question;
    return { title: typeof thread.name === "string" ? thread.name : null, firstPrompt: typeof thread.preview === "string" ? thread.preview : undefined, historyMode: thread.historyMode === "paginated" ? "paginated" : "legacy", status: active ? "running" : "idle", turnId: this.turnId, model: thread.model ?? undefined, effort: thread.reasoningEffort ?? undefined, question, approval };
  }
  async history(recheck?: "recent" | "full", through?: string): Promise<SharedSessionEvent[]> {
    let history: SharedSessionEvent[] = [];
    if (this.initialHistory || recheck) {
      let turns: Json[] = [];
      const resume = recheck !== "full" && through;
      const overlap = 16;
      let cursorIndex = -1;
      if (this.thread.historyMode === "paginated") {
        let cursor: string | undefined;
        for (let page = 0; ; page++) {
          if (page >= 1000) throw new Error("Shared session history is too large.");
          const result = await this.rpc("thread/turns/list", { threadId: this.target.sessionId, sortDirection: resume ? "desc" : "asc", limit: 100, itemsView: "full", ...(cursor ? { cursor } : {}) });
          turns.push(...result.data);
          if (resume) {
            if (cursorIndex < 0) {
              const index = result.data.findIndex((turn: Json) => turn.id === resume);
              if (index >= 0) cursorIndex = turns.length - result.data.length + index;
            }
            // A cursor near the end of a descending page needs older rows
            // from the next page to cover the entire overlap.
            if (cursorIndex >= 0 && turns.length - cursorIndex >= overlap) break;
          }
          if (!result.nextCursor) break;
          if (cursor === result.nextCursor) throw new Error("Shared session history cursor did not advance.");
          cursor = result.nextCursor;
        }
        if (resume) turns.reverse();
      } else {
        const result = await this.rpc("thread/read", { threadId: this.target.sessionId, includeTurns: true });
        turns = result.thread.turns;
      }
      if (this.target.afterTurnId && (cursorIndex < 0 || turns.some(turn => turn.id === this.target.afterTurnId))) {
        const boundary = turns.findIndex(turn => turn.id === this.target.afterTurnId && turn.status === "completed");
        if (boundary < 0) throw new Error("The last Palmagent turn is missing from Codex history. Shared synchronization failed.");
        turns = turns.slice(boundary + 1);
      }
      if (resume) {
        const last = turns.findIndex(turn => turn.id === resume);
        if (last < 0) throw new Error("Shared session cursor missing. Retry with --full-sync.");
        turns = turns.slice(Math.max(0, last + 1 - overlap));
      }
      for (const turn of turns) {
        if (turn.status === "inProgress") this.turnId = turn.id;
        for (const item of turn.items ?? []) {
          // A duplicate completion can follow history replay on a fresh socket.
          // It does not prove that the original question is still outstanding.
          if (turn.status === "inProgress" && item.type === "agentMessage") {
            const question = codexQuestion(item);
            if (question) this.seenQuestions.add(question.requestId);
          }
          // Import current prose immediately. Its completion snapshot fills any
          // suffix missed while reconnecting; persistent prefix checks deduplicate it.
          if (turn.status !== "inProgress" || ["completed", "failed", "declined"].includes(item.status) || item.type === "userMessage" || item.type === "agentMessage") history.push(...this.itemEvents(turn.id, item, turn.status !== "inProgress" || item !== turn.items.at(-1)));
        }
        if (turn.status !== "inProgress") history.push(this.resultEvent(turn));
      }
      this.initialHistory = false;
    }
    const events = [...history, ...this.events]; this.events = [];
    return events;
  }
  private event(key: string, kind: SharedSessionEvent["event"]["kind"], payload: any): SharedSessionEvent {
    return { key, event: { taskId: this.target.taskId, sessionId: this.target.sessionId, kind, payload } as SharedSessionEvent["event"] };
  }
  private itemEvents(turnId: string, item: Json, completed = true): SharedSessionEvent[] {
    if (!turnId || !item?.id) return [];
    const key = `item/${turnId}/${item.id}`;
    switch (item.type) {
      case "userMessage": return [this.event(key, "status", { subtype: "followup", source: "local", text: (item.content ?? []).filter((v: Json) => v.type === "text").map((v: Json) => v.text).join("\n"), ...(item.clientId ? { messageId: item.clientId } : {}) })];
      case "agentMessage": {
        const question = codexQuestion(item);
        if (question) return [this.event(key + "/question", "question", question)];
        const phase = messagePhase(item.phase);
        // Keep the initial classification while completing a streamed message.
        // The authoritative completion marker remains available separately.
        const initialPhase = this.streamingText.has(item.id) ? this.streamingText.get(item.id)!.phase : phase;
        return [this.event(key, "assistant_text", { text: item.text ?? "", messageId: item.id,
          ...(initialPhase ? { phase: initialPhase } : {}) }),
          ...(completed && phase ? [this.event(`${key}/phase/${phase}`, "status", { subtype: "assistant_message", messageId: item.id, phase })] : [])];
      }
      case "imageGeneration": {
        const image = codexGeneratedImage(item);
        return image ? [this.event(key, "output_image", image)] : [];
      }
      case "commandExecution": return [this.event(key + "/call", "tool_call", { id: item.id, name: "bash", command: item.command }), this.event(key + "/result", "tool_result", { tool_use_id: item.id, output: item.aggregatedOutput, exit_code: item.exitCode })];
      case "fileChange": return [this.event(key, "tool_call", { id: item.id, name: "file_change", changes: item.changes })];
      case "mcpToolCall": return [this.event(key, "tool_result", { tool_use_id: item.id, name: item.tool, content: item.result, is_error: !!item.error })];
      case "functionCallOutput": return [this.event(key, "tool_result", { tool_use_id: item.id, name: item.name, content: item.output })];
      case "webSearch": return [this.event(key, "tool_result", { tool_use_id: item.id, name: "web_search", content: item.action })];
      case "contextCompaction": return [this.event(key, "status", { subtype: "context_compaction_started" })];
      default: return [];
    }
  }
  private resultEvent(turn: Json): SharedSessionEvent {
    return this.event(`turn/${turn.id}/result`, "result", { turnId: turn.id, is_error: turn.status !== "completed", subtype: turn.status, error: turn.error });
  }
  private async turnSettings(settings: NonNullable<Parameters<SharedSessionConnection["send"]>[4]>, currentModel?: string) {
    let { model, effort } = settings;
    if (model === "" || effort === "") {
      // Null/omitted turn overrides inherit the sticky thread setting. Resolve
      // explicit Default selections against this native server instead.
      const { config } = await this.rpc("config/read", { cwd: this.target.cwd, includeLayers: false });
      if (model === "") model = config.model || "";
      if (effort === "") effort = config.model_reasoning_effort || "";
      if (model === "" || effort === "") {
        const models: Json[] = [];
        let cursor: string | undefined;
        do {
          const page = await this.rpc("model/list", { includeHidden: true, ...(cursor ? { cursor } : {}) });
          models.push(...page.data); cursor = page.nextCursor ?? undefined;
        } while (cursor);
        if (model === "") model = models.find(row => row.isDefault)?.model;
        if (effort === "") effort = models.find(row => row.model === (model ?? currentModel))?.defaultReasoningEffort;
      }
      if ((settings.model === "" && !model) || (settings.effort === "" && !effort)) throw new Error("The native session defaults are unavailable.");
    }
    return { ...(model ? { model } : {}), ...(effort ? { effort } : {}) };
  }
  async send(text: string, images: InputAttachment[] | undefined, messageId: string, skills?: SkillSelection[], settings?: Parameters<SharedSessionConnection["send"]>[4]) {
    let submitted = false;
    try {
      const snapshot = await this.snapshot();
      const active = snapshot.status === "running";
      // A queued new turn must not silently become guidance for a native turn
      // that started on another client, losing its selected settings.
      if (active && settings !== undefined) return "rejected" as const;
      const overrides = settings ? await this.turnSettings(settings, snapshot.model) : {};
      if (active && !this.turnId) await this.history();
      if (active && !this.turnId) return "rejected" as const;
      // Send now reaches the loaded thread's current turn. A turn changing
      // between the read and steer is an explicit rejection, never a second writer.
      const prepared = this.inputFiles.prepare(text, images);
      const input = codexInput(prepared.text, prepared.images, skills);
      // File preparation, serialization and a closed socket are known failures
      // before dispatch. Only the actual transport send can be unconfirmed.
      const result = await this.rpc(active ? "turn/steer" : "turn/start", {
        threadId: this.target.sessionId, clientUserMessageId: messageId, input,
        ...(active ? { expectedTurnId: this.turnId } : overrides),
      }, () => { submitted = true; });
      this.turnId = result.turnId ?? result.turn?.id; this.changed();
      return "delivered" as const;
    } catch (error) { return !submitted || error instanceof RpcFailure ? "rejected" as const : "unknown" as const; }
  }
  async interrupt() {
    if (!this.turnId) return false;
    try { await this.rpc("turn/interrupt", { threadId: this.target.sessionId, turnId: this.turnId }); return true; } catch { return false; }
  }
  private respond(requestId: string, result: Json): Promise<boolean> {
    const request = this.requests.get(requestId);
    if (!request || this.closed || this.responding.has(requestId)) return Promise.resolve(false);
    return new Promise(resolve => {
      const timer = setTimeout(() => { this.responding.delete(requestId); resolve(false); }, 5000);
      timer.unref();
      this.responding.set(requestId, { resolve, timer });
      this.ws.send(JSON.stringify({ id: request.id, result }), error => {
        if (error) { clearTimeout(timer); this.responding.delete(requestId); resolve(false); }
      });
    });
  }
  approve(requestId: string, decision: string) {
    if (!["item/commandExecution/requestApproval", "item/fileChange/requestApproval"].includes(this.requests.get(requestId)?.method ?? "")) return Promise.resolve(false);
    if (!["approve", "deny", "accept", "decline"].includes(decision)) return Promise.resolve(false);
    return this.respond(requestId, { decision: decision === "approve" || decision === "accept" ? "accept" : "decline" });
  }
  async answer(request: AnswerRequest) {
    const live = this.asyncQuestions.get(request.requestId);
    if (live) {
      if (live.turnId !== this.turnId) return false;
      const reply = codexAnswer(live.question, request);
      if (!reply?.text) return false;
      this.asyncQuestions.delete(request.requestId);
      try {
        const response = await this.rpc("turn/steer", { threadId: this.target.sessionId,
          expectedTurnId: live.turnId, input: codexInput(reply.text) });
        return (response.turnId ?? response.turn?.id) === live.turnId;
      } catch (error) {
        if (error instanceof RpcFailure && live.turnId === this.turnId) this.asyncQuestions.set(request.requestId, live);
        return false;
      } finally { this.changed(); }
    }
    const pending = this.requests.get(request.requestId);
    if (pending?.method !== "item/tool/requestUserInput" || !Array.isArray(pending.params.questions)) return false;
    const reply = codexAnswer(codexRpcQuestion(request.requestId, pending.params.questions), request);
    return reply?.answers ? this.respond(request.requestId, { answers: reply.answers }) : false;
  }
}
