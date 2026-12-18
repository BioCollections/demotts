import type { Metadata } from "next";
import { brand } from "@/brand";
import { ContentPage } from "@/components/content-page";
import { FaqItem, FaqList } from "@/components/faq";

export const metadata: Metadata = { title: "FAQ" };

export default function FaqPage() {
  return (
    <ContentPage title="FAQ">
      <FaqList>
        {brand.id === "tts" && (
          <FaqItem question={<>How long are tests valid for?</>}>
            <p>
              The <strong>Gold Standard Panel (GSP)</strong> is valid for 30
              days. However, we also indicate expiration dates for 7, 14, and 30
              days after the date of collection. Depending on who you are
              working with, you may be requested to present a current test that
              was performed within the last 7, 14, or 30 days.
            </p>
          </FaqItem>
        )}
        <FaqItem question={<>What does CLEARED vs. NOT CLEARED Status mean?</>}>
          <p>
            <strong>"CLEARED"</strong> status means that a full{" "}
            <strong>Gold Standard Panel (GSP)</strong> was performed and all
            test results were Negative, Non-Reactive or Reactive-Cleared.
          </p>
          <p>
            By contrast, <strong>"NOT CLEARED"</strong> status means that a full{" "}
            <strong>Gold Standard Panel (GSP)</strong> with
            negative/non-reactive results has not been completed within the last
            7, 14, or 30 days. However, <strong>"NOT CLEARED"</strong> does not
            automatically suggest the presence of an infection.
          </p>
        </FaqItem>
        <FaqItem question={<>What is Mycoplasma genitalium (Mgen)?</>}>
          <p>
            Mycoplasma genitalium (Mgen) is a sexually transmitted infection
            (STI) transmitted through unprotected oral, vaginal, and anal sexual
            activity with an infected partner.
          </p>
          <p>
            <em>
              <strong>How do you test for it?</strong>
              <br />
            </em>{" "}
            A NAAT test is performed on a urine sample (the same technology we
            use for chlamydia, gonorrhea, and trichomonas testing).
          </p>
          <p>
            <em>
              <strong>What are the symptoms?</strong>
              <br />
            </em>{" "}
            Many people do not have symptoms but when symptoms are present, they
            range from: Vaginal bleeding, cervicitis, lower abdominal/pelvic
            pain, abnormal vaginal/penile discharge, burning/irritation during
            urination, urethral irritation, and testicular pain/aching. Women
            with Mgen may notice an increased incidence of UTIs, bacterial
            vaginosis, and yeast infections. If left untreated, Mgen can lead to
            complications such as: pelvic inflammatory disease, infertility,
            miscarriage and pre- term labor, increased risk of getting HIV, and
            epididymitis.
          </p>
          <p>
            <em>
              <strong>Treatment (recommended as per CDC Guidelines):</strong>
              <br />
            </em>{" "}
            Doxycycline 100 mg every 12 hrs x 7 days followed by Moxifloxacin
            400 mg daily x 7 days.
            <br /> *Treatment courses may vary however based on several factors.
            <br /> *Mgen is a persistent infection that has quickly developed
            antibiotic resistance and often requires more than one round of
            treatment. It is important to complete your full course of
            antibiotics and perform follow up testing to confirm the infection
            has resolved.
          </p>
          <p>
            <em>
              <strong>When to get re-tested:</strong>
              <br />
            </em>{" "}
            It is best to wait a few days after completion of antibiotics before
            re-testing. Bacterial RNA may linger in the GU tract for several
            days after treatment and the NAAT test does not distinguish between
            dead or live bacteria.
          </p>
          <p>
            <em>
              <strong>What to do if you have Mgen:</strong>
              <br />
            </em>{" "}
            - If you’ve tested positive for Mgen, reach out to the TTS medical
            staff for treatment
            <br /> - Re-test a few days after completing treatment
            <br /> - Have sexual partners tested and treated
            <br /> - Abstain from sexual activity until re-test is negative
            <br /> - Disinfect sex toys before re-using them
          </p>
          <p>
            <em>
              <strong>
                What are the common side effects to the medication?
              </strong>
              <br />
            </em>{" "}
            - Stomach upset/Nausea - Prevent this by taking your medicine with a
            meal.
            <br /> - Yeast infection:
            <br /> &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Antibiotics increase the
            likelihood of getting a yeast infection.
            <br /> &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;You can decrease this risk by
            taking an over-the-counter probiotic supplement
            <br /> &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;If you get a yeast infection,
            you can buy over-the-counter treatment, such as Monistat.
          </p>
          <p>
            <em>
              <strong>Sources:</strong>
              <br />
            </em>{" "}
            <a
              href="https://www.cdc.gov/std/mgen/stdfact-Mgen-detailed.htm"
              target="_blank"
              rel="noreferrer"
            >
              https://www.cdc.gov/std/mgen/stdfact-Mgen-detailed.htm
            </a>
            <br />{" "}
            <a
              href="https://www.microbiologyresearch.org/content/journal/micro/10.1099/mic.0.000830/sidebyside"
              target="_blank"
              rel="noreferrer"
            >
              https://www.microbiologyresearch.org/content/journal/micro/10.1099/mic.0.000830/sidebyside
            </a>
            <br />{" "}
            <a
              href="https://www.bashhguidelines.org/current-guidelines/urethritis-and-cervicitis/mycoplasma-genitalium-2018/"
              target="_blank"
              rel="noreferrer"
            >
              https://www.bashhguidelines.org/current-guidelines/urethritis-and-cervicitis/mycoplasma-genitalium-2018/
            </a>
          </p>
        </FaqItem>
        <FaqItem question={<>What to do if I have Chlamydia or Gonorrhea?</>}>
          <p>
            Chlamydia and gonorrhea are sexually transmitted infections (STIs)
            that can be transmitted through unprotected oral, vaginal, and anal
            sexual activity with an infected partner.
          </p>
          <p>
            <em>
              <strong>What are the symptoms?</strong>
            </em>
            <br /> These infections have similar symptoms and are different in
            men and women. However, many people{" "}
            <strong>may not have any symptoms at all!</strong>
          </p>
          <p>
            <em>
              <strong>Women:</strong>
            </em>{" "}
            Vaginal discharge or itching, vaginal bleeding or spotting, burning
            during urination, and/or stomach pain.
          </p>
          <p>
            <em>
              <strong>Men:</strong>
            </em>{" "}
            Burning during urination, abnormal discharge from penis, pain or
            swelling in testicles, and/or rectal pain, discharge, or bleeding
          </p>
          <p>
            <em>
              <strong>Is there a cure?</strong>
            </em>
            <br /> <strong>Absolutely!</strong> We follow the CDC's recommended
            treatment guidelines.
            <br /> Chlamydia treatment typically involves a short course of oral
            antibiotics.
            <br /> Gonorrhea treatment typically requires an intramuscular
            injection combined with oral antibiotics.
            <br /> If you have gonorrhea,{" "}
            <strong>
              we strongly recommend going to your healthcare provider or your
              local health department for treatment
            </strong>
            , as most pharmacies do not offer injectable antibiotics.
          </p>
          <p>
            <em>
              <strong>Can you get infected again?</strong>
            </em>
            <br /> Definitely! Prevent re-infection by:
            <br />{" "}
            <strong>
              Abstaining from sexual activity for 7 days after treatment
            </strong>{" "}
            as you may still be contagious,
            <br /> <strong>Washing all sex toys</strong> before re-using them,
            <br /> Completing your prescribed medication, even if you feel
            better,
            <br /> Having your sexual partners get tested and treated.
          </p>
          <p>
            <em>
              <strong>
                What are the common side effects to the medication?
              </strong>
            </em>
            <br /> Nausea, vomiting, and diarrhea - Prevent this by taking your
            medicine with a meal.
            <br /> Reducing efficacy of birth control - We recommend using
            condoms for 2 weeks after treatment.
            <br /> Yeast infection:
            <br /> - Antibiotics increase the likelihood of getting a yeast
            infection (men can get them too!).
            <br /> - Decrease this risk by taking probiotic supplements or
            eating yogurt with active cultures.
            <br /> - If you get a yeast infection, you can buy OTC treatment,
            such as Monistat.
          </p>
          <p>
            <em>
              <strong>What happens if I don't get treated?</strong>
            </em>
          </p>
          <p>
            <em>
              <strong>Women:</strong>
            </em>{" "}
            Pelvic Inflammatory Disease "PID", stomach pain, difficulty getting
            pregnant, increased risk of getting HIV.
          </p>
          <p>
            <em>
              <strong>Men:</strong>
            </em>{" "}
            Joint Infections, increased risk of getting HIV, epididymitis,
            prostatitis.
          </p>
        </FaqItem>
        <FaqItem question={<>What to do if I have Trichomonas?</>}>
          <p>
            Trichomoniasis "Trich" is a sexually transmitted infection (STI)
            caused by a parasite. It is transmitted through unprotected oral,
            vaginal, and anal sexual activity with an infected partner.
          </p>
          <p>
            <em>
              <strong>What are the symptoms?</strong>
            </em>
            <br /> Many people will not have symptoms. Women are more likely to
            be infected than men.
          </p>
          <p>
            <em>
              <strong>Women:</strong>
            </em>{" "}
            Itching, burning, or redness of the vagina, burning while urinating,
            abnormal vaginal discharge with a fishy odor, and/or discomfort
            during intercourse.
          </p>
          <p>
            <em>
              <strong>Men:</strong>
            </em>{" "}
            Itching or irritation inside the penis, burning while urinating or
            ejaculating, abnormal discharge from penis, and/or discomfort during
            intercourse
          </p>
          <p>
            <em>
              <strong>Is there a cure?</strong>
            </em>
            <br /> <strong>Absolutely!</strong> We follow the CDC's recommended
            treatment guidelines.
            <br /> Trichomonas treatment typically involves a short course of
            oral antibiotics.
          </p>
          <p>
            <em>
              <strong>Can you get infected again?</strong>
            </em>
            <br /> Definitely! Prevent re-infection by:
            <br />{" "}
            <strong>
              Abstaining from sexual activity for 7 days after treatment
            </strong>{" "}
            as you may still be contagious,
            <br /> <strong>Washing all sex toys</strong> before re-using them,
            <br /> Completing your prescribed medication, even if you feel
            better,
            <br /> Having your sexual partners get tested and treated.
          </p>
          <p>
            <em>
              <strong>
                What are the common side effects to the medication?
              </strong>
            </em>
            <br /> Flu-like symptoms - Prevent this by{" "}
            <u>
              <strong>not drinking alcohol</strong>
            </u>{" "}
            while taking the medication.
            <br /> Nausea, vomiting, and diarrhea - Prevent this by taking your
            medicine with a meal.
            <br /> Reducing efficacy of birth control - We recommend using
            condoms for 2 weeks after treatment. <br /> Yeast infection:
            <br /> -Antibiotics increase the likelihood of getting a yeast
            infection (men can get them too!).
            <br /> -Decrease this risk by taking probiotic supplements or eating
            yogurt with active cultures.
            <br /> -If you get a yeast infection, you can buy OTC treatment,
            such as Monistat.
          </p>
          <p>
            <em>
              <strong>What happens if I don't get treated?</strong>
            </em>
            <br /> Having a trichomonas infection can put you at a higher risk
            of getting HIV and other sexually transmitted infections. It can
            also cause preterm labor in pregnant women and is associated with
            low birth weight.
          </p>
        </FaqItem>
        <FaqItem question={<>What to do if I have Syphilis?</>}>
          <p>
            Syphilis is a sexually transmitted infection (STI) that can be
            transmitted through unprotected oral, vaginal, and anal sexual
            activity with an infected partner.
          </p>
          <p>
            <em>
              <strong>What are the symptoms?</strong>
            </em>
            <br /> Syphilis has four stages as it develops over time.
            <br /> 1. Primary syphilis - Red sore that becomes an ulcer. This
            will heal on its own in a few weeks.
            <br /> 2. Secondary syphilis - Widespread rash will appear on the
            body. You may also experience fever, headache, sore throat, muscle
            aches, swollen lymph nodes, and weight loss.
            <br /> 3. Latent syphilis - Here are no symptoms, but the infection
            is still present. This stage can last for years.
            <br /> 4. Late-stage syphilis - This stage can cause permanent
            damage to the heart, skin, brain, eyes, and ears.
          </p>
          <p>
            <em>
              <strong>Is there a cure?</strong>
            </em>
            <br /> <strong>Absolutely!</strong> Syphilis is typically treated
            with an intramuscular injection of penicillin. For those with a
            penicillin allergy there are other antibiotic treatment options.
            <br /> If you have syphilis,{" "}
            <strong>
              we strongly recommend going to your healthcare provider or your
              local health department for treatment
            </strong>
            , as most pharmacies do not offer injectable antibiotics.
            <br /> Your provider may require follow up treatment and blood
            tests. It is important to follow up to ensure that you are cured.
          </p>
          <p>
            <em>
              <strong>Can you get infected again?</strong>
            </em>
            <br /> Definitely! Prevent re-infection by:
            <br />{" "}
            <strong>
              Abstaining from sexual activity for 7 days after treatment
            </strong>{" "}
            as you may still be contagious,
            <br /> <strong>Washing all sex toys</strong> before re-using them,
            <br /> Completing your prescribed medication, even if you feel
            better,
            <br /> Having your sexual partners get tested and treated.
          </p>
          <p>
            <em>
              <strong>
                What are the common side effects to the medication?
              </strong>
            </em>
            <br /> Flu-like symptoms - Prevent this by{" "}
            <u>
              <strong>not drinking alcohol</strong>
            </u>{" "}
            while taking the medication.
            <br /> Nausea, vomiting, and diarrhea - Prevent this by taking your
            medicine with a meal.
            <br /> Reducing efficacy of birth control - We recommend using
            condoms for 2 weeks after treatment.
            <br /> Yeast infection:
            <br /> -Antibiotics increase the likelihood of getting a yeast
            infection (men can get them too!).
            <br /> -Decrease this risk by taking probiotic supplements or eating
            yogurt with active cultures.
            <br /> -If you get a yeast infection, you can buy OTC treatment,
            such as Monistat.
          </p>
          <p>
            <em>
              <strong>
                After treatment your future tests may show a reactive/positive
                result, why is that?
              </strong>
            </em>
            <br /> There are two tests needed to confirm a syphilis diagnosis.
            One test detects specific antibodies for the T. pallidum bacteria
            that causes syphilis. The other test reveals the immune response
            your body has to the bacteria as a numerical value. If you have ever
            had syphilis in the past, it is possible that your future tests will
            show a reactive/positive result, even if you have been treated. This
            must be evaluated by our medical team before determining if you are
            cleared of the infection.
          </p>
          <p>
            <em>
              <strong>What happens if I don't get treated?</strong>
            </em>
            <br /> Permanent damage to the heart, skin, brain, eyes, ears, and
            even death may occur if syphilis is left untreated. Make sure you
            get retested after treatment to make sure the infection is gone.
          </p>
        </FaqItem>
        <FaqItem
          question={
            <>
              What are the different types of HIV Testing Methodologies and what
              do they mean?
            </>
          }
        >
          <p>
            <em>ELISA Methodology</em>
          </p>
          <p>
            The ELISA (Enzyme Linked Immuno Sorbent Assay), or EIA, is the most
            commonly used HIV antibody test. It is a highly sensitive test,
            meaning that all (or nearly all) infected people will test positive.
          </p>
          <p>
            <em>Western Blot Methodology</em>
          </p>
          <p>
            The Western Blot test is most commonly used to confirm a positive
            ELISA test. It is more specific than the ELISA test, so all or
            nearly all people who are not infected will test negative. The two
            tests combined result in nearly 100% accuracy.
          </p>
          <p>
            <em>PCR Methodology</em>
          </p>
          <p>
            PCR (Polymerase Chain Reaction) detects the virus before the body
            produces antibodies, and viral culture, where a culture of the virus
            is produced from a blood sample. Additional tests may be used to
            assess the functioning of the immune system as a measure of the
            progression of HIV disease.
          </p>
          <p>
            <em>NAT Methodology (Nucleic Acid Amplification Testing)</em>
          </p>
          <p>
            Nucleic Acid Testing, or NAT, is a nucleic acid amplification
            technology that includes polymer chain reaction, or PCR, to detect
            certain viral components. NAT enables the earliest and most
            sensitive detection of disease-causing human viruses in blood and
            plasma donations.
          </p>
          <p>
            NAT can detect RNA or DNA from a very small number of virus
            particles, it can reduce the window period by detecting the
            infection earlier.
          </p>
          <p>
            <em>HIV Viral Load</em>
          </p>
          <p>
            A viral load test is a simple blood test that determines both how
            active HIV is in the body and how well any antiviral therapy
            medications are working.
          </p>
          <p>
            Regardless of what type of specimen is used (blood or oral fluid),
            ELISA is the first test performed. If the first ELISA test is
            positive, two additional ELISA tests are performed on the same
            specimen. If both of these tests are also positive, a Western Blot
            test is performed. A person is said to have a positive antibody test
            (to test positive) only when each of these tests is positive. HIV
            antibody test results may take from two to six weeks to be returned.
          </p>
        </FaqItem>
        <FaqItem question={<>What are the different types of HIV?</>}>
          <p>
            Human Immunodeficiency Virus (HIV) is the virus that causes AIDS.
            HIV harms the body's immune system by attacking certain kinds of
            cells, known as helper T cells or CD4 cells, which defend the body
            against illness.
          </p>
          <p>
            Human immunodeficiency virus type 1 (HIV-1) is the etiologic agent
            of acquired immunodeficiency syndrome (AIDS). AIDS is transmitted by
            sexual contact, exposure to blood (including sharing contaminated
            needles and syringes) or certain blood products, or transmitted from
            an infected mother to her fetus or child during the perinatal
            period. Additionally, transmission of these viruses can occur
            through tissue transplantation. HIV-1 has been isolated from
            patients with AIDS and AIDS-related complex (ARC). HIV-1 was thought
            to be the sole causative agent of these syndromes until 1986, when a
            second type of HIV (human immunodeficiency virus type 2 or HIV-2)
            was isolated and also reported to cause AIDS.
          </p>
        </FaqItem>
        <FaqItem question={<>What is AIDS?</>}>
          <p>
            AIDS, or Acquired Immunodeficiency Syndrome, occurs when an
            individual's immune system is weakened by HIV to the point where
            they develop any number of diseases or cancers. An individual with
            HIV will also be considered to have progressed to an AIDS diagnosis
            if their immune system, as measured by their T-cell (or CD4 count)
            falls below a certain level.
          </p>
        </FaqItem>
        <FaqItem question={<>What is the difference between HIV and AIDS?</>}>
          <p>
            HIV is the virus that causes AIDS, the most advanced stage of HIV
            disease. A weakened immune system caused by HIV will allow
            opportunistic infections (OIs) to develop. A healthy immune system
            would normally fight off these infections while an HIV-weakened
            immune system is susceptible.
          </p>
        </FaqItem>
        <FaqItem question={<>How Does HIV Testing Work?</>}>
          <p>
            In the early stages of HIV infection, the virus itself is difficult
            to detect. Rather than looking for the virus, HIV testing usually
            involves looking at the body's reaction to the presence of the
            virus. The measure of the amount of virus in an individual's blood
            stream is called the viral load.
          </p>
          <p>
            Antibodies are produced by the body in reaction to the presence of a
            virus. In an HIV antibody test, the presence of antibodies in
            response to the presence of HIV is measured. The most common HIV
            antibody tests are ELISA (EIA) and Western Blot. These tests can now
            be performed on samples of oral (mouth) fluid.
          </p>
        </FaqItem>
        <FaqItem question={<>What do HIV Test Results Mean?</>}>
          <p>
            <em>A Negative Test Result</em>
          </p>
          <p>
            If an HIV antibody test is negative, no antibodies were detected. A
            negative test can indicate that a person is not infected with HIV
            (s/he is HIV negative), or that s/he has been exposed but the immune
            system has not had time to produce antibodies.
          </p>
          <p>
            Antibodies to HIV may take up to six months to develop after the
            initial exposure.
          </p>
          <p>
            <em>A Positive Test Result</em>
          </p>
          <p>
            A positive HIV antibody test means that the body has been exposed to
            HIV (and the body has produced antibodies in response to this
            exposure). A test result is not reported as positive until it has
            been confirmed three times, including the use of a different type of
            test.
          </p>
          <p>
            When a person has a positive HIV test, it does not mean that the
            person has AIDS or that the person will have AIDS in a certain
            amount of time--it only means that the person is infected with HIV.
          </p>
          <p>
            <em>An Indeterminate Test Result</em>
          </p>
          <p>
            An HIV antibody test may also be indeterminate or inconclusive. In
            this case, the presence or absence of HIV antibodies cannot be
            confirmed. An indeterminate test should be repeated three to six
            months later with a new blood sample.
          </p>
        </FaqItem>
        <FaqItem question={<>How do you get HIV?</>}>
          <p>
            In the United States, most people get HIV through unprotected sex,
            including vaginal, anal and oral sex, and through injection drug
            use. Certain bodily fluids including blood, pre-cum, semen, and
            vaginal secretions, spread HIV.
          </p>
          <p>
            An HIV infected woman can pass HIV to her baby through pregnancy or
            delivery, and also through breast milk.
          </p>
          <p>
            According to the U.S. Centers for Disease Control and Prevention
            contact with saliva, tears, or sweat has never resulted in someone
            getting HIV. You cannot get HIV through casual contact such as
            hugging or shaking hands.
          </p>
        </FaqItem>
        <FaqItem question={<>How can I tell if I'm infected with HIV?</>}>
          <p>
            The only way to determine for sure whether you are infected is to be
            tested for HIV. You cannot rely on symptoms to know whether or not
            you are infected. Many people who are HIV positive do not have any
            symptoms for many years.
          </p>
        </FaqItem>
        <FaqItem question={<>How do I prevent getting HIV?</>}>
          <p>There is no cure or vaccine for HIV, but it is preventable.</p>
          <p>
            - Choosing not to have sex is the only way to be 100% sure that HIV
            won't be transmitted sexually.
            <br /> - For those who are sexually active, use a condom for vaginal
            or anal sex, and barrier methods, such as a condom or dental dam,
            for oral sex.
            <br /> - If you are HIV-positive and you are pregnant, see your
            health care provider to get appropriate treatment. Treatments are
            available to significantly reduce the risk of passing the infection
            to your child during pregnancy and delivery.
            <br /> - Do not share needles for any kind of injection drug use.
            <br /> - Get tested! And ask your partners to do the same.
          </p>
        </FaqItem>
        <FaqItem question={<>Are condoms safe and effective?</>}>
          <p>
            Yes. Scientific evidence demonstrates that latex condoms are highly
            effective in preventing the transmission of HIV when used
            consistently and correctly. That means you've got to know how to
            properly use a condom and use one every time.
          </p>
        </FaqItem>
        <FaqItem question={<>How do you use a condom?</>}>
          <p>
            Just having any old condom around is not going to automatically
            protect you. Here are some tips to make sure the condom you're using
            is doing its job:
          </p>
          <p>
            - Latex or polyurethane condoms are the only ones that protect
            against HIV infection.
            <br /> - Check the expiration date on the wrapper; if it's past,
            throw out the condom. Also look at the condom itself - does it seem
            dry, brittle, stiff or unusually sticky? Don't take chances, use a
            different one.
            <br /> - Store your condoms in a cool, dry place so they don't get
            damaged. Heat and excessive wear can cause a condom to tear during
            sex - glove boxes, back pockets, wallets and window shelves are all
            bad places to keep your condoms.
            <br /> - To make sure a condom doesn't tear or come off, use some
            water-based lubricant inside and outside the condom. Be sure not to
            use an oil-based lubricant like Vaseline or other petroleum jellies,
            body lotions, mineral or vegetable oils, they can cause the latex to
            break down.
            <br /> - Make sure the condom is on correctly before getting
            started.
          </p>
        </FaqItem>
        <FaqItem
          question={
            <>
              What is the connection between HIV and other sexually transmitted
              diseases?
            </>
          }
        >
          <p>
            Having a sexually transmitted disease (STD) can increase a person's
            risk of becoming infected with HIV. Having STDs that can cause open
            sores, such as herpes, is especially risky. STDs that do not cause
            open sores also pose a threat.
          </p>
        </FaqItem>
        <FaqItem question={<>Who should be tested for HIV?</>}>
          <p>
            HIV/AIDS does not discriminate. The virus does not single out any
            age, skin color, faith, sexual orientation or economic status. It is
            not who you are, but what you do that determines whether you can
            become infected with HIV. You are at risk for being infected with
            HIV if you have ever:
          </p>
          <p>
            - had unprotected sex of any kind,
            <br /> - shared drug needles and syringes,
            <br /> - had a blood transfusion or clotting factor between 1978 and
            1985, or
            <br /> - had sex with someone whose history of risk-taking behaviors
            is unknown to you.
          </p>
          <p>
            If you think you may be at risk, get tested and ask partners to do
            the same.
          </p>
        </FaqItem>
        <FaqItem
          question={<>How to request a refund for services not completed?</>}
        >
          <p>
            You may request a refund through your dashboard account if your
            samples have not been collected and/or shipped. Here are the steps:
          </p>
          <p>
            <strong>1.</strong> Visit our site.
            <br /> <strong>2.</strong> Log into your Dashboard and open the
            Testing History.
            <br /> <strong>3.</strong> Scroll all the way to the right, and
            click the option in the Actions column.
            <br /> <strong>4.</strong> Complete the Refund Request Form.
          </p>
        </FaqItem>
      </FaqList>
      <div className="sources">
        <p>
          <strong>SOURCES:</strong> <br /> Centers for Disease Control and
          Prevention. (2017, October 31). Chlamydia. Retrieved September 19,
          2018, from{" "}
          <a
            href="https://www.cdc.gov/std/chlamydia"
            target="_blank"
            rel="noreferrer"
          >
            here
          </a>{" "}
          <br /> Centers for Disease Control and Prevention. (2017, October 06).
          Gonorrhea. Retrieved September 18, 2018, from{" "}
          <a
            href="https://www.cdc.gov/std/gonorrhea/default.htm"
            target="_blank"
            rel="noreferrer"
          >
            here
          </a>{" "}
          <br /> Centers for Disease Control and Prevention. (2018, April 12).
          Sexually Transmitted Diseases (STDs). Retrieved September 18, 2018,
          from{" "}
          <a
            href="https://www.cdc.gov/std/syphilis/default.htm"
            target="_blank"
            rel="noreferrer"
          >
            here
          </a>{" "}
          <br /> Centers for Disease Control and Prevention. (2017, March 24).
          Trichomoniasis. Retrieved October 1, 2018, from{" "}
          <a
            href="https://www.cdc.gov/std/trichomonas/default.htm"
            target="_blank"
            rel="noreferrer"
          >
            here
          </a>{" "}
          <br /> UpToDate. (2018, March 21). Syphilis: Treatment and monitoring.
          Retrieved October 1, 2018, from{" "}
          <a
            href="https://www.uptodate.com/contents/syphilis-treatment-and-monitoring?search=syphilis&source=search_result&selectedTitle=2~150&usage_type=default&display_rank=2"
            target="_blank"
            rel="noreferrer"
          >
            here
          </a>{" "}
          <br /> UpToDate. (2018, June 4). Treatment of Chlamydia trachomatis
          infection. Retrieved October 1, 2018, from{" "}
          <a
            href="https://www.uptodate.com/contents/treatment-of-chlamydia-trachomatis-infection?search=chlamydia&source=search_result&selectedTitle=1~150&usage_type=default&display_rank=1"
            target="_blank"
            rel="noreferrer"
          >
            here
          </a>{" "}
          <br /> UpToDate. (2018, July 19). Treatment of uncomplicated Neisseria
          gonorrhoeae infections. Retrieved October 1, 2018, from{" "}
          <a
            href="https://www.uptodate.com/contents/treatment-of-uncomplicated-neisseria-gonorrhoeae-infections?search=gonorrhea_treatment&source=search_result&selectedTitle=1~150&usage_type=default&display_rank=1"
            target="_blank"
            rel="noreferrer"
          >
            here
          </a>{" "}
          <br /> UpToDate. (2017, May 10). Acute cervicitis. Retrieved October
          1, 2018, from{" "}
          <a
            href="https://www.uptodate.com/contents/acute-cervicitis?search=trichomonas_treatment&source=search_result&selectedTitle=1~54&usage_type=default&display_rank=1"
            target="_blank"
            rel="noreferrer"
          >
            here
          </a>
        </p>
      </div>
    </ContentPage>
  );
}
