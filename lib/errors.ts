/**
 * An error whose message is written for the owner and safe to show as is (e.g. "The AI
 * service is busy"). Any other unexpected error reaches the client only as a generic line;
 * its detail stays in the server log (lib/http.ts errorResponse).
 */
export class PublicError extends Error {
  constructor(
    message: string,
    public status = 503,
  ) {
    super(message);
  }
}
