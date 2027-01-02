// Turn a WebAuthn / API failure into a short, human message for the auth screens.
export function authErrorMessage(e: unknown): string {
  if (e instanceof Error) {
    if (e.name === "NotAllowedError") return "Cancelled or timed out — try again.";
    if (e.name === "InvalidStateError") return "This device already has a passkey for this app.";
    return e.message || "Something went wrong.";
  }
  return "Something went wrong.";
}
