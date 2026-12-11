import { SaveTimeoutError } from "../../services/dataService";

/** What to tell the player when a save fails, naming the button to tap again. */
export function saveErrorMessage(err: unknown, buttonLabel: string): string {
  if (err instanceof SaveTimeoutError) {
    return `Couldn't reach the server, so this may not have saved. Check your connection and tap ${buttonLabel} again. Trying again won't save it twice.`;
  }
  return `Couldn't save. Please tap ${buttonLabel} again.`;
}
