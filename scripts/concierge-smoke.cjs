#!/usr/bin/env node

const baseUrl =
  (process.env.CONCIERGE_SMOKE_BASE_URL || process.env.API_BASE_URL || "http://127.0.0.1:4000").replace(
    /\/+$/,
    "",
  );
const token = process.env.CONCIERGE_SMOKE_TOKEN;

if (!token) {
  console.error("Missing CONCIERGE_SMOKE_TOKEN.");
  process.exit(1);
}

const headers = {
  "Content-Type": "application/json",
  Authorization: `Bearer ${token}`,
};

const parseJson = async (response) => {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
};

const postTurn = async (payload) => {
  const response = await fetch(`${baseUrl}/v1/concierge/turn`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  const body = await parseJson(response);
  return { response, body };
};

const buildAnswer = (question) => {
  if (!question || typeof question.kind !== "string") {
    return { kind: "single", choice: "Yes" };
  }
  if (question.kind === "bestworst") {
    const [first, second] = Array.isArray(question.choices) ? question.choices : [];
    return {
      kind: "bestworst",
      most: first || "Option A",
      least: second || first || "Option B",
    };
  }
  if (question.kind === "triad") {
    return { kind: "triad", choice: "A" };
  }
  const choice = Array.isArray(question.choices) ? question.choices[0] : "Yes";
  return { kind: "single", choice: choice || "Yes" };
};

const run = async () => {
  const health = await fetch(`${baseUrl}/healthz`);
  console.log("healthz", health.status);

  const start = await postTurn({ event: { type: "start" }, metadata: { client: "smoke" } });
  console.log("start", start.response.status, start.body.requestId || "");
  if (!start.response.ok) {
    console.error(start.body);
    process.exit(1);
  }
  const firstQuestion = start.body.turn?.question;
  if (!firstQuestion) {
    console.error("No question returned on start.", start.body.turn?.type);
    process.exit(1);
  }

  const skip = await postTurn({
    stateToken: start.body.stateToken,
    event: { type: "skip", questionId: firstQuestion.id },
    metadata: { client: "smoke" },
  });
  console.log("skip", skip.response.status, skip.body.requestId || "");
  if (!skip.response.ok) {
    console.error(skip.body);
    process.exit(1);
  }
  const nextQuestion = skip.body.turn?.question;
  if (!nextQuestion) {
    console.error("No question returned after skip.", skip.body.turn?.type);
    process.exit(1);
  }

  const answer = await postTurn({
    stateToken: skip.body.stateToken,
    event: {
      type: "answer",
      questionId: nextQuestion.id,
      value: buildAnswer(nextQuestion),
    },
    metadata: { client: "smoke" },
  });
  console.log("answer", answer.response.status, answer.body.requestId || "");
  if (!answer.response.ok) {
    console.error(answer.body);
    process.exit(1);
  }
  console.log("done", answer.body.turn?.type, `confidence=${answer.body.confidence?.overall}`);
};

run().catch((error) => {
  console.error("smoke failed", error);
  process.exit(1);
});
