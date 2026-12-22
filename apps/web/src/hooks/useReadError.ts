import { useEffect, useState } from "react";

// A cold refetch clears query.error before any data arrives. Keep the original
// recovery control mounted and disabled until that same read settles.
export function useReadError({ error, isFetching, isPaused }: { error: Error | null; isFetching: boolean; isPaused?: boolean }) {
  const [previous, setPrevious] = useState("");
  const message = error?.message ?? "";
  useEffect(() => {
    if (message || !isFetching) setPrevious(message);
  }, [message, isFetching]);
  if (isPaused) return "You’re offline. Check your connection.";
  return message || (isFetching ? previous : "");
}
