import { useEffect, useMemo, useState } from "react";

import { buildConversationPromptAnswers, type PromptAnswerContext } from "../lib/suggestions";

export type ConversationPromptId = "weekend" | "firstDate" | "greenFlags";

type PromptSlot = {
  id: ConversationPromptId;
  prompt: string;
  answer: string;
};

type ConversationPromptsProps = {
  storageKey: string;
  context: PromptAnswerContext;
  onAnsweredCountChange?: (count: number) => void;
};

const PROMPT_OPTIONS: Record<ConversationPromptId, string[]> = {
  weekend: [
    "My perfect weekend looks like…",
    "A weekend I never get tired of…",
    "A Sunday that resets me…",
  ],
  firstDate: [
    "A first date I actually enjoy…",
    "A first date that feels easy to me…",
    "The best first date energy is…",
  ],
  greenFlags: [
    "Green flags I look for…",
    "What instantly makes me feel safe…",
    "Traits that make me lean in…",
  ],
};

function defaultSlots(): PromptSlot[] {
  return [
    { id: "weekend", prompt: PROMPT_OPTIONS.weekend[0], answer: "" },
    { id: "firstDate", prompt: PROMPT_OPTIONS.firstDate[0], answer: "" },
    { id: "greenFlags", prompt: PROMPT_OPTIONS.greenFlags[0], answer: "" },
  ];
}

function parseStoredSlots(raw: string | null): PromptSlot[] | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as PromptSlot[];
    if (!Array.isArray(parsed) || parsed.length !== 3) {
      return null;
    }
    return parsed.map((slot) => {
      const promptOptions = PROMPT_OPTIONS[slot.id];
      const prompt = typeof slot.prompt === "string" && slot.prompt.trim().length ? slot.prompt : promptOptions[0];
      return {
        id: slot.id,
        prompt,
        answer: typeof slot.answer === "string" ? slot.answer : "",
      };
    });
  } catch {
    return null;
  }
}

export function ConversationPrompts({ storageKey, context, onAnsweredCountChange }: ConversationPromptsProps) {
  const [slots, setSlots] = useState<PromptSlot[]>(() => defaultSlots());
  const [generatedNotice, setGeneratedNotice] = useState<string | null>(null);

  useEffect(() => {
    const stored = parseStoredSlots(localStorage.getItem(storageKey));
    setSlots(stored ?? defaultSlots());
  }, [storageKey]);

  useEffect(() => {
    localStorage.setItem(storageKey, JSON.stringify(slots));
    if (onAnsweredCountChange) {
      const count = slots.filter((slot) => slot.answer.trim().length > 0).length;
      onAnsweredCountChange(count);
    }
  }, [onAnsweredCountChange, slots, storageKey]);

  const answeredCount = useMemo(
    () => slots.filter((slot) => slot.answer.trim().length > 0).length,
    [slots],
  );

  const handlePromptChange = (id: ConversationPromptId, prompt: string) => {
    setGeneratedNotice(null);
    setSlots((current) =>
      current.map((slot) => (slot.id === id ? { ...slot, prompt } : slot)),
    );
  };

  const handleAnswerChange = (id: ConversationPromptId, answer: string) => {
    setGeneratedNotice(null);
    setSlots((current) =>
      current.map((slot) => (slot.id === id ? { ...slot, answer } : slot)),
    );
  };

  const generateAnswers = () => {
    const generated = buildConversationPromptAnswers(context);
    setSlots((current) =>
      current.map((slot) => ({
        ...slot,
        answer:
          slot.id === "weekend"
            ? generated.weekend
            : slot.id === "firstDate"
              ? generated.firstDate
              : generated.greenFlags,
      })),
    );
    setGeneratedNotice("Generated draft answers are ready. Edit as needed before saving.");
  };

  return (
    <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Conversation Prompts</h2>
          <p className="text-sm text-slate-700">
            Add a little personality so conversations start easier.
          </p>
        </div>
        <span className="text-xs font-medium text-slate-500">{answeredCount}/3 answered</span>
      </div>

      <button
        type="button"
        onClick={generateAnswers}
        className="mt-3 rounded-xl border border-indigo-300 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
      >
        Generate prompt answers with Verami
      </button>
      {generatedNotice ? <p className="mt-2 text-xs text-emerald-700">{generatedNotice}</p> : null}

      <div className="mt-4 space-y-4">
        {slots.map((slot) => (
          <div key={slot.id} className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500" htmlFor={`${slot.id}-prompt`}>
              Prompt
            </label>
            <select
              id={`${slot.id}-prompt`}
              value={slot.prompt}
              onChange={(event) => handlePromptChange(slot.id, event.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
            >
              {PROMPT_OPTIONS[slot.id].map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>

            <label
              className="mt-3 block text-xs font-semibold uppercase tracking-wide text-slate-500"
              htmlFor={`${slot.id}-answer`}
            >
              Your answer
            </label>
            <textarea
              id={`${slot.id}-answer`}
              rows={3}
              value={slot.answer}
              onChange={(event) => handleAnswerChange(slot.id, event.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
              placeholder={slot.prompt}
            />
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-slate-500">Saved on this device for your account.</p>
    </article>
  );
}
