import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { categories as fallbackCategories, photos } from "../data";
import type { CommerceCourse } from "../lib/commerce";
import { ABOUT_EASE, SignatureRibbonMark } from "./AboutMotion";

export type NavigateFn = (to: string) => void;

export type EnquiryCategory =
  | "learning_guidance"
  | "learner_support"
  | "business_partnerships"
  | "general_enquiry";

export type ContactSiteSettings = {
  institute_name?: string;
  primary_email?: string;
  support_email?: string;
  contact_phone?: string;
  whatsapp_number?: string;
} | null;

type CategoryOption = {
  id: EnquiryCategory;
  label: string;
  short: string;
  tag: string;
};

const ENQUIRY_CATEGORIES: CategoryOption[] = [
  {
    id: "learning_guidance",
    label: "Learning Guidance",
    short: "Choose the right course, short track, or career programme.",
    tag: "01",
  },
  {
    id: "learner_support",
    label: "Learner Support",
    short: "Help with enrolment, course access, dashboard, or certificates.",
    tag: "02",
  },
  {
    id: "business_partnerships",
    label: "Business & Partnerships",
    short: "Team training, institutional collaboration, or partnerships.",
    tag: "03",
  },
  {
    id: "general_enquiry",
    label: "General Enquiry",
    short: "Questions about LearnIsphere, policies, or other topics.",
    tag: "04",
  },
];

const SUPPORT_TOPICS = [
  "Course access & enrolment",
  "Student dashboard & lessons",
  "Certificates & verification",
  "Payments & billing",
  "Technical assistance",
];

const LEARNING_OBJECTIVES = [
  "Build job-ready practical skills",
  "Prepare for a career transition",
  "Follow a structured career programme",
  "Upskill for my current role",
];

const PARTNERSHIP_TYPES = [
  "Corporate & team learning",
  "Academic & institutional collaboration",
  "Curriculum & industry partnership",
  "Other partnership enquiry",
];

const CONTACT_FAQS = [
  {
    q: "Can you help me choose the right course?",
    a: "Yes. Select Learning Guidance above and share your area of interest, current background, and goals. Our team will point you toward the most relevant courses or structured programmes.",
  },
  {
    q: "How can I contact the learner support team?",
    a: "Choose Learner Support in the enquiry form or email our support team directly via the directory below. Including your enrolled course title or account email helps us look into your request faster.",
  },
  {
    q: "Can I enquire about business partnerships?",
    a: "Yes. Select Business & Partnerships, enter your organisation name and partnership focus, and share your requirements so the right team can review your proposal.",
  },
  {
    q: "How do I get help with course access?",
    a: "Course access is granted automatically once payment is verified. If an enrolled course does not appear in your Student Dashboard, submit a Learner Support enquiry with your registered email address.",
  },
  {
    q: "When can I expect a response?",
    a: "Every submitted enquiry receives a unique reference code and is routed directly to the relevant LearnIsphere team for review in the order it is received.",
  },
  {
    q: "Where can I find payment, terms, and privacy information?",
    a: "You can review our full Terms of Use and Privacy Policy using the policy links in the form and footer before submitting any personal details.",
  },
];

