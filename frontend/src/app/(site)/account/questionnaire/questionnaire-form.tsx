"use client";

import { CheckCircleIcon, InfoIcon, WarningIcon } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { brand } from "@/brand";
import { ButtonLink } from "@/components/button-link";
import { FormMessage, SubmitButton } from "@/components/form";
import type { AnswerInput, Language, Question, QuestionnaireView } from "@/lib/account-types";
import { megabytes } from "@/lib/account-types";
import { ApiError, errorMessage, postForm } from "@/lib/api";
import { shortDate } from "@/lib/dashboard-types";
import { fileInputClass, selectClass } from "../account-step";

type Special = "not-applicable" | "none";
type Entry = { text: string; optionIds: number[]; special: Special | null };

// The wording of classic mhq.asp, which shows Spanish to accounts whose
// country's language is Spanish.
const WORDS: Record<
  Language,
  {
    none: string;
    notApplicable: string;
    select: string;
    save: string;
    saving: string;
    accept: string;
    attach: string;
    attachHint: (size: string) => string;
    notice: string;
    read: string;
    missing: string;
    incomplete: string;
    notAccepted: string;
    fileTooLarge: (size: string) => string;
    fileType: string;
  }
> = {
  en: {
    none: "None",
    notApplicable: "N/A",
    select: "Select...",
    save: "Save Medical History Questionnaire",
    saving: "Saving your questionnaire…",
    accept:
      "I have read and understood the HIPAA Notice of Information Practices and Privacy Statement",
    attach: "Picture of documentation of your treatment (optional)",
    attachHint: (size) => `JPG, PNG or PDF, ${size} at most.`,
    notice: "HIPAA Notice",
    read: "Please read the notice below, then confirm it with the box under it.",
    missing: "Please answer this question.",
    incomplete: "Please answer every question.",
    notAccepted: "Please confirm that you have read the notice.",
    fileTooLarge: (size) => `The file can be ${size} at most.`,
    fileType: "The file has to be a JPG, PNG or PDF.",
  },
  es: {
    none: "Ninguno",
    notApplicable: "N/A No Aplica",
    select: "Seleccione...",
    save: "Guardar Cuestionario de Historia Médica",
    saving: "Guardando su cuestionario…",
    accept:
      "He leído y entendido el Aviso de Prácticas de Información y Declaración de Privacidad de HIPAA",
    attach: "Suba documentación de su tratamiento (opcional)",
    attachHint: (size) => `JPG, PNG o PDF, ${size} como máximo.`,
    notice: "Aviso de HIPAA",
    read: "Por favor lea el aviso a continuación y confírmelo con la casilla que aparece debajo.",
    missing: "Por favor responda esta pregunta.",
    incomplete: "Por favor responda todas las preguntas.",
    notAccepted: "Por favor confirme que ha leído el aviso.",
    fileTooLarge: (size) => `El archivo puede tener ${size} como máximo.`,
    fileType: "El archivo debe ser JPG, PNG o PDF.",
  },
};

// Classic mhq.asp ties a few questions together by their ids in the mhq2
// table. Choosing the option answers the follow-up question with "N/A".
const ANSWERS_FOLLOW_UP = [
  { question: 15, option: 15, followUp: 16 },
  { question: 19, option: 17, followUp: 20 },
];
/** Choosing the option empties the follow-up question, to be answered. */
const REOPENS_FOLLOW_UP = [{ question: 19, option: 16, followUp: 20 }];

