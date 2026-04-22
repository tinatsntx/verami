import { postJSON } from "./http";

export type ReportTargetType = "profile" | "message";

type ReportResponse = {
  ok: boolean;
  reportId?: string;
  caseId?: string;
  severity?: string;
  reference?: string;
  message?: string;
};

export async function submitReport(input: {
  targetType: ReportTargetType;
  targetId: string;
  reason: string;
  details?: string;
}) {
  const payload = await postJSON<ReportResponse>("/v1/reports", input);
  if (!payload.ok) {
    throw new Error("Unable to submit report.");
  }
  return payload;
}
