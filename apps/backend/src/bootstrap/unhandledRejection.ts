// Last line of defence for the API process: a promise rejection that nothing
// handled is logged as one structured line and the process keeps serving.
// Only the error's name, a string code and its stack are logged; never request
// data, headers, bodies or URLs.
export function logUnhandledRejection(reason: unknown): void {
  try {
    const isError = reason instanceof Error;
    const code = typeof reason === "object" && reason !== null ? (reason as { code?: unknown }).code : undefined;
    console.error(
      JSON.stringify({
        event: "process.unhandled_rejection",
        name: isError ? reason.name : typeof reason,
        code: typeof code === "string" ? code : undefined,
        stack: isError && typeof reason.stack === "string" ? reason.stack : undefined,
      }),
    );
  } catch {
    try {
      console.error(JSON.stringify({ event: "process.unhandled_rejection" }));
    } catch {
      // Never throw from the process-level handler.
    }
  }
}