/** What classic shows in a dialog when the option is chosen. */
const NOTES: { question: number; option: number; tone: "warning" | "note"; text: ReactNode }[] = [
  {
    question: 19,
    option: 16,
    tone: "warning",
    text: (
      <>
        Only select this option if you have been diagnosed as HIV positive. Do NOT select this
        option if you have tested false positive in the past. For persons who are HIV positive,
        your status will remain NOT CLEARED, even if your viral load is undetected. However, your
        Gold Standard Panel will include an HIV Viral Load that can be shared with partners,
        producers, agents, etc. to determine relative risk.
      </>
    ),
  },
  {
    question: 12,
    option: 1,
    tone: "note",
    text: (
      <>
        If you have EVER had Syphilis your Treponema Antibody usually remains positive for life,
        even after treatment. In order to clear the result, you must provide proof that you were
        appropriately treated for the infection. Please submit proof of treatment in advance, the
        records can be emailed to{" "}
        <a href={`mailto:${brand.email}`} className="underline">
          {brand.email}
        </a>
        .
      </>
    ),
  },
  {
    question: 23,
    option: 31,
    tone: "warning",
    text: (
      <>
        If you have EVER had Hep C or tested positive for Hep C antibodies (even a false
        positive), then an HCV PCR NAT test will be added to your Gold Standard Panel. The HCV NAT
        tests for any copies of the virus in your blood and will automatically be included in
        your panel for an additional $35. The HCV NAT takes place on WEDNESDAYS at our Miami lab.
        Samples must be collected on Monday (at a draw facility), or Tuesday (at a{" "}
        {brand.shortName} office), to allow sufficient transit time to reach the Miami lab by
        Wednesday morning. Lab results will be released on Wednesdays at approximately 8pm EST.
      </>
    ),
  },
];

const isText = (question: Question) => question.kind === "text" || question.kind === "long-text";

const answered = (entry: Entry) =>
  entry.special !== null || entry.text.trim() !== "" || entry.optionIds.length > 0;

const textClass =
  "block w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground " +
  "outline-none focus:border-brand focus:ring-2 focus:ring-brand/25 " +
  "aria-[invalid=true]:border-brand disabled:bg-background disabled:text-muted";

function Note({ tone, children }: { tone: "warning" | "note"; children: ReactNode }) {
  const Icon = tone === "warning" ? WarningIcon : InfoIcon;
  return (
    <div
      role="status"
      className={
        "mt-3 flex gap-3 rounded-md border p-3 text-sm " +
        (tone === "warning" ? "border-brand/40 bg-brand/5" : "border-border bg-background")
      }
    >
      <Icon size={20} weight="fill" aria-hidden className="mt-0.5 shrink-0 text-brand" />
      <p>
        <span className="font-semibold">{tone === "warning" ? "Warning. " : "Please note. "}</span>
        {children}
      </p>
    </div>
  );
}

