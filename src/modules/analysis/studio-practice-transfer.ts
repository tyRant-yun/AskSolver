// An explicit Range Studio → Practice jump stays in this renderer. Only
// the one-use selection id enters navigation history. Never persist a pair
// in a URL, restore an expired selection, or transfer answers to the bot.
export type PracticeRangeInput = { snapshot: string; board: string };
let offer: { ticket: string; value: PracticeRangeInput } | undefined;
export function offerPractice(value: PracticeRangeInput) {
  const ticket = crypto.randomUUID();
  offer = { ticket, value };
  return ticket;
}
export function takePractice(ticket: string) {
  if (offer?.ticket !== ticket) return;
  const value = offer.value;
  offer = undefined;
  return value;
}
