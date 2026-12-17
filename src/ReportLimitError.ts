export class ReportLimitError extends Error {
  constructor() { super('Report exceeds 256 KiB. Use a shorter trace.'); }
}
