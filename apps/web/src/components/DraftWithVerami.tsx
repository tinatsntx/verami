import { useMemo, useState } from "react";

import {
  buildDraftOptions,
  type DraftGoal,
  type DraftLength,
  type DraftRequest,
  type DraftTone,
} from "../lib/suggestions";

type DraftWithVeramiProps = {
  matchName: string;
  interest?: string | null;
  lastMessage?: string | null;
  onInsert: (value: string) => void;
  onGenerateFromConcierge?: (request: DraftRequest) => Promise<string[]>;
  title?: string;
  subtitle?: string;
};

type DraftCard = {
  id: string;
  text: string;
};

function dedupe(values: string[]): string[] {
  const seen = new Set<string>();
  const output: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    if (!trimmed.length || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    output.push(trimmed);
  }
  return output;
}

export function DraftWithVerami({
  matchName,
  interest,
  lastMessage,
  onInsert,
  onGenerateFromConcierge,
  title = "Draft with Verami",
  subtitle = "Tell me your goal + vibe — I’ll give you 3 options in your voice. Nothing sends without you.",
}: DraftWithVeramiProps) {
  const [goal, setGoal] = useState<DraftGoal>("start");
  const [tone, setTone] = useState<DraftTone>("warm");
  const [length, setLength] = useState<DraftLength>("short");
  const [includeQuestion, setIncludeQuestion] = useState(true);
  const [input, setInput] = useState("");
  const [seed, setSeed] = useState(0);
  const [cards, setCards] = useState<DraftCard[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const request = useMemo<DraftRequest>(
    () => ({
      goal,
      tone,
      length,
      includeQuestion,
      matchName,
      interest,
      lastMessage,
      userIntent: input,
      seed,
    }),
    [goal, tone, length, includeQuestion, matchName, interest, lastMessage, input, seed],
  );

  const generateCards = async (nextSeed: number) => {
    setBusy(true);
    setError(null);
    const nextRequest: DraftRequest = { ...request, seed: nextSeed };

    try {
      let conciergeDrafts: string[] = [];
      if (onGenerateFromConcierge) {
        try {
          conciergeDrafts = await onGenerateFromConcierge(nextRequest);
        } catch {
          conciergeDrafts = [];
        }
      }

      const fallbackDrafts = buildDraftOptions(nextRequest);
      const merged = dedupe([...conciergeDrafts, ...fallbackDrafts]).slice(0, 3);
      setCards(
        merged.map((text, index) => ({
          id: `draft-${nextSeed}-${index}`,
          text,
        })),
      );
      if (merged.length < 3) {
        setError("Couldn’t generate all draft variants right now.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleGenerate = async () => {
    const nextSeed = seed + 1;
    setSeed(nextSeed);
    await generateCards(nextSeed);
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4">
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      <p className="text-xs text-slate-600">{subtitle}</p>

      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="space-y-1 text-xs font-semibold text-slate-600">
          Goal
          <select
            value={goal}
            onChange={(event) => setGoal(event.target.value as DraftGoal)}
            className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-xs font-medium text-slate-800"
          >
            <option value="start">Start</option>
            <option value="follow_up">Follow up</option>
            <option value="ask_them_out">Ask them out</option>
            <option value="make_plan">Make a plan</option>
            <option value="reschedule">Reschedule</option>
          </select>
        </label>

        <label className="space-y-1 text-xs font-semibold text-slate-600">
          Tone
          <select
            value={tone}
            onChange={(event) => setTone(event.target.value as DraftTone)}
            className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-xs font-medium text-slate-800"
          >
            <option value="warm">Warm</option>
            <option value="playful">Playful</option>
            <option value="direct">Direct</option>
          </select>
        </label>

        <label className="space-y-1 text-xs font-semibold text-slate-600">
          Length
          <select
            value={length}
            onChange={(event) => setLength(event.target.value as DraftLength)}
            className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-xs font-medium text-slate-800"
          >
            <option value="short">Short</option>
            <option value="medium">Medium</option>
          </select>
        </label>

        <label className="mt-5 inline-flex items-center gap-2 text-xs font-medium text-slate-700">
          <input
            type="checkbox"
            checked={includeQuestion}
            onChange={(event) => setIncludeQuestion(event.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-[var(--verami-color-primary)] focus:ring-[var(--verami-color-primary)]"
          />
          Include a question
        </label>
      </div>

      <label className="mt-3 block text-xs font-semibold text-slate-600" htmlFor="draft-with-verami-input">
        Optional context
      </label>
      <textarea
        id="draft-with-verami-input"
        rows={3}
        value={input}
        onChange={(event) => setInput(event.target.value)}
        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800"
        placeholder="Add context, e.g. ask for a low-pressure coffee plan this week."
      />

      <button
        type="button"
        onClick={() => void handleGenerate()}
        disabled={busy}
        className="mt-3 rounded-md bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
      >
        {busy ? "Generating…" : "Generate drafts"}
      </button>

      {cards.length ? (
        <div className="mt-3 space-y-2">
          {cards.map((card) => (
            <article key={card.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <p className="text-sm text-slate-800">{card.text}</p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => onInsert(card.text)}
                  className="rounded-md bg-[var(--verami-color-primary)] px-2.5 py-1 text-xs font-semibold text-white"
                >
                  Insert into message
                </button>
                <button
                  type="button"
                  onClick={() => void handleGenerate()}
                  disabled={busy}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-slate-400 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Try again
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : null}

      {error ? <p className="mt-2 text-xs text-rose-600">{error}</p> : null}
      <p className="mt-2 text-xs text-slate-500">Drafts only. You choose what gets sent.</p>
    </section>
  );
}