/* -------------------------------------------------------------------------- */
/* 01. Signature Contact Hero                                                 */
/* -------------------------------------------------------------------------- */
export function ContactHero({
  navigate,
  onStartConversation,
}: {
  navigate: NavigateFn;
  onStartConversation: () => void;
}) {
  const reduce = useReducedMotion();

  return (
    <section className="ct-hero" aria-labelledby="ct-hero-heading">
      <div className="ct-container ct-hero-grid">
        <motion.div
          className="ct-hero-copy"
          initial={reduce ? false : { opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reduce ? 0 : 0.6, ease: ABOUT_EASE }}
        >
          <nav className="ct-breadcrumb" aria-label="Breadcrumb">
            <button type="button" onClick={() => navigate("/")}>
              Home
            </button>
            <span aria-hidden="true">/</span>
            <span aria-current="page">Contact</span>
          </nav>

          <p className="ct-eyebrow">CONTACT LEARNISPHERE</p>

          <h1 id="ct-hero-heading" className="ct-h1">
            Every great journey starts with a{" "}
            <span className="ct-serif-accent">conversation.</span>
          </h1>

          <p className="ct-hero-lead">
            Whether you&apos;re exploring your next learning opportunity or looking for guidance,
            we&apos;re here to help you move forward.
          </p>

          <div className="ct-hero-actions">
            <button type="button" className="hm-btn-lime" onClick={onStartConversation}>
              Start a Conversation
              <span aria-hidden="true">→</span>
            </button>
            <button
              type="button"
              className="hm-btn-ghost"
              onClick={() => navigate("/courses")}
            >
              Explore Learning Options
            </button>
          </div>
        </motion.div>

        <motion.div
          className="ct-hero-visual"
          initial={reduce ? false : { opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: reduce ? 0 : 0.7, ease: ABOUT_EASE, delay: reduce ? 0 : 0.08 }}
        >
          <div className="ct-hero-image-frame">
            <img
              src={photos.classroom}
              alt="Professionals collaborating in a contemporary learning environment"
              width={720}
              height={540}
              className="ct-hero-image"
            />
            <div className="ct-hero-image-scrim" aria-hidden="true" />
            <div className="ct-hero-ribbon" aria-hidden="true">
              <SignatureRibbonMark variant="lime" />
            </div>
          </div>
          <p className="ct-hero-caption">
            Thoughtful guidance for learners, professionals, and teams.
          </p>
        </motion.div>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* 02. Choose Your Conversation                                               */
/* -------------------------------------------------------------------------- */
export function EnquiryTypeSelector({
  selected,
  onChange,
}: {
  selected: EnquiryCategory;
  onChange: (cat: EnquiryCategory) => void;
}) {
  return (
    <div className="ct-selector-block">
      <div className="ct-selector-head">
        <p className="ct-eyebrow">CHOOSE YOUR CONVERSATION</p>
        <h2 id="ct-form-heading" className="ct-h2">
          How can we <span className="ct-serif-accent">help you?</span>
        </h2>
      </div>

      <div
        className="ct-selector-grid"
        role="radiogroup"
        aria-labelledby="ct-form-heading"
      >
        {ENQUIRY_CATEGORIES.map((cat) => {
          const isSelected = cat.id === selected;
          return (
            <button
              key={cat.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              className={`ct-selector-item ${isSelected ? "is-selected" : ""}`}
              onClick={() => onChange(cat.id)}
            >
              <div className="ct-selector-top">
                <span className="ct-selector-num">{cat.tag}</span>
                <span className="ct-selector-dot" aria-hidden="true" />
              </div>
              <strong className="ct-selector-title">{cat.label}</strong>
              <span className="ct-selector-desc">{cat.short}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 03. Dynamic Form Fields & Submission State                                 */
/* -------------------------------------------------------------------------- */
export type FormState = {
  fullName: string;
  email: string;
  phone: string;
  areaOfInterest: string;
  preferredCourse: string;
  learningObjective: string;
  supportTopic: string;
  accountReference: string;
  organisationName: string;
  partnershipType: string;
  subject: string;
  message: string;
  privacyAcknowledged: boolean;
  marketingConsent: boolean;
  website: string; // honeypot
};

export function ContactFormFields({
  category,
  values,
  errors,
  availableCategories,
  availableCourses,
  onFieldChange,
  navigate,
}: {
  category: EnquiryCategory;
  values: FormState;
  errors: Record<string, string>;
  availableCategories: string[];
  availableCourses: CommerceCourse[];
  onFieldChange: <K extends keyof FormState>(key: K, value: FormState[K]) => void;
  navigate: NavigateFn;
}) {
  const reduce = useReducedMotion();

  return (
    <div className="ct-fields-stack">
      <div className="ct-field-row">
        <div className="ct-field">
          <label htmlFor="ct-full-name">
            Full name <span className="ct-req">*</span>
          </label>
          <input
            id="ct-full-name"
            name="fullName"
            type="text"
            autoComplete="name"
            maxLength={140}
            value={values.fullName}
            onChange={(e) => onFieldChange("fullName", e.target.value)}
            aria-invalid={Boolean(errors.fullName)}
            aria-describedby={errors.fullName ? "ct-err-fullName" : undefined}
            placeholder="Your full name"
          />
          {errors.fullName && (
            <span id="ct-err-fullName" className="ct-field-error">
              {errors.fullName}
            </span>
          )}
        </div>

        <div className="ct-field">
          <label htmlFor="ct-email">
            Email address <span className="ct-req">*</span>
          </label>
          <input
            id="ct-email"
            name="email"
            type="email"
            autoComplete="email"
            maxLength={200}
            value={values.email}
            onChange={(e) => onFieldChange("email", e.target.value)}
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? "ct-err-email" : undefined}
            placeholder="you@example.com"
          />
          {errors.email && (
            <span id="ct-err-email" className="ct-field-error">
              {errors.email}
            </span>
          )}
        </div>
      </div>

      <div className="ct-field-row">
        <div className="ct-field">
          <label htmlFor="ct-phone">
            Phone number <span className="ct-opt">(Optional)</span>
          </label>
          <input
            id="ct-phone"
            name="phone"
            type="tel"
            autoComplete="tel"
            maxLength={40}
            value={values.phone}
            onChange={(e) => onFieldChange("phone", e.target.value)}
            aria-invalid={Boolean(errors.phone)}
            aria-describedby={errors.phone ? "ct-err-phone" : undefined}
            placeholder="+91 98765 43210"
          />
          {errors.phone && (
            <span id="ct-err-phone" className="ct-field-error">
              {errors.phone}
            </span>
          )}
        </div>

        <AnimatePresence mode="wait">
          {category === "learning_guidance" && (
            <motion.div
              key="lg-interest"
              initial={reduce ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={reduce ? undefined : { opacity: 0 }}
              transition={{ duration: reduce ? 0 : 0.2 }}
              className="ct-field"
            >
              <label htmlFor="ct-area-interest">
                Area of interest <span className="ct-req">*</span>
              </label>
              <select
                id="ct-area-interest"
                name="areaOfInterest"
                value={values.areaOfInterest}
                onChange={(e) => onFieldChange("areaOfInterest", e.target.value)}
                aria-invalid={Boolean(errors.areaOfInterest)}
                aria-describedby={errors.areaOfInterest ? "ct-err-areaOfInterest" : undefined}
              >
                <option value="">Select a discipline</option>
                {availableCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              {errors.areaOfInterest && (
                <span id="ct-err-areaOfInterest" className="ct-field-error">
                  {errors.areaOfInterest}
                </span>
              )}
            </motion.div>
          )}

          {category === "learner_support" && (
            <motion.div
              key="ls-topic"
              initial={reduce ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={reduce ? undefined : { opacity: 0 }}
              transition={{ duration: reduce ? 0 : 0.2 }}
              className="ct-field"
            >
              <label htmlFor="ct-support-topic">
                Support topic <span className="ct-req">*</span>
              </label>
              <select
                id="ct-support-topic"
                name="supportTopic"
                value={values.supportTopic}
                onChange={(e) => onFieldChange("supportTopic", e.target.value)}
                aria-invalid={Boolean(errors.supportTopic)}
                aria-describedby={errors.supportTopic ? "ct-err-supportTopic" : undefined}
              >
                <option value="">Select a topic</option>
                {SUPPORT_TOPICS.map((topic) => (
                  <option key={topic} value={topic}>
                    {topic}
                  </option>
                ))}
              </select>
              {errors.supportTopic && (
                <span id="ct-err-supportTopic" className="ct-field-error">
                  {errors.supportTopic}
                </span>
              )}
            </motion.div>
          )}

          {category === "business_partnerships" && (
            <motion.div
              key="bp-org"
              initial={reduce ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={reduce ? undefined : { opacity: 0 }}
              transition={{ duration: reduce ? 0 : 0.2 }}
              className="ct-field"
            >
              <label htmlFor="ct-organisation">
                Organisation name <span className="ct-req">*</span>
              </label>
              <input
                id="ct-organisation"
                name="organisationName"
                type="text"
                autoComplete="organization"
                maxLength={180}
                value={values.organisationName}
                onChange={(e) => onFieldChange("organisationName", e.target.value)}
                aria-invalid={Boolean(errors.organisationName)}
                aria-describedby={errors.organisationName ? "ct-err-organisationName" : undefined}
                placeholder="Company or institution name"
              />
              {errors.organisationName && (
                <span id="ct-err-organisationName" className="ct-field-error">
                  {errors.organisationName}
                </span>
              )}
            </motion.div>
          )}

          {category === "general_enquiry" && (
            <motion.div
              key="ge-subject"
              initial={reduce ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={reduce ? undefined : { opacity: 0 }}
              transition={{ duration: reduce ? 0 : 0.2 }}
              className="ct-field"
            >
              <label htmlFor="ct-subject">
                Subject <span className="ct-req">*</span>
              </label>
              <input
                id="ct-subject"
                name="subject"
                type="text"
                maxLength={200}
                value={values.subject}
                onChange={(e) => onFieldChange("subject", e.target.value)}
                aria-invalid={Boolean(errors.subject)}
                aria-describedby={errors.subject ? "ct-err-subject" : undefined}
                placeholder="Brief subject for your enquiry"
              />
              {errors.subject && (
                <span id="ct-err-subject" className="ct-field-error">
                  {errors.subject}
                </span>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Category-specific secondary row */}
      {category === "learning_guidance" && (
        <div className="ct-field-row">
          <div className="ct-field">
            <label htmlFor="ct-preferred-course">
              Preferred course or programme <span className="ct-opt">(Optional)</span>
            </label>
            <select
              id="ct-preferred-course"
              name="preferredCourse"
              value={values.preferredCourse}
              onChange={(e) => onFieldChange("preferredCourse", e.target.value)}
            >
              <option value="">Not sure yet / open to suggestions</option>
              {availableCourses.map((c) => (
                <option key={c.id} value={c.title}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>

          <div className="ct-field">
            <label htmlFor="ct-learning-objective">
              Learning objective <span className="ct-opt">(Optional)</span>
            </label>
            <select
              id="ct-learning-objective"
              name="learningObjective"
              value={values.learningObjective}
              onChange={(e) => onFieldChange("learningObjective", e.target.value)}
            >
              <option value="">Select an objective</option>
              {LEARNING_OBJECTIVES.map((obj) => (
                <option key={obj} value={obj}>
                  {obj}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {category === "learner_support" && (
        <div className="ct-field">
          <label htmlFor="ct-account-ref">
            Course name or account reference <span className="ct-opt">(Optional)</span>
          </label>
          <input
            id="ct-account-ref"
            name="accountReference"
            type="text"
            maxLength={140}
            value={values.accountReference}
            onChange={(e) => onFieldChange("accountReference", e.target.value)}
            placeholder="e.g. Modern Web Development or order/certificate ID"
          />
        </div>
      )}

      {category === "business_partnerships" && (
        <div className="ct-field">
          <label htmlFor="ct-partnership-type">
            Partnership enquiry type <span className="ct-opt">(Optional)</span>
          </label>
          <select
            id="ct-partnership-type"
            name="partnershipType"
            value={values.partnershipType}
            onChange={(e) => onFieldChange("partnershipType", e.target.value)}
          >
            <option value="">Select partnership type</option>
            {PARTNERSHIP_TYPES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="ct-field">
        <label htmlFor="ct-message">
          Message <span className="ct-req">*</span>
        </label>
        <textarea
          id="ct-message"
          name="message"
          rows={5}
          maxLength={4000}
          value={values.message}
          onChange={(e) => onFieldChange("message", e.target.value)}
          aria-invalid={Boolean(errors.message)}
          aria-describedby={errors.message ? "ct-err-message" : undefined}
          placeholder="Tell us about your goals, question, or how we can help..."
        />
        {errors.message && (
          <span id="ct-err-message" className="ct-field-error">
            {errors.message}
          </span>
        )}
      </div>

      {/* Honeypot spam protection (hidden from human visitors) */}
      <div className="ct-hp-field" aria-hidden="true">
        <label htmlFor="ct-website">Website</label>
        <input
          id="ct-website"
          name="website"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          value={values.website}
          onChange={(e) => onFieldChange("website", e.target.value)}
        />
      </div>

      <div className="ct-consents">
        <label className="ct-checkbox-row">
          <input
            type="checkbox"
            checked={values.privacyAcknowledged}
            onChange={(e) => onFieldChange("privacyAcknowledged", e.target.checked)}
            aria-invalid={Boolean(errors.privacyAcknowledged)}
          />
          <span>
            I acknowledge the{" "}
            <button
              type="button"
              className="ct-inline-link"
              onClick={() => navigate("/privacy-policy")}
            >
              Privacy Policy
            </button>{" "}
            and agree to LearnIsphere processing this enquiry to respond to my request.{" "}
            <span className="ct-req">*</span>
          </span>
        </label>
        {errors.privacyAcknowledged && (
          <span className="ct-field-error">{errors.privacyAcknowledged}</span>
        )}

        <label className="ct-checkbox-row ct-checkbox-optional">
          <input
            type="checkbox"
            checked={values.marketingConsent}
            onChange={(e) => onFieldChange("marketingConsent", e.target.checked)}
          />
          <span>
            Optional: I would also like to receive occasional updates on new LearnIsphere courses and
            editorial guides.
          </span>
        </label>
      </div>
    </div>
  );
}

export function ContactSubmissionState({
  referenceCode,
  categoryLabel,
  onReset,
  navigate,
}: {
  referenceCode: string;
  categoryLabel: string;
  onReset: () => void;
  navigate: NavigateFn;
}) {
  const reduce = useReducedMotion();

  return (
    <motion.div
      className="ct-confirmation"
      role="status"
      aria-live="polite"
      initial={reduce ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduce ? 0 : 0.35, ease: ABOUT_EASE }}
    >
      <div className="ct-confirm-badge" aria-hidden="true">
        ✓
      </div>
      <p className="ct-eyebrow">ENQUIRY RECEIVED</p>
      <h3 className="ct-confirm-title">Your next conversation starts here.</h3>
      <p className="ct-confirm-copy">
        Thank you for contacting LearnIsphere. Your enquiry under{" "}
        <strong>{categoryLabel}</strong> has been received and recorded for review.
      </p>

      {referenceCode && (
        <div className="ct-confirm-ref">
          <span>Reference</span>
          <strong>{referenceCode}</strong>
        </div>
      )}

      <div className="ct-confirm-actions">
        <button type="button" className="hm-btn-lime" onClick={() => navigate("/courses")}>
          Explore Courses
          <span aria-hidden="true">→</span>
        </button>
        <button type="button" className="hm-btn-ghost" onClick={() => navigate("/programmes")}>
          Explore Programmes
        </button>
        <button type="button" className="hm-text-link" onClick={() => navigate("/")}>
          Return to Homepage
        </button>
        <button type="button" className="hm-text-link" onClick={onReset}>
          Send Another Enquiry
        </button>
      </div>
    </motion.div>
  );
}

export function DynamicContactForm({
  category,
  onCategoryChange,
  courses,
  liveCategories,
  navigate,
  sectionRef,
}: {
  category: EnquiryCategory;
  onCategoryChange: (cat: EnquiryCategory) => void;
  courses: CommerceCourse[];
  liveCategories?: { name: string }[];
  navigate: NavigateFn;
  sectionRef: React.RefObject<HTMLElement | null>;
}) {
  const [values, setValues] = useState<FormState>({
    fullName: "",
    email: "",
    phone: "",
    areaOfInterest: "",
    preferredCourse: "",
    learningObjective: "",
    supportTopic: "",
    accountReference: "",
    organisationName: "",
    partnershipType: "",
    subject: "",
    message: "",
    privacyAcknowledged: false,
    marketingConsent: false,
    website: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);

  const availableCategories = useMemo(() => {
    const names = new Set<string>();
    (liveCategories || []).forEach((c) => {
      if (c.name?.trim()) names.add(c.name.trim());
    });
    courses.forEach((c) => {
      if (c.category?.trim()) names.add(c.category.trim());
    });
    if (names.size === 0) {
      fallbackCategories.forEach((c) => names.add(c.name));
    }
    return Array.from(names);
  }, [courses, liveCategories]);

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
    if (submitError) setSubmitError("");
  };

  const validateClient = (): Record<string, string> => {
    const next: Record<string, string> = {};
    if (values.fullName.trim().length < 2) {
      next.fullName = "Please enter your full name (at least 2 characters).";
    }
    const emailTrimmed = values.email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed)) {
      next.email = "Please enter a valid email address.";
    }
    const phoneTrimmed = values.phone.trim();
    if (phoneTrimmed && !/^[+\d\s().-]{6,30}$/.test(phoneTrimmed)) {
      next.phone = "Please enter a valid phone number.";
    }
    if (category === "learning_guidance" && !values.areaOfInterest) {
      next.areaOfInterest = "Please select an area of interest.";
    }
    if (category === "learner_support" && !values.supportTopic) {
      next.supportTopic = "Please select a support topic.";
    }
    if (category === "business_partnerships" && values.organisationName.trim().length < 2) {
      next.organisationName = "Please enter your organisation name.";
    }
    if (category === "general_enquiry" && values.subject.trim().length < 3) {
      next.subject = "Please enter a subject for your enquiry.";
    }
    if (values.message.trim().length < 10) {
      next.message = "Please enter a message of at least 10 characters.";
    }
    if (!values.privacyAcknowledged) {
      next.privacyAcknowledged = "Please acknowledge our Privacy Policy to proceed.";
    }
    return next;
  };

  const focusFirstError = (errs: Record<string, string>) => {
    const order: (keyof FormState)[] = [
      "fullName",
      "email",
      "phone",
      "areaOfInterest",
      "supportTopic",
      "organisationName",
      "subject",
      "message",
    ];
    const firstKey = order.find((k) => errs[k]);
    if (firstKey) {
      const el = document.querySelector<HTMLElement>(`[name="${firstKey}"]`);
      el?.focus();
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const clientErrors = validateClient();
    if (Object.keys(clientErrors).length > 0) {
      setErrors(clientErrors);
      focusFirstError(clientErrors);
      return;
    }

    setSubmitting(true);
    setSubmitError("");
    setErrors({});

    try {
      const res = await fetch("/api/public/contact/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          category,
          full_name: values.fullName.trim(),
          email: values.email.trim(),
          phone: values.phone.trim(),
          area_of_interest: values.areaOfInterest,
          preferred_course: values.preferredCourse,
          learning_objective: values.learningObjective,
          support_topic: values.supportTopic,
          account_reference: values.accountReference.trim(),
          organisation_name: values.organisationName.trim(),
          partnership_type: values.partnershipType,
          subject: values.subject.trim(),
          message: values.message.trim(),
          privacy_acknowledged: values.privacyAcknowledged,
          marketing_consent: values.marketingConsent,
          website: values.website,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        reference_code?: string;
        error?: string;
        fields?: Record<string, string>;
      };

      if (!res.ok || !data.ok) {
        if (data.fields) {
          const mapped: Record<string, string> = {};
          if (data.fields.full_name) mapped.fullName = data.fields.full_name;
          if (data.fields.email) mapped.email = data.fields.email;
          if (data.fields.phone) mapped.phone = data.fields.phone;
          if (data.fields.area_of_interest) mapped.areaOfInterest = data.fields.area_of_interest;
          if (data.fields.support_topic) mapped.supportTopic = data.fields.support_topic;
          if (data.fields.organisation_name) mapped.organisationName = data.fields.organisation_name;
          if (data.fields.subject) mapped.subject = data.fields.subject;
          if (data.fields.message) mapped.message = data.fields.message;
          if (data.fields.privacy_acknowledged) {
            mapped.privacyAcknowledged = data.fields.privacy_acknowledged;
          }
          setErrors(mapped);
        }
        setSubmitError(data.error || "Unable to submit your enquiry right now. Please try again.");
        return;
      }

      setSubmittedRef(data.reference_code || "INQ-RECEIVED");
    } catch {
      setSubmitError(
        "Network error while sending your enquiry. Your details are preserved—please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const resetForm = () => {
    setSubmittedRef(null);
    setErrors({});
    setSubmitError("");
    setValues((prev) => ({
      ...prev,
      areaOfInterest: "",
      preferredCourse: "",
      learningObjective: "",
      supportTopic: "",
      accountReference: "",
      organisationName: "",
      partnershipType: "",
      subject: "",
      message: "",
      privacyAcknowledged: false,
      marketingConsent: false,
      website: "",
    }));
  };

  const activeCategoryLabel =
    ENQUIRY_CATEGORIES.find((c) => c.id === category)?.label || "Enquiry";

  return (
    <section
      id="contact-enquiry-section"
      ref={sectionRef}
      className="ct-section ct-enquiry-section"
      aria-labelledby="ct-form-heading"
    >
      <div className="ct-container">
        <EnquiryTypeSelector selected={category} onChange={(cat) => {
          onCategoryChange(cat);
          setErrors({});
          setSubmitError("");
        }} />

        <div className="ct-form-shell">
          {submittedRef !== null ? (
            <ContactSubmissionState
              referenceCode={submittedRef}
              categoryLabel={activeCategoryLabel}
              onReset={resetForm}
              navigate={navigate}
            />
          ) : (
            <form className="ct-form" noValidate onSubmit={handleSubmit}>
              <div className="ct-form-header">
                <span className="ct-form-pill">{activeCategoryLabel}</span>
                <span className="ct-form-required-note">Fields marked * are required</span>
              </div>

              <ContactFormFields
                category={category}
                values={values}
                errors={errors}
                availableCategories={availableCategories}
                availableCourses={courses}
                onFieldChange={setField}
                navigate={navigate}
              />

              {submitError && (
                <div className="ct-submit-error" role="alert">
                  {submitError}
                </div>
              )}

              <div className="ct-form-footer">
                <button
                  type="submit"
                  disabled={submitting}
                  className="hm-btn-lime ct-submit-btn"
                >
                  {submitting ? "Sending Enquiry..." : "Send Your Enquiry"}
                  {!submitting && <span aria-hidden="true">→</span>}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* 04. Direct Contact Directory                                               */
/* -------------------------------------------------------------------------- */
export function ContactDirectory({
  siteSettings,
  onSelectCategory,
}: {
  siteSettings?: ContactSiteSettings;
  onSelectCategory: (cat: EnquiryCategory) => void;
}) {
  const primaryEmail = siteSettings?.primary_email || "contact@learnisphere.com";
  const supportEmail = siteSettings?.support_email || "support@learnisphere.com";
  const whatsappClean = (siteSettings?.whatsapp_number || "").replace(/[^\d]/g, "");

  const channels = [
    {
      label: "Email our team",
      detail: "General enquiries, programme information, and guidance",
      actionLabel: primaryEmail,
      href: `mailto:${primaryEmail}`,
      type: "link" as const,
    },
    {
      label: "Learner support",
      detail: "Course access, enrolment questions, and certificate verification",
      actionLabel: supportEmail,
      href: `mailto:${supportEmail}`,
      type: "link" as const,
    },
    {
      label: "Learning guidance",
      detail: "Not sure which course or programme fits your goals?",
      actionLabel: "Request guidance →",
      onClick: () => onSelectCategory("learning_guidance"),
      type: "button" as const,
    },
    {
      label: "Business & partnerships",
      detail: "Team learning programmes and institutional collaboration",
      actionLabel: "Start partnership enquiry →",
      onClick: () => onSelectCategory("business_partnerships"),
      type: "button" as const,
    },
    ...(whatsappClean
      ? [
          {
            label: "WhatsApp",
            detail: "Direct messaging channel",
            actionLabel: siteSettings?.whatsapp_number || "Open WhatsApp →",
            href: `https://wa.me/${whatsappClean}`,
            type: "external" as const,
          },
        ]
      : []),
  ];

  return (
    <section className="ct-section ct-directory-section" aria-labelledby="ct-directory-heading">
      <div className="ct-container ct-directory-layout">
        <div className="ct-directory-intro">
          <p className="ct-eyebrow">OTHER WAYS TO CONNECT</p>
          <h2 id="ct-directory-heading" className="ct-h2">
            Real people.
            <br />
            <span className="ct-serif-accent">Meaningful conversations.</span>
          </h2>
          <p className="ct-lead-copy">
            Reach the right LearnIsphere team directly using our verified communication channels.
          </p>
        </div>

        <div className="ct-directory-list">
          {channels.map((ch) => (
            <div key={ch.label} className="ct-directory-row">
              <div>
                <strong className="ct-directory-label">{ch.label}</strong>
                <p className="ct-directory-detail">{ch.detail}</p>
              </div>
              {ch.type === "button" ? (
                <button type="button" className="ct-directory-action" onClick={ch.onClick}>
                  {ch.actionLabel}
                </button>
              ) : (
                <a
                  href={ch.href}
                  target={ch.type === "external" ? "_blank" : undefined}
                  rel={ch.type === "external" ? "noreferrer" : undefined}
                  className="ct-directory-action"
                >
                  {ch.actionLabel}
                </a>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* 05. What Happens Next                                                      */
/* -------------------------------------------------------------------------- */
const JOURNEY_STAGES = [
  {
    num: "01",
    title: "Share your enquiry",
    body: "Tell us about your interests, requirements, or questions using the tailored form above.",
  },
  {
    num: "02",
    title: "We review your request",
    body: "Your enquiry is recorded with a reference code and directed to the appropriate team.",
  },
  {
    num: "03",
    title: "Move forward",
    body: "Receive clear, relevant information and practical guidance on your next steps.",
  },
];

export function ContactJourney() {
  const reduce = useReducedMotion();

  return (
    <section className="ct-section ct-journey-section" aria-labelledby="ct-journey-heading">
      <div className="ct-container">
        <div className="ct-journey-head">
          <p className="ct-eyebrow">WHAT HAPPENS NEXT</p>
          <h2 id="ct-journey-heading" className="ct-h2">
            From conversation to <span className="ct-serif-accent">clarity.</span>
          </h2>
        </div>

        <div className="ct-journey-track">
          <motion.div
            className="ct-journey-line"
            aria-hidden="true"
            initial={reduce ? false : { scaleX: 0 }}
            whileInView={{ scaleX: 1 }}
            viewport={{ once: true, amount: 0.4 }}
            transition={{ duration: reduce ? 0 : 0.75, ease: ABOUT_EASE }}
          />
          {JOURNEY_STAGES.map((stage) => (
            <div key={stage.num} className="ct-journey-step">
              <span className="ct-journey-num">{stage.num}</span>
              <h3 className="ct-journey-title">{stage.title}</h3>
              <p className="ct-journey-body">{stage.body}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* 06. Contact-Specific FAQ                                                   */
/* -------------------------------------------------------------------------- */
export function ContactFAQ({ navigate }: { navigate: NavigateFn }) {
  const [openIdx, setOpenIdx] = useState<number | null>(0);

  return (
    <section className="ct-section ct-faq-section" aria-labelledby="ct-faq-heading">
      <div className="ct-container ct-faq-split">
        <div className="ct-faq-left">
          <p className="ct-eyebrow">CONTACT FAQ</p>
          <h2 id="ct-faq-heading" className="ct-h2">
            Good questions.
            <br />
            <span className="ct-serif-accent">Clear answers.</span>
          </h2>
          <p className="ct-lead-copy">
            Quick answers about reaching our team, course access support, and privacy policies.
          </p>
          <div className="ct-faq-links">
            <button
              type="button"
              className="hm-text-link"
              onClick={() => navigate("/privacy-policy")}
            >
              Privacy Policy →
            </button>
            <button
              type="button"
              className="hm-text-link"
              onClick={() => navigate("/terms")}
            >
              Terms of Use →
            </button>
          </div>
        </div>

        <div className="hm-faq-list">
          {CONTACT_FAQS.map((item, idx) => {
            const isOpen = openIdx === idx;
            const panelId = `ct-faq-panel-${idx}`;
            const btnId = `ct-faq-btn-${idx}`;
            return (
              <div key={item.q} className={`hm-faq-row ${isOpen ? "is-open" : ""}`}>
                <button
                  id={btnId}
                  type="button"
                  className="hm-faq-trigger"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => setOpenIdx(isOpen ? null : idx)}
                >
                  <span className="hm-faq-num">{String(idx + 1).padStart(2, "0")}</span>
                  <span className="hm-faq-question">{item.q}</span>
                  <span className="hm-faq-icon" aria-hidden="true">
                    {isOpen ? "−" : "+"}
                  </span>
                </button>
                {isOpen && (
                  <div id={panelId} role="region" aria-labelledby={btnId} className="hm-faq-answer">
                    <p>{item.a}</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* 07. Signature Closing Statement                                            */
/* -------------------------------------------------------------------------- */
export function ContactClosingStatement({
  navigate,
  onStartConversation,
}: {
  navigate: NavigateFn;
  onStartConversation: () => void;
}) {
  return (
    <section className="ct-closing" aria-labelledby="ct-closing-heading">
      <div className="ct-container ct-closing-inner">
        <div className="ct-closing-mark" aria-hidden="true">
          <SignatureRibbonMark variant="lime" />
        </div>
        <h2 id="ct-closing-heading" className="ct-closing-title">
          Your ambition deserves <span className="ct-serif-accent">direction.</span>
        </h2>
        <p className="ct-closing-copy">
          Connect with LearnIsphere and discover your next learning opportunity.
        </p>
        <div className="ct-closing-actions">
          <button type="button" className="hm-btn-lime" onClick={onStartConversation}>
            Start a Conversation
            <span aria-hidden="true">→</span>
          </button>
          <button type="button" className="hm-btn-ghost" onClick={() => navigate("/courses")}>
            Explore Learning Paths
          </button>
        </div>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Main ContactPage Container + SEO                                           */
/* -------------------------------------------------------------------------- */
export function ContactPage({
  navigate,
  courses,
  liveCategories,
  siteSettings,
}: {
  navigate: NavigateFn;
  courses: CommerceCourse[];
  liveCategories?: { name: string }[];
  siteSettings?: ContactSiteSettings;
}) {
  const enquirySectionRef = useRef<HTMLElement | null>(null);
  const [category, setCategory] = useState<EnquiryCategory>("learning_guidance");

  useEffect(() => {
    const prevTitle = document.title;
    document.title = "Contact LearnIsphere | Learning Guidance & Support";

    const metaDesc = document.querySelector('meta[name="description"]');
    const prevDesc = metaDesc?.getAttribute("content") ?? null;
    if (metaDesc) {
      metaDesc.setAttribute(
        "content",
        "Connect with LearnIsphere for course guidance, learner support, professional enquiries and partnership opportunities.",
      );
    }

    const origin = window.location.origin;
    let canonical = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
    const createdCanonical = !canonical;
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.rel = "canonical";
      document.head.appendChild(canonical);
    }
    const prevCanonical = canonical.getAttribute("href");
    canonical.href = `${origin}/contact`;

    const ldScript = document.createElement("script");
    ldScript.type = "application/ld+json";
    ldScript.text = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "ContactPage",
      name: "Contact LearnIsphere | Learning Guidance & Support",
      url: `${origin}/contact`,
      mainEntity: {
        "@type": "Organization",
        name: "LearnIsphere",
        url: `${origin}/`,
        contactPoint: [
          {
            "@type": "ContactPoint",
            contactType: "customer support",
            email: siteSettings?.support_email || "support@learnisphere.com",
          },
        ],
      },
    });
    document.head.appendChild(ldScript);

    return () => {
      document.title = prevTitle;
      if (metaDesc && prevDesc !== null) {
        metaDesc.setAttribute("content", prevDesc);
      }
      if (canonical) {
        if (createdCanonical) canonical.remove();
        else if (prevCanonical) canonical.setAttribute("href", prevCanonical);
      }
      ldScript.remove();
    };
  }, [siteSettings?.support_email]);

  const scrollToEnquiry = () => {
    enquirySectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    window.setTimeout(() => {
      const nameInput = document.getElementById("ct-full-name");
      nameInput?.focus({ preventScroll: true });
    }, 350);
  };

  return (
    <main className="ct-page">
      <ContactHero navigate={navigate} onStartConversation={scrollToEnquiry} />
      <DynamicContactForm
        category={category}
        onCategoryChange={setCategory}
        courses={courses}
        liveCategories={liveCategories}
        navigate={navigate}
        sectionRef={enquirySectionRef}
      />
      <ContactDirectory
        siteSettings={siteSettings}
        onSelectCategory={(cat) => {
          setCategory(cat);
          scrollToEnquiry();
        }}
      />
      <ContactJourney />
      <ContactFAQ navigate={navigate} />
      <ContactClosingStatement navigate={navigate} onStartConversation={scrollToEnquiry} />
    </main>
  );
}
