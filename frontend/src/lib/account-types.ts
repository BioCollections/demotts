/**
 * What the questionnaire, government ID, picture and Clear ID routes answer
 * (backend/src/mhq and backend/src/identity).
 */

export type Language = "en" | "es";

export type Question = {
  id: number;
  text: string;
  kind: "text" | "long-text" | "choice" | "multiple";
  options: { id: number; text: string }[];
  notApplicable: boolean;
  none: boolean;
  /** The answer on file, when the questionnaire has not expired. */
  answer: { text: string; optionIds: number[] } | null;
  preset: "not-applicable" | null;
};

export type QuestionnaireView = {
  status: "valid" | "expired" | "none";
  date: string | null;
  language: Language;
  canSave: boolean;
  questions: Question[];
  attachment: { afterQuestionId: number; onFile: boolean; maxBytes: number };
};

export type AnswerInput = {
  questionId: number;
  text?: string;
  optionIds?: number[];
  special?: "not-applicable" | "none";
};

export type GovernmentIdView = {
  onFile: { expiresOn: string | null; valid: boolean };
  documentTypes: { id: number; label: string }[];
  canUpload: boolean;
  pending: { reason: "no-expiry" | "no-template"; idNumber: string } | null;
  maxBytes: number;
};

export type GovernmentIdResult =
  | { outcome: "saved"; expiresOn: string | null; next: "picture" | "dashboard" }
  | { outcome: "needs-expiry"; reason: "no-expiry" | "no-template"; idNumber: string };

export type PictureView = {
  state: "none" | "review" | "approved";
  canUpload: boolean;
  maxBytes: number;
  kinds: ("jpg" | "png" | "gif" | "pdf")[];
};

export type ClearIdView = {
  status: "none" | "requested" | "ready" | "installed";
  canRequest: boolean;
  problem: "no-picture" | "picture-too-small" | "unavailable" | null;
  picture: { width: number; height: number } | null;
  minPixels: number;
};

const MIME = { jpg: "image/jpeg", png: "image/png", gif: "image/gif", pdf: "application/pdf" };

/** The accept attribute for a file input that takes these kinds. */
export const acceptOf = (kinds: (keyof typeof MIME)[]) => kinds.map((kind) => MIME[kind]).join(",");

/** 5242880 as "5 MB". */
export const megabytes = (bytes: number) => `${Math.round(bytes / 1024 / 1024)} MB`;

/** What GET /api/account/activation answers (backend/src/activation). */
export type ActivationView = {
  activated: boolean;
  email: string;
  /** The mobile number on file; null when there is none that can be texted. */
  phone: string | null;
  /** Which ways a code can be sent right now. */
  channels: { email: boolean; phone: boolean };
  emailsLeft: number;
};

export type ActivationChannel = "email" | "phone";

export type ActivationSent = {
  activated: boolean;
  sentTo?: string;
  view: ActivationView;
};
