/** What a caught value says, in a sentence a card can show: an error's own message, or the value itself as text. */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
