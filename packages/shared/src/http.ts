/** Error envelope shared by HTTP adapters and browser clients. */
export type ApiErrorResponse = { error: string; code?: string };

// Covers POST /tasks and /tasks/:id/messages, including request IDs, delivery
// semantics and response shapes. Bump on an incompatible change to either
// endpoint. A matching contract lets an older screen finish its pending send
// before the PWA replaces it; other writes still require the current build.
export const MESSAGE_PROTOCOL_VERSION = "2";
export const MESSAGE_PROTOCOL_HEADER = "x-palmagent-message-protocol";

// Negotiated Stop and answer requests carry the identity observed by the client.
export const TURN_CONTROL_HEADER = "x-palmagent-turn-protocol";
export const TURN_CONTROL_VERSION = "1";

// Multipart file uploads carry the same request metadata and indexed binary parts.
export const ATTACHMENT_METADATA_FIELD = "request";
export const attachmentPartName = (index: number): string => `attachment-${index}`;

export type HttpErrors = {
  bad_request: 400;
  unauthorized: 401;
  forbidden: 403;
  not_found: 404;
  conflict: 409;
  gone: 410;
  payload_too_large: 413;
  unsupported_media_type: 415;
  too_many_requests: 429;
  service_unavailable: 503;
  update_in_progress: 503;
  insufficient_storage: 507;
};

export type GlobalErrors = { [S in HttpErrors[keyof HttpErrors]]: { json: ApiErrorResponse } };

export type { HttpRoutes } from "./http-routes.js";
