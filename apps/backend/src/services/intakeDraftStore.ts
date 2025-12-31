import type { IntakeDraftInput, IntakeSubmitInput } from "../schemas/intake";

type DraftRecord = { draft: IntakeDraftInput; updatedAt: string };
type SubmissionRecord = { submission: IntakeSubmitInput; submittedAt: string };

const drafts = new Map<string, DraftRecord>();
const submissions = new Map<string, SubmissionRecord>();

const normalizeEmail = (email: string) => email.trim().toLowerCase();

export const intakeDraftStore = {
  getDraft(email: string): DraftRecord | null {
    return drafts.get(normalizeEmail(email)) ?? null;
  },
  saveDraft(email: string, draft: IntakeDraftInput): DraftRecord {
    const updatedAt = new Date().toISOString();
    const record = { draft, updatedAt };
    drafts.set(normalizeEmail(email), record);
    return record;
  },
  deleteDraft(email: string): void {
    drafts.delete(normalizeEmail(email));
  },
  saveSubmission(email: string, submission: IntakeSubmitInput): SubmissionRecord {
    const submittedAt = new Date().toISOString();
    const record = { submission, submittedAt };
    const normalized = normalizeEmail(email);
    submissions.set(normalized, record);
    drafts.delete(normalized);
    return record;
  },
  getSubmission(email: string): SubmissionRecord | null {
    return submissions.get(normalizeEmail(email)) ?? null;
  },
  deleteSubmission(email: string): void {
    submissions.delete(normalizeEmail(email));
  },
  clear(email: string): void {
    const normalized = normalizeEmail(email);
    drafts.delete(normalized);
    submissions.delete(normalized);
  },
};
