import { useEffect, useRef } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { formatCoursePrice, type CommerceCourse } from "../../lib/commerce";
import { ABOUT_EASE } from "../AboutMotion";
import { Icon } from "../SiteIcon";

type Navigate = (to: string) => void;

export function ProgrammeCompareTray({
  selected,
  onRemove,
  onClear,
  onOpenCompare,
}: {
  selected: CommerceCourse[];
  onRemove: (slug: string) => void;
  onClear: () => void;
  onOpenCompare: () => void;
}) {
  const reduce = useReducedMotion();

  return (
    <AnimatePresence>
      {selected.length > 0 && (
        <motion.aside
          className="pr-compare-tray"
          aria-label="Selected programmes for comparison"
          initial={reduce ? false : { opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, y: 20 }}
          transition={{ duration: reduce ? 0 : 0.25, ease: ABOUT_EASE }}
        >
          <div className="pr-compare-tray__inner">
            <div className="pr-compare-tray__list">
              <span className="pr-compare-tray__label">
                Compare ({selected.length}/3):
              </span>
              {selected.map((c) => (
                <span key={c.slug} className="pr-compare-chip">
                  <span>{c.title}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${c.title} from comparison`}
                    onClick={() => onRemove(c.slug)}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>

            <div className="pr-compare-tray__actions">
              <button type="button" className="pr-clear-btn" onClick={onClear}>
                Clear
              </button>
              <button
                type="button"
                className="pr-compare-launch"
                disabled={selected.length < 2}
                onClick={onOpenCompare}
              >
                {selected.length < 2
                  ? "Select 1 more to compare"
                  : `Compare ${selected.length} Programmes`}
              </button>
            </div>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

export function ProgrammeComparison({
  open,
  programmes,
  onClose,
  onRemove,
  navigate,
}: {
  open: boolean;
  programmes: CommerceCourse[];
  onClose: () => void;
  onRemove: (slug: string) => void;
  navigate: Navigate;
}) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    closeBtnRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || programmes.length === 0) return null;

  const rows: {
    label: string;
    render: (c: CommerceCourse) => string;
  }[] = [
    { label: "Programme Type", render: (c) => c.type || "Not specified" },
    { label: "Subject", render: (c) => c.category || "Not specified" },
    { label: "Duration", render: (c) => c.duration || "Not specified on record" },
    {
      label: "Learning Level",
      render: (c) => c.level || c.difficulty || "Not specified on record",
    },
    { label: "Learning Format", render: () => "Online self-paced" },
    {
      label: "Entry Requirements",
      render: (c) => c.prerequisites?.trim() || "Not specified on record",
    },
    {
      label: "Curriculum Overview",
      render: (c) =>
        c.modules && c.modules.length > 0
          ? `${c.modules.length} structured modules`
          : c.overview || c.description || "See programme page",
    },
    {
      label: "Credential / Completion",
      render: (c) =>
        c.certificate_information?.trim() ||
        c.qualification ||
        "See individual programme details",
    },
    {
      label: "Published Fee",
      render: (c) =>
        c.price_available
          ? formatCoursePrice(c.selling_price ?? c.price, c.currency)
          : "Price unavailable",
    },
  ];

  return (
    <div
      className="pr-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="compare-modal-title"
      onClick={onClose}
    >
      <div className="pr-modal" onClick={(e) => e.stopPropagation()}>
        <div className="pr-modal__head">
          <div>
            <p className="ed-eyebrow" style={{ marginBottom: 6 }}>
              Side-by-Side Comparison
            </p>
            <h2 id="compare-modal-title">Compare Selected Programmes</h2>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="pr-modal__close"
            onClick={onClose}
            aria-label="Close comparison"
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <div className="pr-compare-table-wrap">
          <table className="pr-compare-table">
            <thead>
              <tr>
                <th scope="col">Attribute</th>
                {programmes.map((c) => (
                  <th key={c.slug} scope="col">
                    <div className="pr-compare-col-head">
                      <span>{c.title}</span>
                      <button
                        type="button"
                        onClick={() => onRemove(c.slug)}
                        aria-label={`Remove ${c.title}`}
                      >
                        Remove
                      </button>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.label}>
                  <th scope="row">{row.label}</th>
                  {programmes.map((c) => (
                    <td key={`${c.slug}-${row.label}`}>{row.render(c)}</td>
                  ))}
                </tr>
              ))}
              <tr>
                <th scope="row">Programme Details</th>
                {programmes.map((c) => (
                  <td key={`${c.slug}-link`}>
                    <button
                      type="button"
                      className="ed-link-btn"
                      onClick={() => {
                        onClose();
                        navigate(`/course/${c.slug}`);
                      }}
                    >
                      View Programme <Icon name="arrow" size={14} />
                    </button>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
