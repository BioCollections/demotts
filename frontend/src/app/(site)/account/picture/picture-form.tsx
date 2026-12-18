"use client";

import { CheckCircleIcon } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { brand } from "@/brand";
import { ButtonLink } from "@/components/button-link";
import { FormMessage, SubmitButton } from "@/components/form";
import type { PictureView } from "@/lib/account-types";
import { acceptOf, megabytes } from "@/lib/account-types";
import { errorMessage, postForm } from "@/lib/api";
import { fileInputClass } from "../account-step";
import { ProfilePicture } from "../profile-picture";
import { useFilePreview } from "../use-file-preview";

const uploadLabel = brand.id === "tts" ? "Upload Headshot" : "Upload Picture";
const KIND_WORDS = { jpg: "JPG", png: "PNG", gif: "GIF", pdf: "PDF" };

export function PictureForm({ view }: { view: PictureView }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [preview, showPreview] = useFilePreview();
  const [fileError, setFileError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const accept = acceptOf(view.kinds);
  const kinds = view.kinds.map((kind) => KIND_WORDS[kind]);
  const kindWords = `${kinds.slice(0, -1).join(", ")} or ${kinds.at(-1)}`;

  function pick(picked: File | null) {
    setError(null);
    setFileError(
      picked && !accept.split(",").includes(picked.type)
        ? `The picture has to be a ${kindWords} file.`
        : picked && picked.size > view.maxBytes
          ? `The picture can be ${megabytes(view.maxBytes)} at most.`
          : undefined,
    );
    setFile(picked);
    showPreview(picked);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!file) setFileError("Please choose a picture.");
    if (!file || fileError) return;
    setBusy(true);
    try {
      const body = new FormData();
      body.set("image", file);
      await postForm("/identity/picture", body);
      setSent(true);
      router.refresh();
    } catch (caught) {
      setError(errorMessage(caught));
    }
    setBusy(false);
  }

  if (sent) {
    return (
      <div className="rounded-lg border border-border bg-surface p-5 sm:p-7">
        <div className="flex gap-3">
          <CheckCircleIcon size={24} weight="fill" aria-hidden className="mt-0.5 shrink-0 text-emerald-700" />
          <div>
            <h2 className="text-lg font-semibold tracking-tight">Your picture was received</h2>
            <p className="mt-1 max-w-[60ch] text-muted">
              It is reviewed by our staff before it shows on your profile. Until then your profile
              keeps the picture it has now.
            </p>
          </div>
        </div>
        <div className="mt-6">
          <ButtonLink href="/account">Back to My Account</ButtonLink>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="flex items-center gap-5">
        <ProfilePicture size={112} expected={view.state !== "none"} />
        <p className="max-w-[45ch] text-sm text-muted">
          {view.state === "review"
            ? "A new picture is waiting for approval. Uploading another one replaces it."
            : view.state === "approved"
              ? "This is the picture on your profile. You can replace it below."
              : "Your profile has no picture yet."}
        </p>
      </div>
      <section aria-labelledby="upload-title" className="mt-10">
        <h2 id="upload-title" className="text-lg font-semibold tracking-tight">
          Upload a new picture
        </h2>
        <ul className="mt-3 max-w-[65ch] list-disc space-y-1.5 pl-5 text-sm text-muted">
          <li>Upload an image showing your face.</li>
          <li>The picture must be PG-13 in nature: no adult content or nudity.</li>
          <li>It does not show right away. It goes through an authorization process first.</li>
          <li>
            Your {brand.shortName} Clear ID needs a picture of at least 320 by 320 pixels.
          </li>
          <li>
            {kindWords}, {megabytes(view.maxBytes)} at most.
          </li>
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
            <label htmlFor="image" className="mb-1.5 block text-sm font-medium">
              Picture
            </label>
            <input
              id="image"
              type="file"
              accept={accept}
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
              // The browser's own copy of the chosen file: nothing is fetched.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={preview}
                alt="The picture you chose"
                onError={() => showPreview(null)}
                className="mt-3 size-40 rounded-lg border border-border object-cover"
              />
            ) : null}
          </div>
          <FormMessage tone="error">{error}</FormMessage>
          <SubmitButton pending={busy || !view.canUpload} pendingLabel={busy ? "Uploading…" : uploadLabel}>
            {uploadLabel}
          </SubmitButton>
        </form>
      </section>
    </>
  );
}
