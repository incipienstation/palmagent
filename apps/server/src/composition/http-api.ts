import type { Hono } from "hono";
import type { ApplyGlobalResponse } from "hono/client";
import type { ContentfulStatusCode, StatusCode } from "hono/utils/http-status";
import type { JSONParsed, UnionToIntersection } from "hono/utils/types";
import type { GlobalErrors, HttpErrors, HttpRoutes } from "@palmagent/shared/http";
import type { ApplicationErrorCode } from "../kernel/errors.js";
import type { createApp } from "./http-app.js";

// Check the shared request and serialized response for structural
// compatibility in both directions for each mounted method.
type Shape<T> = T extends Hono<infer _Env, infer S, infer _Path> ? UnionToIntersection<S> : never;
type Mounted = Shape<ReturnType<typeof createApp>>;
type Routes = HttpRoutes<StatusCode, ContentfulStatusCode>;
type Serialize<E> = E extends { outputFormat: "json"; output: infer O } ? Omit<E, "output"> & { output: JSONParsed<O> } : E;
type Wire = { [P in keyof Routes]: { [M in keyof Routes[P]]: Serialize<Routes[P][M]> } };
type Check<T, U extends T> = U;
type Declared = Check<Mounted, Wire>;
type Implemented = Check<Wire, Mounted>;
type Errors = Check<keyof HttpErrors, ApplicationErrorCode>;
export type AppType = ApplyGlobalResponse<Hono<{}, Routes>, GlobalErrors>;
