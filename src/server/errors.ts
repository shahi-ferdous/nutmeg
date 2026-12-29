/**
 * An error whose message is safe to show to the person who triggered it.
 *
 * `runAction` (src/lib/result.ts) shows `userMessage` as-is and logs it as a
 * warning; any other error is logged in full and shown as a generic failure.
 */
export class UserError extends Error {
  readonly userMessage: string;

  constructor(userMessage: string) {
    super(userMessage);
    this.name = "UserError";
    this.userMessage = userMessage;
  }
}
