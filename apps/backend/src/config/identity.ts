import { getOptionalEnv } from "../shared/env.js";

export const identityConfig = {
  provider: "persona",
  persona: {
    apiKey: getOptionalEnv("PERSONA_API_KEY"),
    inquiryTemplateId: getOptionalEnv("PERSONA_INQUIRY_TEMPLATE_ID"),
  },
};
