export const messagePageSize = 100;
export function messagePageOffset(page?: string) {
  const number = Number(page);
  return Number.isSafeInteger(number) && number >= 1 && number <= 1000
    ? (number - 1) * messagePageSize
    : 0;
}

export function selectConversation<
  T extends { id: string; job_id: string; applicant_id: string },
>(threads: T[], target: { id?: string; job?: string; applicant?: string }) {
  if (target.id) return threads.find((thread) => thread.id === target.id);
  if (target.job) {
    const matching = threads.filter(
      (thread) =>
        thread.job_id === target.job &&
        (!target.applicant || thread.applicant_id === target.applicant),
    );
    return matching.length === 1 ? matching[0] : undefined;
  }
  return threads[0];
}
