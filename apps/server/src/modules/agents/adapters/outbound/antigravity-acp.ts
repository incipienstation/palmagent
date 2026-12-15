import { pinkyAcpServers } from "./pinky-tool.js";
import { rasterImage } from "../../../../kernel/raster-image.js";
import { client, type NewSessionResponse, type ResumeSessionResponse, type PromptResponse } from "@agentclientprotocol/sdk";
import { CLI_DEFAULT_PERMISSION, TURN_RESULT_MISSING, contextUsageStatus, normalizePermission } from "@palmagent/shared";
import type { AgentRunner } from "../../application/ports/outbound/provider-process.js";
import { AcpInput } from "./acp-input.js";
import { acpPromptContent, startAcpProcess } from "./acp-process.js";

export const antigravityRunner: AgentRunner = {
  agent: "antigravity",
  start(args, emit) {
    if (args.reattach || args.operation) throw new Error("This Antigravity operation requires a new Task turn.");
    const taskId = args.taskId;
    let sessionId = args.resumeId;
    let prompting = false, stopped = false, finished = false;
    let messageId = args.messageId;
    let cancelTimer: NodeJS.Timeout | undefined;
    const permission = normalizePermission("antigravity", args.permission);
    const bypass = permission === "dangerously-skip-permissions";
    const argv = bypass ? ["acp", "--dangerously-skip-permissions"] : ["acp"];
    for (const directory of args.additionalDirectories ?? []) argv.push("--add-dir", directory);
    const peer = startAcpProcess({ command: "agy", argv }, args.cwd, process.env);
    const status = (payload: unknown) => emit({ taskId, sessionId, kind: "status", payload });
    const delivered = () => {
      if (messageId) status({ subtype: "message_delivered", messageId });
      messageId = undefined;
    };
    const input = new AcpInput(event => emit({ ...event, taskId, sessionId }));
    const app = client({ name: "palmagent" })
      .onRequest("session/request_permission", ({ params, requestId, signal }) => {
        if (!prompting || stopped || params.sessionId !== sessionId) return { outcome: { outcome: "cancelled" } };
        delivered();
        const id = String(requestId);
        return input.permission(id, params, signal).finally(() => status({ subtype: "approval_resolved", requestId: id }));
      })
      .onNotification("session/update", ({ params }) => {
        if (params.sessionId !== sessionId) return;
        const update = params.update;
        if (update.sessionUpdate === "session_info_update" && update.title !== undefined) {
          status({ subtype: "provider_title", providerTitle: update.title });
        }
        if (!prompting || stopped) return;
        switch (update.sessionUpdate) {
          case "agent_message_chunk":
            delivered();
            if (update.content.type === "image") {
              const image = rasterImage(update.content.mimeType, update.content.data);
              if (image) emit({ taskId: args.taskId, sessionId, kind: "output_image", payload: { ...image, source: "message" } });
            }
            if (update.content.type === "text") emit({ taskId, sessionId, kind: "assistant_text",
              payload: { text: update.content.text, messageId: update.messageId ?? undefined } });
            break;
          case "tool_call":
          case "tool_call_update":
            delivered();
            if (update.sessionUpdate === "tool_call") emit({ taskId, sessionId, kind: "tool_call",
              payload: { id: update.toolCallId, name: update.title, input: update.rawInput, status: update.status } });
            if (update.status === "completed" || update.status === "failed") emit({ taskId, sessionId, kind: "tool_result",
              payload: { tool_use_id: update.toolCallId, content: update.rawOutput ?? update.content, is_error: update.status === "failed" } });
            break;
          case "usage_update":
            status(contextUsageStatus(update.used, update.size));
            break;
        }
      });
    const connection = app.connect(peer.stream);
    peer.onError(error => connection.close(error));
    const rpc = connection.agent;
    const setup = { cancellationSignal: AbortSignal.timeout(30_000), stopWaitingOnCancel: true };
    const done = (async () => {
      let code = 0;
      try {
        const init = await rpc.request("initialize", { protocolVersion: 1, clientCapabilities: {} }, setup);
        if (init.protocolVersion !== 1) throw new Error("Antigravity requires ACP v1.");
        const params = { cwd: args.cwd, mcpServers: pinkyAcpServers(args) };
        const session = sessionId
          ? await rpc.request<ResumeSessionResponse>("session/resume", { ...params, sessionId }, setup)
          : await rpc.request<NewSessionResponse>("session/new", params, setup);
        if ("sessionId" in session && typeof session.sessionId === "string") {
          if (sessionId && session.sessionId !== sessionId) throw new Error("Antigravity resumed a different conversation.");
          sessionId = session.sessionId;
        }
        if (!sessionId) throw new Error("Antigravity did not return a conversation ID.");
        status({ subtype: "init" });
        const modeId = bypass || permission === CLI_DEFAULT_PERMISSION ? "default" : permission;
        if (session.modes?.currentModeId !== modeId && (args.resumeId || permission !== CLI_DEFAULT_PERMISSION)) {
          await rpc.request("session/set_mode", { sessionId, modeId }, setup);
        }
        if (args.model) await rpc.request("session/set_model", { sessionId, modelId: args.model }, setup);
        if (args.effort) await rpc.request("session/set_config_option", { sessionId, configId: "thought_level", value: args.effort }, setup);
        if (stopped) return;
        const prompt = acpPromptContent(args.prompt, args.images);
        prompting = true;
        const result = await rpc.request<PromptResponse>("session/prompt", { sessionId, prompt });
        if (result.stopReason === "end_turn") delivered();
        emit({ taskId, sessionId, kind: "result", payload: { subtype: result.stopReason, is_error: result.stopReason !== "end_turn" } });
      } catch (error) {
        if (!stopped) {
          code = 1;
          emit({ taskId, sessionId, kind: "error", payload: { code: TURN_RESULT_MISSING, message: String(error) } });
        }
      } finally {
        prompting = false;
        finished = true;
        clearTimeout(cancelTimer);
        connection.close();
        await peer.close();
        status({ subtype: "process_exit", code });
      }
    })();
    function stop() {
      if (finished || stopped) return false;
      stopped = true;
      if (sessionId && prompting) {
        cancelTimer = setTimeout(() => connection.close(), 2000);
        void rpc.notify("session/cancel", { sessionId }).catch(() => connection.close());
      } else connection.close();
      return true;
    }
    return { done, cancel: stop, interrupt: stop, approve: (decision, _scope, id) => !stopped && input.approve(decision, id),
      answer: () => false, steer: () => false };
  },
};
