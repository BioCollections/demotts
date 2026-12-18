import { brand } from "@/brand";

/**
 * The HIPAA Notice of Information Practices and Privacy Statement (classic
 * hipaastatement.asp and mhqstatement.asp), and the Spanish wording the
 * questionnaire shows to Spanish-speaking accounts (mhqstatement_es.asp).
 * Rendered inside a .prose block.
 */
export function HipaaStatement({ language }: { language: "en" | "es" }) {
  return language === "es" ? <Spanish /> : <English />;
}

function English() {
  return (
    <>
      <h2>HIPAA Notice of Information Practices and Privacy Statement.</h2>
      <h3>
        THIS NOTICE DESCRIBES HOW MEDICAL INFORMATION ABOUT YOU MAY BE USED AND
        DISCLOSED AND HOW YOU CAN GET ACCESS TO THIS INFORMATION. PLEASE REVIEW
        IT CAREFULLY.
      </h3>
      <p>
        As required by the Privacy Regulations Promulgated Pursuant to the
        Health Insurance Portability and Accountability Act of 1996 (HIPAA) THIS
        NOTICE DESCRIBES HOW MEDICAL INFORMATION ABOUT YOU MAY BE USED AND
        DISCLOSED AND HOW YOU CAN GET ACCESS TO THIS INFORMATION. PLEASE REVIEW
        IT CAREFULLY. This Notice of Privacy Practices describes how{" "}
        {brand.legalName} ({brand.shortName}) may use and disclose your
        &quot;protected health information&quot; (PHI) to carry out diagnosis and
        treatment, provide clearance status, and for other purposes that are
        permitted or required by law. It also describes your rights to access
        and control your PHI. PHI is information about you, including
        demographic information, that may identify you and that relates to your
        past, present, or future health and related health care services.
      </p>
      <h2>Uses and Disclosures of PHI:</h2>
      <p>
        Your PHI may be used and disclosed by {brand.shortName} staff for the
        purpose of providing health care services to you, such as lab services,
        diagnosis, and treatment. Additionally, your PHI will be shared when
        required by law, such as to the mandatory reporting of the occurrence of
        reportable infectious diseases. Associated companies, such as draw
        facilities, are given only enough information to provide necessary
        services to you. All patients are required to complete a Medical History
        Questionnaire (MHQ). This is a focused assessment of each patient&apos;s
        general and sexual health. Information obtained in the MHQ is reviewed
        only by {brand.shortName} staff
        {brand.id === "tts" &&
          " (the MHQ is not shared with draw facilities, agents, producers nor the Free Speech Coalition (FSC))"}
        .
      </p>
      <h2>Treatment:</h2>
      <p>
        If deemed appropriate by our Medical Director, we will use and disclose
        your PHI to diagnose and treat you. In instances where {brand.shortName}{" "}
        is unable to provide complete treatment, your PHI and lab results may be
        sent to a pharmacy or health care facility, of your choosing, that will
        be able to carry out the request for treatment. In the case of a
        positive, reactive, or unexpected result, your laboratory results will
        be made available, to you, via an encrypted HIPAA compliant system.
      </p>
      <h2>Healthcare Operations:</h2>
      <p>
        Your PHI may be used or disclosed in order to support the laboratory
        and/or healthcare activities of our organization. These activities
        include, but are not limited to, quality assessment activities, employee
        review activities and accreditation activities. We may also call you by
        name while you are at our facility or use your name and other
        demographics to contact you with test results. We will not disclose test
        results or other information without your consent (except under certain
        circumstances, which are listed below).
      </p>
      <h2>Disclosure of PHI:</h2>
      <p>
        There are certain situations in which your PHI may be disclosed without
        your prior authorization in the following situations: uses and
        disclosures Required By Law, Public Health Authorities (State and local
        health departments, the Food and Drug Administration (FDA), the Centers
        for Disease Control and Prevention, Occupational Safety and Health
        Administration (OSHA), Health Oversight Activities, Victims of Abuse,
        Neglect or Domestic Violence, Judicial and Administrative Proceedings,
        Law Enforcement Purposes, Research Purposes, Specialized Government
        Functions, and Workers&apos; Compensation. Under the law, we must make
        disclosures to you and when required by the Secretary of the Department
        of Health and Human Services to investigate or determine our compliance
        with the requirements of Section 164.500.
      </p>
      <h2>Your Rights:</h2>
      <p>
        You have the right to inspect and/or request a copy of your PHI. You
        have the right to request restricted access to your PHI. You have the
        right to obtain a paper or electronic copy of this notice from us. You
        have the right to have your PHI amended if information is incorrect or
        has changed. {brand.shortName} reserves the right to change the terms of
        this notice and will inform you by email of any major changes. You then
        have the right to object or withdraw as provided in this notice.
      </p>
      <h2>Questions/Concerns:</h2>
      <p>
        If you have any questions concerning, objections to this form, or
        complaints, please contact us by emailing{" "}
        <a href={`mailto:${brand.email}`}>{brand.email}</a> and/or calling our
        main headquarters at{" "}
        <a href="tel:+1%20(305)%20792%202090">+1 (305) 792 2090</a>.{" "}
        {brand.shortName} will not retaliate against you for filing a complaint.
        Please feel free to call us if you have any questions about how we
        protect your privacy. Our goal is always to provide you with the highest
        quality services.
      </p>
    </>
  );
}

function Spanish() {
  return (
    <>
      <h2>Aviso de Prácticas de Información y Declaración de Privacidad de HIPAA.</h2>
      <h3>
        ESTE AVISO DESCRIBE CÓMO SE PUEDE USAR Y DIVULGAR SU INFORMACIÓN MÉDICA
        PERSONAL Y CÓMO PUEDE USTED TENER ACCESO A DICHA INFORMACIÓN. POR FAVOR,
        REVÍSELA CON CUIDADO.
      </h3>
      <p>
        Como lo exigen los Reglamentos de privacidad Promulgados de Conformidad
        con la Ley de Responsabilidad y Portabilidad de Seguros de Salud de 1996
        (HIPAA), ESTE AVISO DESCRIBE CÓMO LA INFORMACIÓN MÉDICA SOBRE USTED PUEDE
        SER UTILIZADA Y DIVULGADA Y CÓMO USTED PUEDE OBTENER ACCESO A ESTA
        INFORMACIÓN. POR FAVOR, REVÍSELA CON CUIDADO. Este Aviso de Prácticas de
        Privacidad describe cómo {brand.legalName} ({brand.shortName}) puede usar
        y divulgar su &quot;información médica protegida&quot; (PHI, por sus siglas en
        inglés) para llevar a cabo el diagnóstico y el tratamiento, proporcionar
        el estado de autorización y para otros fines permitidos o exigidos por la
        ley. También describe sus derechos para acceder y controlar su PHI. La
        PHI es información sobre usted, la cual incluye su información
        demográfica, que puede identificarlo y que se relaciona con su salud
        pasada, presente o futura y los servicios de atención médica
        relacionados.
      </p>
      <h2>Usos y Divulgaciones de PHI:</h2>
      <p>
        El personal de {brand.shortName} puede usar y divulgar su PHI con el fin
        de brindarle servicios de atención médica, como servicios de laboratorio,
        diagnóstico y tratamiento. Además, su PHI se compartirá cuando así lo
        exija la ley, como por ejemplo, la notificación obligatoria de la
        presencia de enfermedades infecciosas reportables. Las empresas
        asociadas, como las facilidades de toma de muestra, solo reciben la
        información suficiente para brindarle los servicios necesarios. Todos los
        pacientes deben completar un Cuestionario de Historial Médico (MHQ, por
        sus siglas en inglés). Esta es una evaluación enfocada de la salud
        general y sexual de cada paciente. La información obtenida en el
        Cuestionario de Historial Médico es revisada solo por el personal de{" "}
        {brand.shortName}
        {brand.id === "tts" &&
          ' (el Cuestionario de Historial Médico no se comparte con las facilidades de toma de muestra, agentes, productores ni con la "Coalición de Discurso Libre" (FSC, por sus siglas en inglés))'}
        .
      </p>
      <h2>Tratamiento:</h2>
      <p>
        Si nuestro Director Médico lo considera apropiado, utilizaremos y
        divulgaremos su PHI para diagnosticarle y tratarlo. En los casos en que{" "}
        {brand.shortName} no pueda proporcionar un tratamiento completo, su PHI y
        los resultados de laboratorio pueden enviarse a una farmacia o centro de
        atención médica, de su elección, que podrá llevar a cabo la solicitud de
        tratamiento. En el caso de un resultado positivo, reactivo o inesperado,
        sus resultados de laboratorio estarán disponibles para usted a través de
        un sistema cifrado compatible con HIPAA.
      </p>
      <h2>Operaciones de atención médica:</h2>
      <p>
        Su PHI puede usarse o divulgarse para respaldar las actividades de
        laboratorio y / o de atención médica de nuestra organización. Estas
        actividades incluyen, entre otras, actividades de evaluación de calidad,
        actividades de revisión de los empleados y actividades de acreditación.
        También podemos llamarlo por su nombre mientras se encuentra en nuestras
        instalaciones o usar su nombre y otros datos demográficos para
        contactarlo con los resultados de las pruebas. No divulgaremos los
        resultados de las pruebas u otra información sin su consentimiento
        (excepto en ciertas circunstancias, que se enumeran a continuación).
      </p>
      <h2>Divulgación de PHI:</h2>
      <p>
        Existen ciertas situaciones en las que su PHI puede ser divulgada sin su
        previa autorización, éstas son: usos y divulgaciones Requeridas por la
        Ley, Autoridades de Salud Pública (Departamentos de Salud estatales y
        locales), la Administración de Alimentos y Medicamentos (FDA), los
        Centros para Control y Prevención de Enfermedades, Administración de
        Seguridad y Salud Ocupacional (OSHA), Actividades de Supervisión de la
        Salud, Víctimas de Abuso, Negligencia o Violencia Doméstica,
        Procedimientos Judiciales y Administrativos, Aplicación de la Ley,
        Propósitos de Investigación, Funciones Gubernamentales Especializadas y
        Compensación de los Trabajadores. De acuerdo con la ley, debemos revelar
        información a usted y, cuando lo requiera el Secretario del Departamento
        de Salud y Servicios Humanos, investigar o determinar nuestro
        cumplimiento con los requisitos de la Sección 164.500.
      </p>
      <h2>Sus derechos:</h2>
      <p>
        Tiene derecho a inspeccionar y/o solicitar una copia de su PHI. Usted
        tiene el derecho de solicitar acceso restringido a su PHI. Usted tiene
        derecho a obtener de nosotros una copia en papel o electrónica de este
        aviso. Tiene derecho a que se corrija su PHI si la información es
        incorrecta o si ha cambiado. {brand.shortName} se reserva el derecho de
        cambiar los términos de este aviso y le informará por correo electrónico
        de cualquier cambio importante. Luego, tiene el derecho de objetar o
        retirar según lo dispuesto en este aviso.
      </p>
      <h2>Preguntas / Inquietudes:</h2>
      <p>
        Si tiene preguntas, objeciones a este formulario o quejas, comuníquese
        con nosotros enviando un correo electrónico a{" "}
        <a href={`mailto:${brand.email}`}>{brand.email}</a> y/o llamando a
        nuestra sede principal al{" "}
        <a href="tel:+1%20(305)%20792%202090">+1 (305) 792 2090</a>. No tomaremos
        represalias en su contra por hacer una reclamación. No dude en llamarnos
        si tiene alguna pregunta sobre cómo protegemos su privacidad. Nuestro
        objetivo es siempre brindarle servicios de la más alta calidad.
      </p>
    </>
  );
}
