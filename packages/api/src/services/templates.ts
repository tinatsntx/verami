import { prisma } from "../lib/prisma";

export async function renderTemplate(key: string, params: Record<string, string> = {}) {
  const template = await prisma.messageTemplate.findUnique({ where: { key } });
  if (!template || template.status === "disabled") {
    throw new Error("TEMPLATE_NOT_FOUND_OR_DISABLED");
  }
  let body = template.body;
  for (const [paramKey, value] of Object.entries(params)) {
    const safeValue = String(value);
    body = body.replace(new RegExp(`{${paramKey}}`, "g"), safeValue);
  }
  return body;
}
