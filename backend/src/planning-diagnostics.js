import OpenAI from "openai";
import { ZodError } from "zod";

export class PlanningError extends Error {
  constructor(category, reason) {
    super(reason);
    this.category = category;
    this.reason = reason;
  }
}

const providerCodes = new Set([
  "invalid_api_key",
  "insufficient_quota",
  "rate_limit_exceeded",
  "model_not_found",
  "invalid_json_schema",
  "invalid_request_error",
  "context_length_exceeded",
  "server_error",
  "content_filter",
  "unsupported_parameter",
  "unsupported_value",
  "invalid_value",
]);

// Explicitly select metadata. Never serialize errors, messages, Zod issues,
// request/response bodies, headers, IDs of users/assignments, or prompts.
export function planningDiagnostic(error, operation, elapsedMs) {
  let category = "provider_error",
    reason = "unknown";
  if (error instanceof PlanningError) {
    category = error.category;
    reason = error.reason;
  } else if (error instanceof OpenAI.APIConnectionTimeoutError) {
    category = "timeout";
    reason = "request_timeout";
  } else if (error instanceof OpenAI.APIConnectionError) {
    reason = "connection";
  } else if (error instanceof OpenAI.APIError) {
    reason = "http_error";
  } else if (error instanceof ZodError) {
    category = "validation_failure";
    reason = "schema";
  } else if (error instanceof SyntaxError) {
    category = "parse_failure";
    reason = "invalid_json";
  }
  return {
    event: "planner_failure",
    operation,
    category,
    reason,
    elapsedMs: Math.max(0, Math.round(elapsedMs)),
    ...(error instanceof OpenAI.APIError && Number.isInteger(error.status)
      ? { httpStatus: error.status }
      : {}),
    ...(providerCodes.has(error?.code) ? { providerCode: error.code } : {}),
    ...(/^req_[a-zA-Z0-9]{8,80}$/.test(error?.request_id || "")
      ? { requestId: error.request_id }
      : {}),
  };
}
