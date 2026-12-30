// Only project the fields Palmagent sends or consumes. Descriptions, unrelated
// methods, and additive optional fields are not compatibility failures.
const fields = (...names) => Object.fromEntries(names.map(name => [name, true]));
const thread = fields('id', 'name');
const turn = { id: true, status: true, error: { message: true } };
const input = { $items: { $variants: {
  text: true, image: true, skill: true,
} } };
const item = { $variants: {
  userMessage: fields('id', 'type', 'clientId'),
  // Unknown phases preserve visible prose and never terminate the turn.
  // Only this field opts into additive enum values; lifecycle enums stay strict.
  agentMessage: { ...fields('id', 'type', 'delivery'), phase: { $openEnum: true },
    questions: { $items: fields('title', 'options') } },
  commandExecution: fields('id', 'type', 'command', 'aggregatedOutput', 'exitCode'),
  fileChange: fields('id', 'type', 'changes'),
  mcpToolCall: fields('id', 'type', 'result', 'tool'),
  webSearch: fields('id', 'type', 'action'),
  contextCompaction: fields('type'),
} };
const session = fields('cwd', 'approvalPolicy', 'sandbox', 'model', 'config');

export const protocolContracts = [
  ['ClientRequest', 'out', {
    initialize: { clientInfo: fields('name', 'version'), capabilities: fields('experimentalApi') },
    'thread/start': { ...session, ephemeral: true },
    'thread/read': fields('threadId', 'includeTurns'),
    'thread/resume': { ...session, ...fields('threadId', 'permissions', 'approvalsReviewer') },
    'thread/unsubscribe': fields('threadId'),
    'thread/compact/start': fields('threadId'),
    'turn/start': { ...fields('threadId', 'clientUserMessageId', 'model', 'effort'), input },
    'turn/steer': { ...fields('threadId', 'clientUserMessageId', 'expectedTurnId'), input },
    'turn/interrupt': fields('threadId', 'turnId'),
    'config/read': fields('cwd', 'includeLayers'),
    'model/list': fields('cursor', 'includeHidden'),
  }],
  ['ClientNotification', 'out', { initialized: null }],
  ['ServerNotification', 'in', {
    'thread/started': { thread },
    'thread/name/updated': fields('threadId', 'threadName'),
    'turn/started': { threadId: true, turn: { id: true } },
    'turn/completed': { threadId: true, turn },
    'hook/completed': { ...fields('threadId', 'turnId'), run: {
      ...fields('id', 'status'), entries: { $items: fields('kind', 'text') },
    } },
    'item/agentMessage/delta': fields('threadId', 'itemId', 'delta'),
    'item/started': { threadId: true, turnId: true, item },
    'item/completed': { threadId: true, turnId: true, item },
    'thread/tokenUsage/updated': { threadId: true, tokenUsage: {
      last: fields('inputTokens', 'cachedInputTokens', 'outputTokens', 'totalTokens'),
      modelContextWindow: true,
    } },
    error: { threadId: true, error: { message: true } },
    'serverRequest/resolved': fields('threadId', 'requestId'),
  }],
  ['ServerRequest', 'in', {
    'item/commandExecution/requestApproval': fields('threadId', 'command', 'reason'),
    'item/fileChange/requestApproval': fields('threadId', 'reason'),
    'item/permissions/requestApproval': fields('threadId', 'permissions', 'reason'),
    'item/tool/requestUserInput': { threadId: true, questions: {
      $items: fields('id', 'question', 'header', 'options'),
    } },
  }],
];
export const responseContracts = {
  'v2/ConfigReadResponse': { config: fields('model', 'model_reasoning_effort') },
  'v2/ModelListResponse': { data: { $items: fields('model', 'isDefault', 'defaultReasoningEffort') }, nextCursor: true },
  'v2/ThreadCompactStartResponse': {},
  'v2/ThreadReadResponse': { thread: { ...thread, preview: true } },
  'v2/ThreadStartResponse': { thread, activePermissionProfile: fields('id'), sandbox: fields('type'),
    ...fields('approvalPolicy', 'approvalsReviewer') },
  'v2/ThreadResumeResponse': { thread },
  'v2/TurnSteerResponse': fields('turnId'),
  'v2/TurnStartResponse': { turn: { id: true } },
};
