"use client";

import { CheckCircleIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ButtonLink } from "@/components/button-link";
import { Field, FormMessage, SubmitButton } from "@/components/form";
import type { GovernmentIdResult, GovernmentIdView } from "@/lib/account-types";
import { megabytes } from "@/lib/account-types";
import { errorMessage, post, postForm } from "@/lib/api";
import { shortDate } from "@/lib/dashboard-types";
import { fileInputClass, selectClass } from "../account-step";
import { useFilePreview } from "../use-file-preview";
import { normalizePhoto } from "./normalize-photo";

type Pending = NonNullable<GovernmentIdView["pending"]>;
type Saved = Extract<GovernmentIdResult, { outcome: "saved" }>;

const TYPES = ["image/jpeg", "image/png", "image/gif"];

function OnFile({ onFile }: { onFile: GovernmentIdView["onFile"] }) {
  const Icon = onFile.valid ? CheckCircleIcon : WarningCircleIcon;
  return (
    <div className="flex gap-3 rounded-lg border border-border bg-surface p-4">
      <Icon
        size={22}
        weight="fill"
        aria-hidden
        className={`mt-0.5 shrink-0 ${onFile.valid ? "text-emerald-700" : "text-brand"}`}
      />
      <div className="text-sm">
        <p className="font-semibold">
          {onFile.valid
            ? "A valid ID is on file"
            : onFile.expiresOn
              ? "The ID on file has expired"
              : "No valid ID is on file"}
        </p>
        <p className="mt-1 text-muted">
          {onFile.valid && onFile.expiresOn
            ? `It expires on ${shortDate(onFile.expiresOn)}. You can replace it with a newer one below.`
            : onFile.expiresOn
              ? `It expired on ${shortDate(onFile.expiresOn)}. A test can be ordered once a current ID is uploaded.`
              : "A test can be ordered once a current, unexpired ID is uploaded."}
        </p>
      </div>
    </div>
  );
}

function Done({ saved }: { saved: Saved }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-5 sm:p-7">
      <div className="flex gap-3">
        <CheckCircleIcon size={24} weight="fill" aria-hidden className="mt-0.5 shrink-0 text-emerald-700" />
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Your ID is on file</h2>
          <p className="mt-1 text-muted">
            {saved.expiresOn ? `It expires on ${shortDate(saved.expiresOn)}. ` : null}
            {saved.next === "picture"
              ? "Next, add a profile picture."
              : "Nothing else is needed."}
          </p>
        </div>
      </div>
      <div className="mt-6 flex flex-wrap gap-3">
        {saved.next === "picture" ? (
          <ButtonLink href="/account/picture">Add a Profile Picture</ButtonLink>
        ) : null}
        <ButtonLink href="/account" variant={saved.next === "picture" ? "secondary" : "primary"}>
          Back to My Account
        </ButtonLink>
      </div>
    </div>
  );
}

