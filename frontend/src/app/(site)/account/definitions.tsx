import { CaretDownIcon } from "@phosphor-icons/react/ssr";
import { brand } from "@/brand";

const person = brand.id === "tts" ? "talent" : "customer";

// Wording from the classic dashboard (tdash.asp, "Definitions").
const TESTS = [
  "HIV",
  "HBsAg",
  "Anti-HCV",
  "Chlamydia / Gonorrhea",
  "RPR (Syphilis)",
  "Treponema pallidium Antibody",
  "Trichomonas Vaginalis",
];

const METHODS: [string, string][] = [
  [
    "HIV",
    "The APTIMA HIV-1 RNA Qualitative Assay is an in vitro nucleic acid assay system for the detection of human immunodeficiency virus (HIV-1) in human plasma and serum. It is intended for use as an aid in the diagnosis of HIV-1 infection, including acute or primary infection. Presence of HIV-1 RNA in the plasma or serum of patients without antibodies to HIV-1 is indicative of acute or primary HIV-1 infection.",
  ],
  [
    "Chlamydia / Gonorrhea",
    "The APTIMA Combo 2 Assay is a target amplification nucleic acid probe test that utilizes target capture for the in vitro qualitative detection and differentiation of ribosomal RNA (rRNA) from Chlamydia trachomatis (CT) and/or Neisseria gonorrhoeae (GC) to aid in the diagnosis of chlamydial and/or gonococcal urogenital disease.",
  ],
  [
    "RPR",
    "The RPR (rapid plasma reagin) Test for Syphilis is a qualitative and semiquantitative nontreponemal flocculation test for the detection of reagin antibodies in human serum and plasma as a screening test in syphilis serology.",
  ],
  [
    "Treponema pallidium Antibody",
    "This Treponema Assay is an immunoassay used for the qualitative determination of total antibodies directed against Treponema pallidum in human serum or plasma. The presence of antibodies to Treponema pallidum specific antigen, in conjunction with non-treponemal laboratory tests and clinical findings may aid in the diagnosis of syphilis infection. Not intended for use in the screening of blood or plasma donors. Warning: A positive result is not useful for establishing a diagnosis of syphilis. In most situations, such a result may reflect a prior treated infection. A negative result can exclude a diagnosis of syphilis except for incubating or early primary disease.",
  ],
  [
    "Trichomonas Vaginalis",
    "The Trichomonas vaginalis Assay is an in vitro qualitative nucleic acid amplification test (NAAT) for the detection of ribosomal RNA (rRNA) from Trichomonas vaginalis to aid in the diagnosis of trichomoniasis. Results should be interpreted in conjunction with other clinical data.",
  ],
];

export function Definitions() {
  return (
    <details className="group rounded-lg border border-border bg-surface">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-lg p-5 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand [&::-webkit-details-marker]:hidden">
        Definitions
        <CaretDownIcon
          size={18}
          aria-hidden
          className="text-muted transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="max-w-[75ch] space-y-3 px-5 pb-6 text-sm leading-relaxed">
        <h3 className="font-semibold">&quot;Cleared&quot; Status</h3>
        <p>
          A &quot;Cleared&quot; status is an indication of a Non-Expired
          Negative/Non-Reactive/Positive-Cleared for the following tests at a minimum:
        </p>
        <ul className="list-disc pl-5">
          {TESTS.map((test) => (
            <li key={test}>{test}</li>
          ))}
        </ul>
        <p>
          A &quot;Cleared&quot; status is also based on testing algorithms taking into
          consideration the combination (or panel) of tests.
        </p>
        <p>
          Note: A previous unresolved Positive/Reactive case for any additional test not listed
          above will also need to show a Negative/Non-Reactive/Positive-Cleared result for a
          &quot;Cleared&quot; status.
        </p>
        <h3 className="pt-2 font-semibold">&quot;Not Cleared&quot; Status</h3>
        <p>
          Any tests showing to be anything other than a Negative/Non-Reactive/Positive-Cleared
          will result in a &quot;Not Cleared&quot; status. Until the abnormal test result is/are
          resolved for the {person}, he/she will remain with a &quot;Not Cleared&quot; status.
        </p>
        <h3 className="pt-2 font-semibold">Expiration Date</h3>
        <p>
          A &quot;Not Cleared&quot; status may also be observed when the expiration date of the
          tests is over the specified day. Expiration dates at 7, 14 and 30 days are specified
          and used based on the producer/agent preference.
        </p>
        <h3 className="pt-2 font-semibold">Current Test Methodologies</h3>
        <dl className="space-y-3">
          {METHODS.map(([name, text]) => (
            <div key={name}>
              <dt className="font-medium">{name}</dt>
              <dd className="mt-1 text-muted">{text}</dd>
            </div>
          ))}
        </dl>
      </div>
    </details>
  );
}
