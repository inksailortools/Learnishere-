import { formatCoursePrice, type CommerceCourse } from "../lib/commerce";
import { getProgrammeImage } from "../lib/programmes";
import { Icon } from "./SiteIcon";

type Navigate = (to: string) => void;

export function CourseCard({
  course,
  navigate,
  addToCart,
}: {
  course: CommerceCourse;
  navigate: Navigate;
  addToCart: (course: CommerceCourse) => void;
  buyNow?: (course: CommerceCourse) => void;
}) {
  const image = getProgrammeImage(course);
  const hasDiscount =
    course.price_available &&
    course.list_price &&
    course.price &&
    Number(course.list_price) > Number(course.price);

  return (
    <article className="cc-card">
      <button
        type="button"
        className="cc-card__media"
        onClick={() => navigate(`/course/${course.slug}`)}
        aria-label={`View ${course.title}`}
      >
        <img
          src={image}
          alt={course.title}
          width={640}
          height={400}
          loading="lazy"
          decoding="async"
        />
        {course.type && <span className="cc-card__type">{course.type}</span>}
      </button>

      <div className="cc-card__body">
        <div className="cc-card__meta">
          <span>{course.category}</span>
          {course.duration && (
            <>
              <span aria-hidden="true">·</span>
              <span>{course.duration}</span>
            </>
          )}
          {(course.level || course.difficulty) && (
            <>
              <span aria-hidden="true">·</span>
              <span>{course.level || course.difficulty}</span>
            </>
          )}
        </div>

        <h3
          className="cc-card__title"
          onClick={() => navigate(`/course/${course.slug}`)}
        >
          {course.title}
        </h3>

        <p className="cc-card__desc">{course.description}</p>

        <div className="cc-card__foot">
          <div className="cc-card__price">
            {course.price_available ? (
              <>
                <strong>{formatCoursePrice(course.price, course.currency)}</strong>
                {hasDiscount && (
                  <span className="cc-card__discount">
                    <s>{formatCoursePrice(course.list_price, course.currency)}</s>
                    {course.discount_percent > 0 && (
                      <small>Save {course.discount_percent}%</small>
                    )}
                  </span>
                )}
              </>
            ) : (
              <span className="cc-card__unavailable">Price currently unavailable</span>
            )}
          </div>

          <div className="cc-card__actions">
            <button
              type="button"
              className="cc-btn-secondary"
              disabled={!course.purchasable}
              onClick={() => addToCart(course)}
            >
              Add to Cart
            </button>
            <button
              type="button"
              className="cc-btn-primary"
              onClick={() => navigate(`/course/${course.slug}`)}
            >
              <span>View Course</span>
              <Icon name="arrow" size={14} />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