/** The questionnaire on file, with nothing to change until it expires. */
function OnFile({ view }: { view: QuestionnaireView }) {
  return (
    <>
      <div className="flex gap-3 rounded-lg border border-border bg-surface p-4">
        <CheckCircleIcon size={22} weight="fill" aria-hidden className="mt-0.5 shrink-0 text-emerald-700" />
        <div className="text-sm">
          <p className="font-semibold">Your questionnaire is completed</p>
          <p className="mt-1 text-muted">
            {view.date ? `It expires on ${shortDate(view.date)}. ` : null}
            You will be asked to fill it in again once it has expired.
          </p>
        </div>
      </div>
      {/* The answers show only when they can be read back. */}
      {view.questions.some((question) => question.answer?.text) ? (
        <dl className="mt-8 grid gap-6">
          {view.questions.map((question) => (
            <div key={question.id}>
              <dt className="font-medium">{question.text}</dt>
              <dd className="mt-1 whitespace-pre-line text-muted">
                {question.answer?.text || "No answer"}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {view.attachment.onFile ? (
        <p className="mt-6 text-sm text-muted">Documentation of treatment was uploaded with it.</p>
      ) : null}
      <div className="mt-8">
        <ButtonLink href="/account" variant="secondary">
          Back to My Account
        </ButtonLink>
      </div>
    </>
  );
}

export function QuestionnaireForm({
  view,
  statement,
}: {
  view: QuestionnaireView;
  /** The HIPAA notice, in the questionnaire's language. */
  statement: ReactNode;
}) {
  const router = useRouter();
  const words = WORDS[view.language];
  const form = useRef<HTMLFormElement>(null);
  const [entries, setEntries] = useState<Record<number, Entry>>(() =>
    Object.fromEntries(
      view.questions.map((question) => [
        question.id,
        { text: "", optionIds: [], special: question.preset } satisfies Entry,
      ]),
    ),
  );
  const [accepted, setAccepted] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (view.status === "valid") return <OnFile view={view} />;

  const update = (id: number, change: Partial<Entry>) =>
    setEntries((current) => ({ ...current, [id]: { ...current[id], ...change } }));

  function choose(question: Question, optionIds: number[]) {
    setEntries((current) => {
      const next = { ...current, [question.id]: { ...current[question.id], optionIds } };
      for (const rule of ANSWERS_FOLLOW_UP) {
        const target = view.questions.find(({ id }) => id === rule.followUp);
        if (rule.question !== question.id || !optionIds.includes(rule.option) || !target) continue;
        // A follow-up without an N/A box is answered with the words instead.
        next[target.id] = target.notApplicable
          ? { text: "", optionIds: [], special: "not-applicable" }
          : { text: words.notApplicable, optionIds: [], special: null };
      }
      for (const rule of REOPENS_FOLLOW_UP) {
        if (rule.question === question.id && optionIds.includes(rule.option) && next[rule.followUp]) {
          next[rule.followUp] = { text: "", optionIds: [], special: null };
        }
      }
      return next;
    });
  }

  function pickFile(picked: File | null) {
    setFileError(null);
    if (picked && picked.size > view.attachment.maxBytes) {
      setFileError(words.fileTooLarge(megabytes(view.attachment.maxBytes)));
    } else if (picked && !["image/jpeg", "image/png", "application/pdf"].includes(picked.type)) {
      setFileError(words.fileType);
    }
    setFile(picked);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setChecked(true);
    setError(null);
    const missing = view.questions.find((question) => !answered(entries[question.id]));
    if (!accepted) {
      setError(words.notAccepted);
      form.current?.querySelector<HTMLElement>("#accepted")?.focus();
      return;
    }
    if (missing) {
      setError(words.incomplete);
      form.current?.querySelector<HTMLElement>(`[data-question="${missing.id}"]`)?.focus();
      return;
    }
    if (fileError) return;

    const answers: AnswerInput[] = view.questions.map((question) => {
      const entry = entries[question.id];
      if (entry.special) return { questionId: question.id, special: entry.special };
      return isText(question)
        ? { questionId: question.id, text: entry.text.trim() }
        : { questionId: question.id, optionIds: entry.optionIds };
    });
    const body = new FormData();
    body.set("answers", JSON.stringify(answers));
    body.set("accepted", "true");
    if (file) body.set("attachment", file);

    setPending(true);
    try {
      await postForm("/questionnaire", body);
      router.replace("/account");
      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof ApiError && caught.code === "MHQ_INCOMPLETE"
          ? words.incomplete
          : errorMessage(caught),
      );
      setPending(false);
    }
  }

  return (
    <form ref={form} onSubmit={submit} noValidate>
      {view.status === "expired" ? (
        <FormMessage tone="notice">
          Your questionnaire expired{view.date ? ` on ${shortDate(view.date)}` : ""}. Please fill
          it in again. A test can be ordered once it is saved.
        </FormMessage>
      ) : null}
      {view.canSave ? null : (
        <div className="mt-4">
          <FormMessage tone="error">
            The questionnaire cannot be saved right now. Please try again later.
          </FormMessage>
        </div>
      )}

      <section aria-labelledby="notice-title" className="mt-6">
        <h2 id="notice-title" className="text-lg font-semibold tracking-tight">
          {words.notice}
        </h2>
        <p className="mt-2 text-muted">{words.read}</p>
        <div
          tabIndex={0}
          lang={view.language}
          className="prose mt-4 max-h-[24rem] overflow-y-auto rounded-md border border-border bg-surface p-4 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:p-5"
        >
          {statement}
        </div>
        <label className="mt-4 flex items-start gap-3 text-sm font-medium">
          <input
            id="accepted"
            type="checkbox"
            checked={accepted}
            onChange={(event) => setAccepted(event.target.checked)}
            aria-invalid={checked && !accepted ? true : undefined}
            className="mt-0.5 size-4 shrink-0 accent-(--brand)"
          />
          {words.accept}
        </label>
        {checked && !accepted ? (
          <p className="mt-1.5 text-sm text-brand-strong">{words.notAccepted}</p>
        ) : null}
      </section>

      <ol className="mt-10 grid gap-8">
        {view.questions.map((question, index) => {
          const entry = entries[question.id];
          const missing = checked && !answered(entry);
          const labelId = `question-${question.id}`;
          const notes = NOTES.filter(
            (note) => note.question === question.id && entry.optionIds.includes(note.option),
          );
          return (
            <li key={question.id}>
              <p id={labelId} className="font-medium">
                <span className="tabular-nums text-muted">{index + 1}. </span>
                {question.text}
              </p>
              <div className="mt-2">
                {isText(question) ? (
                  <>
                    {question.kind === "long-text" ? (
                      <textarea
                        rows={3}
                        maxLength={1000}
                        data-question={question.id}
                        aria-labelledby={labelId}
                        aria-invalid={missing ? true : undefined}
                        disabled={entry.special !== null}
                        value={entry.special ? "" : entry.text}
                        onChange={(event) => update(question.id, { text: event.target.value })}
                        className={textClass}
                      />
                    ) : (
                      <input
                        type="text"
                        maxLength={1000}
                        data-question={question.id}
                        aria-labelledby={labelId}
                        aria-invalid={missing ? true : undefined}
                        disabled={entry.special !== null}
                        value={entry.special ? "" : entry.text}
                        onChange={(event) => update(question.id, { text: event.target.value })}
                        className={textClass}
                      />
                    )}
                    {question.notApplicable || question.none ? (
                      <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2 text-sm">
                        {(
                          [
                            ["not-applicable", question.notApplicable, words.notApplicable],
                            ["none", question.none, words.none],
                          ] as const
                        ).map(([special, offered, word]) =>
                          offered ? (
                            <label key={special} className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={entry.special === special}
                                onChange={(event) =>
                                  update(question.id, {
                                    special: event.target.checked ? special : null,
                                    text: "",
                                  })
                                }
                                className="size-4 accent-(--brand)"
                              />
                              {word}
                            </label>
                          ) : null,
                        )}
                      </div>
                    ) : null}
                  </>
                ) : question.kind === "choice" ? (
                  <select
                    data-question={question.id}
                    aria-labelledby={labelId}
                    aria-invalid={missing ? true : undefined}
                    value={entry.optionIds[0] ?? ""}
                    onChange={(event) =>
                      choose(question, event.target.value ? [Number(event.target.value)] : [])
                    }
                    className={`${selectClass} sm:max-w-sm`}
                  >
                    <option value="">{words.select}</option>
                    {question.options.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.text}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div
                    role="group"
                    aria-labelledby={labelId}
                    className="grid gap-2 text-sm sm:grid-cols-2"
                  >
                    {question.options.map((option, optionIndex) => (
                      <label key={option.id} className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          data-question={optionIndex === 0 ? question.id : undefined}
                          checked={entry.optionIds.includes(option.id)}
                          onChange={(event) =>
                            choose(
                              question,
                              event.target.checked
                                ? [...entry.optionIds, option.id]
                                : entry.optionIds.filter((id) => id !== option.id),
                            )
                          }
                          className="size-4 accent-(--brand)"
                        />
                        {option.text}
                      </label>
                    ))}
                  </div>
                )}
              </div>
              {missing ? <p className="mt-1.5 text-sm text-brand-strong">{words.missing}</p> : null}
              {notes.map((note) => (
                <Note key={note.option} tone={note.tone}>
                  {note.text}
                </Note>
              ))}
              {question.id === view.attachment.afterQuestionId ? (
                <div className="mt-5">
                  <label htmlFor="attachment" className="mb-1.5 block text-sm font-medium">
                    {words.attach}
                  </label>
                  <input
                    id="attachment"
                    type="file"
                    accept="image/jpeg,image/png,application/pdf"
                    aria-invalid={fileError ? true : undefined}
                    aria-describedby="attachment-help"
                    onChange={(event) => pickFile(event.target.files?.[0] ?? null)}
                    className={fileInputClass}
                  />
                  <p
                    id="attachment-help"
                    className={`mt-1.5 text-sm ${fileError ? "text-brand-strong" : "text-muted"}`}
                  >
                    {fileError ?? words.attachHint(megabytes(view.attachment.maxBytes))}
                  </p>
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>

      <div className="mt-10 grid gap-4 sm:max-w-sm">
        <FormMessage tone="error">{error}</FormMessage>
        <SubmitButton pending={pending || !view.canSave} pendingLabel={pending ? words.saving : words.save}>
          {words.save}
        </SubmitButton>
      </div>
    </form>
  );
}