/** Classic govidconfirm.asp: the person reads the date off the card. */
function Expiry({
  pending,
  preview,
  onSaved,
  onStartOver,
}: {
  pending: Pending;
  preview: string | null;
  onSaved: (saved: Saved) => void;
  onStartOver: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | undefined>();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const expiresOn = String(data.get("expiresOn") ?? "");
    setError(null);
    setDateError(undefined);
    if (!expiresOn) {
      setDateError("Please enter the expiration date printed on your ID.");
      return;
    }
    setBusy(true);
    try {
      const result = await post<GovernmentIdResult>("/identity/government-id/expiry", {
        expiresOn,
        idNumber: String(data.get("idNumber") ?? ""),
      });
      if (result.outcome === "saved") onSaved(result);
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="rounded-lg border border-border bg-surface p-5 sm:p-7">
      <h2 className="text-lg font-semibold tracking-tight">One more step</h2>
      <p className="mt-2 max-w-[65ch] text-muted">
        {pending.reason === "no-template"
          ? "Your photo was received. This type of document is not read automatically, so please enter its expiration date."
          : "Your photo was received, but we could not read the expiration date from it. Please enter the date printed on your ID."}
      </p>
      <div className="mt-6 grid gap-6 sm:grid-cols-[minmax(0,1fr)_14rem] sm:items-start">
        <div className="grid gap-5">
          <Field
            label="Expiration Date"
            name="expiresOn"
            type="date"
            required
            error={dateError}
            hint="As printed on the ID you uploaded."
          />
          <Field
            label="ID Number"
            name="idNumber"
            type="text"
            maxLength={60}
            autoComplete="off"
            defaultValue={pending.idNumber}
            hint="Optional. Correct it if it was read wrong."
          />
        </div>
        {preview ? (
          // The browser's own copy of the photo: nothing is fetched.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={preview}
            alt="The photo of your ID that you uploaded"
            className="max-h-56 w-full rounded-md border border-border object-contain"
          />
        ) : null}
      </div>
      <div className="mt-6 grid gap-4 sm:max-w-sm">
        <FormMessage tone="error">{error}</FormMessage>
        <SubmitButton pending={busy} pendingLabel="Saving…">
          Save Expiration Date
        </SubmitButton>
        <button
          type="button"
          onClick={onStartOver}
          disabled={busy}
          className="justify-self-start text-sm underline hover:text-brand"
        >
          Upload a different photo
        </button>
      </div>
    </form>
  );
}

export function GovernmentIdForm({ view }: { view: GovernmentIdView }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | undefined>();
  const [typeError, setTypeError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(view.pending);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [preview, showPreview] = useFilePreview();

  function finish(result: Saved) {
    setSaved(result);
    // The dashboard and the order page read this again on their next visit.
    router.refresh();
  }

  if (saved) return <Done saved={saved} />;
  if (pending) {
    return (
      <Expiry
        pending={pending}
        preview={preview}
        onSaved={finish}
        onStartOver={() => {
          setPending(null);
          setFile(null);
          showPreview(null);
        }}
      />
    );
  }

  function pick(picked: File | null) {
    setError(null);
    setFileError(
      picked && !TYPES.includes(picked.type)
        ? "The picture has to be a JPG, PNG or GIF file."
        : picked && picked.size > view.maxBytes * 4
          ? "This picture is too large."
          : undefined,
    );
    setFile(picked);
    showPreview(picked);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const documentTypeId = String(new FormData(event.currentTarget).get("documentTypeId") ?? "");
    setError(null);
    setTypeError(documentTypeId ? undefined : "Please choose the type of document.");
    if (!file) setFileError("Please choose a picture of your ID.");
    if (!documentTypeId || !file || fileError) return;

    setBusy(true);
    try {
      // Upright and no larger than the reader needs; the original if that fails.
      const photo = await normalizePhoto(file);
      if (photo.size > view.maxBytes) {
        setFileError(`The picture can be ${megabytes(view.maxBytes)} at most.`);
        setBusy(false);
        return;
      }
      const body = new FormData();
      body.set("documentTypeId", documentTypeId);
      body.set("image", photo);
      const result = await postForm<GovernmentIdResult>("/identity/government-id", body);
      if (result.outcome === "saved") finish(result);
      else setPending({ reason: result.reason, idNumber: result.idNumber });
    } catch (caught) {
      setError(errorMessage(caught));
    }
    setBusy(false);
  }

  return (
    <>
      <OnFile onFile={view.onFile} />
      <section aria-labelledby="upload-title" className="mt-10">
        <h2 id="upload-title" className="text-lg font-semibold tracking-tight">
          Upload a photo of your ID
        </h2>
        <ul className="mt-3 max-w-[65ch] list-disc space-y-1.5 pl-5 text-sm text-muted">
          <li>Use a government issued photo ID, such as a driver license, passport or state ID.</li>
          <li>Lay the ID on a flat surface and fill the frame with it, all four corners inside the picture.</li>
          <li>Hold your camera straight above the ID, not at an angle.</li>
          <li>Avoid glare, flash reflections and shadows across the text.</li>
          <li>JPG, PNG or GIF, {megabytes(view.maxBytes)} at most.</li>
        </ul>
        {view.canUpload ? null : (
          <div className="mt-5">
            <FormMessage tone="error">
              Uploads are not available right now. Please try again later.
            </FormMessage>
          </div>
        )}
        <form onSubmit={submit} noValidate className="mt-6 grid gap-5 sm:max-w-md">
          <div>
            <label htmlFor="documentTypeId" className="mb-1.5 block text-sm font-medium">
              Document Type
            </label>
            <select
              id="documentTypeId"
              name="documentTypeId"
              defaultValue=""
              aria-invalid={typeError ? true : undefined}
              aria-describedby={typeError ? "documentTypeId-error" : undefined}
              onChange={() => setTypeError(undefined)}
              className={selectClass}
            >
              <option value="">Select...</option>
              {view.documentTypes.map((type) => (
                <option key={type.id} value={type.id}>
                  {type.label}
                </option>
              ))}
            </select>
            {typeError ? (
              <p id="documentTypeId-error" className="mt-1.5 text-sm text-brand-strong">
                {typeError}
              </p>
            ) : null}
          </div>
          <div>
            <label htmlFor="image" className="mb-1.5 block text-sm font-medium">
              Picture
            </label>
            <input
              id="image"
              type="file"
              accept={TYPES.join(",")}
              aria-invalid={fileError ? true : undefined}
              aria-describedby={fileError ? "image-error" : undefined}
              onChange={(event) => pick(event.target.files?.[0] ?? null)}
              className={fileInputClass}
            />
            {fileError ? (
              <p id="image-error" className="mt-1.5 text-sm text-brand-strong">
                {fileError}
              </p>
            ) : null}
            {preview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={preview}
                alt="The picture you chose"
                onError={() => showPreview(null)}
                className="mt-3 max-h-56 rounded-md border border-border object-contain"
              />
            ) : null}
          </div>
          <FormMessage tone="error">{error}</FormMessage>
          {busy ? (
            <FormMessage tone="notice">
              Reading your ID. This can take up to a minute, please keep this page open.
            </FormMessage>
          ) : null}
          <SubmitButton pending={busy || !view.canUpload} pendingLabel={busy ? "Uploading…" : "Upload Picture"}>
            Upload Picture
          </SubmitButton>
        </form>
      </section>
    </>
  );
}
