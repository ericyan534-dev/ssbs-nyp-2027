// Mail is issued to one mailbox per job, including verification and resend jobs.
export function isSingleMailbox(address: string) {
  return /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(address);
}
