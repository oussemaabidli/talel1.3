import {
  useEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";

const joinClasses = (...values: Array<string | false | undefined>) =>
  values.filter(Boolean).join(" ");

export type ButtonVariant = "primary" | "secondary" | "tertiary" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "size"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  disabled,
  type = "button",
  className,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      type={type}
      className={joinClasses("tds-button", "tds-button--" + variant, "tds-button--" + size, className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    >
      {loading ? <span className="tds-spinner" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "id"> {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
}

export function TextField({ id, label, hint, error, className, ...props }: TextFieldProps) {
  const hintId = id + "-hint";
  const errorId = id + "-error";
  const describedBy = [props["aria-describedby"], hint ? hintId : "", error ? errorId : ""].filter(Boolean).join(" ") || undefined;

  return (
    <div className="tds-field">
      <label className="tds-label" htmlFor={id}>
        {label}
        {props.required ? <span aria-hidden="true" className="tds-required"> *</span> : null}
      </label>
      <input
        {...props}
        id={id}
        className={joinClasses("tds-control", error ? "tds-control--error" : "", className)}
        aria-invalid={error ? true : props["aria-invalid"]}
        aria-describedby={describedBy}
      />
      {hint ? <div className="tds-hint" id={hintId}>{hint}</div> : null}
      {error ? <div className="tds-error" id={errorId} role="alert">{error}</div> : null}
    </div>
  );
}

export interface SelectFieldProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "id"> {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
}

export function SelectField({ id, label, hint, error, className, children, ...props }: SelectFieldProps) {
  const hintId = id + "-hint";
  const errorId = id + "-error";
  const describedBy = [props["aria-describedby"], hint ? hintId : "", error ? errorId : ""].filter(Boolean).join(" ") || undefined;

  return (
    <div className="tds-field">
      <label className="tds-label" htmlFor={id}>
        {label}
        {props.required ? <span aria-hidden="true" className="tds-required"> *</span> : null}
      </label>
      <select
        {...props}
        id={id}
        className={joinClasses("tds-control", "tds-select", error ? "tds-control--error" : "", className)}
        aria-invalid={error ? true : props["aria-invalid"]}
        aria-describedby={describedBy}
      >
        {children}
      </select>
      {hint ? <div className="tds-hint" id={hintId}>{hint}</div> : null}
      {error ? <div className="tds-error" id={errorId} role="alert">{error}</div> : null}
    </div>
  );
}

export interface CardProps extends Omit<HTMLAttributes<HTMLElement>, "title"> {
  as?: "article" | "section" | "div";
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}

export function Card({ as = "article", title, description, actions, className, children, ...props }: CardProps) {
  const Tag = as;
  const headingId = useId();
  return (
    <Tag
      {...props}
      className={joinClasses("tds-card", className)}
      aria-labelledby={title ? headingId : props["aria-labelledby"]}
    >
      {title || description || actions ? (
        <header className="tds-card__header">
          <div>
            {title ? <h2 className="tds-card__title" id={headingId}>{title}</h2> : null}
            {description ? <p className="tds-card__description">{description}</p> : null}
          </div>
          {actions ? <div className="tds-card__actions">{actions}</div> : null}
        </header>
      ) : null}
      {children ? <div className="tds-card__body">{children}</div> : null}
    </Tag>
  );
}

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  className?: string;
  description?: ReactNode;
  children: ReactNode;
  closeLabel?: string;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
}

export function Dialog({
  open,
  onClose,
  title,
  className,
  description,
  children,
  closeLabel = "Fermer la fenêtre",
  closeOnBackdrop = true,
  closeOnEscape = true,
}: DialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return undefined;

    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const panel = panelRef.current;
    const focusableSelector = [
      "a[href]",
      "button:not([disabled])",
      "input:not([disabled])",
      "select:not([disabled])",
      "textarea:not([disabled])",
      "[tabindex]:not([tabindex='-1'])",
    ].join(",");
    const focusables = () => Array.from(panel?.querySelectorAll<HTMLElement>(focusableSelector) ?? []);
    const first = focusables()[0];
    (first ?? panel)?.focus();

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && closeOnEscape) {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusables();
      if (items.length === 0) {
        event.preventDefault();
        panel?.focus();
        return;
      }
      const firstItem = items[0];
      const lastItem = items[items.length - 1];
      if (event.shiftKey && document.activeElement === firstItem) {
        event.preventDefault();
        lastItem.focus();
      } else if (!event.shiftKey && document.activeElement === lastItem) {
        event.preventDefault();
        firstItem.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previousFocusRef.current?.isConnected) previousFocusRef.current.focus();
    };
  }, [open, closeOnEscape]);

  if (!open) return null;

  return (
    <div
      className="tds-dialog-backdrop"
      onMouseDown={(event) => {
        if (closeOnBackdrop && event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className={joinClasses("tds-dialog", className)}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
      >
        <header className="tds-dialog__header">
          <div>
            <h2 className="tds-dialog__title" id={titleId}>{title}</h2>
            {description ? <p className="tds-dialog__description" id={descriptionId}>{description}</p> : null}
          </div>
          <button className="tds-icon-button" type="button" onClick={onClose} aria-label={closeLabel}>
            <span aria-hidden="true">×</span>
          </button>
        </header>
        <div className="tds-dialog__content">{children}</div>
      </div>
    </div>
  );
}

export interface ConfirmDialogProps extends Omit<DialogProps, "children"> {
  message: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  confirmVariant?: "primary" | "danger";
  busy?: boolean;
  closeOnConfirm?: boolean;
  onConfirm: () => void;
}

export function ConfirmDialog({
  message,
  confirmLabel = "Confirmer",
  cancelLabel = "Annuler",
  confirmVariant = "danger",
  busy = false,
  closeOnConfirm = true,
  onConfirm,
  onClose,
  ...dialogProps
}: ConfirmDialogProps) {
  return (
    <Dialog {...dialogProps} onClose={onClose}>
      <p className="tds-confirm-message">{message}</p>
      <div className="tds-dialog__actions">
        <Button variant="secondary" type="button" onClick={onClose}>{cancelLabel}</Button>
        <Button
          variant={confirmVariant}
          type="button"
          onClick={() => {
            onConfirm();
            if (closeOnConfirm) onClose();
          }}
          loading={busy}
        >
          {confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}

export type ToastTone = "success" | "error" | "warning" | "info";

export interface ToastItem {
  id: string;
  type: ToastTone;
  message: string;
  action?: {
    label: string;
    onAction: () => void;
  };
}

export interface ToastViewportProps {
  items: readonly ToastItem[];
  onDismiss: (id: string) => void;
  label?: string;
}

export function ToastViewport({ items, onDismiss, label = "Notifications" }: ToastViewportProps) {
  if (items.length === 0) return null;
  const symbols: Record<ToastTone, string> = { success: "✓", error: "!", warning: "!", info: "i" };

  return (
    <div className="tds-toast-viewport" role="region" aria-label={label}>
      {items.map((item) => (
        <div
          className="tds-toast"
          data-tone={item.type}
          role={item.type === "error" ? "alert" : "status"}
          aria-atomic="true"
          key={item.id}
        >
          <span className="tds-toast__symbol" aria-hidden="true">{symbols[item.type]}</span>
          <span className="tds-toast__message">{item.message}</span>
          {item.action ? (
            <button className="tds-toast__action" type="button" onClick={item.action.onAction}>
              {item.action.label}
            </button>
          ) : null}
          <button
            className="tds-icon-button tds-toast__dismiss"
            type="button"
            onClick={() => onDismiss(item.id)}
            aria-label={"Fermer la notification : " + item.message}
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
      ))}
    </div>
  );
}

export type StatusTone = "neutral" | "success" | "warning" | "error" | "info";

export interface StatusBadgeProps extends HTMLAttributes<HTMLSpanElement> {
  label: ReactNode;
  tone?: StatusTone;
}

export function StatusBadge({ label, tone = "neutral", className, ...props }: StatusBadgeProps) {
  return (
    <span {...props} className={joinClasses("tds-badge", className)} data-tone={tone}>
      {label}
    </span>
  );
}

export interface AvatarProps extends Omit<HTMLAttributes<HTMLSpanElement>, "children"> {
  name: string;
  src?: string;
  size?: "sm" | "md" | "lg";
}

function initialsFor(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : parts[0].slice(0, 2)).toUpperCase();
}

export function Avatar({ name, src, size = "md", className, ...props }: AvatarProps) {
  if (src) {
    return <img {...props} className={joinClasses("tds-avatar", "tds-avatar--" + size, className)} src={src} alt={name} />;
  }
  return (
    <span
      {...props}
      className={joinClasses("tds-avatar", "tds-avatar--" + size, "tds-avatar--fallback", className)}
      role="img"
      aria-label={name}
    >
      {initialsFor(name)}
    </span>
  );
}

export interface EmptyStateProps {
  title: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
}

export function EmptyState({ title, description, icon, action }: EmptyStateProps) {
  const headingId = useId();
  return (
    <section className="tds-empty-state" aria-labelledby={headingId}>
      {icon ? <div className="tds-empty-state__icon" aria-hidden="true">{icon}</div> : null}
      <h2 className="tds-empty-state__title" id={headingId}>{title}</h2>
      {description ? <p className="tds-empty-state__description">{description}</p> : null}
      {action ? <div className="tds-empty-state__action">{action}</div> : null}
    </section>
  );
}

export interface SkeletonProps extends HTMLAttributes<HTMLSpanElement> {
  width?: string | number;
  height?: string | number;
  shape?: "text" | "circle" | "rect";
}

export function Skeleton({ width, height, shape = "rect", className, style, ...props }: SkeletonProps) {
  return (
    <span
      {...props}
      className={joinClasses("tds-skeleton", "tds-skeleton--" + shape, className)}
      style={{ width, height, ...style }}
      aria-hidden="true"
    />
  );
}

export interface TabItem {
  id: string;
  label: ReactNode;
  count?: number;
  panelId?: string;
}

export interface TabsProps {
  items: readonly TabItem[];
  value: string;
  onChange: (value: string) => void;
  label?: string;
}

export function Tabs({ items, value, onChange, label = "Sections" }: TabsProps) {
  const tabRefs = useRef(new Map<string, HTMLButtonElement>());

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    let nextIndex = currentIndex;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % items.length;
    else if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + items.length) % items.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = items.length - 1;
    else return;
    event.preventDefault();
    const next = items[nextIndex];
    if (next) {
      onChange(next.id);
      tabRefs.current.get(next.id)?.focus();
    }
  };

  return (
    <div className="tds-tabs" role="tablist" aria-label={label}>
      {items.map((item, index) => (
        <button
          key={item.id}
          ref={(node) => {
            if (node) tabRefs.current.set(item.id, node);
            else tabRefs.current.delete(item.id);
          }}
          id={"tds-tab-" + item.id}
          className="tds-tab"
          type="button"
          role="tab"
          aria-selected={value === item.id}
          aria-controls={item.panelId}
          tabIndex={value === item.id ? 0 : -1}
          onClick={() => onChange(item.id)}
          onKeyDown={(event) => handleKeyDown(event, index)}
        >
          <span>{item.label}</span>
          {item.count !== undefined ? <span className="tds-tab__count">{item.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

export interface PaginationProps {
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
  label?: string;
}

export function Pagination({ page, pageCount, onPageChange, label = "Pagination" }: PaginationProps) {
  if (pageCount <= 1) return null;
  const safePage = Math.min(Math.max(1, page), pageCount);
  const start = Math.max(1, Math.min(safePage - 2, pageCount - 4));
  const end = Math.min(pageCount, start + 4);
  const pages = Array.from({ length: end - start + 1 }, (_, index) => start + index);

  return (
    <nav className="tds-pagination" aria-label={label}>
      <Button
        variant="secondary"
        size="sm"
        type="button"
        disabled={safePage <= 1}
        onClick={() => onPageChange(safePage - 1)}
        aria-label={"Page précédente"}
      >
        {"Précédent"}
      </Button>
      {pages.map((pageNumber) => (
        <Button
          key={pageNumber}
          variant={pageNumber === safePage ? "primary" : "tertiary"}
          size="sm"
          type="button"
          aria-current={pageNumber === safePage ? "page" : undefined}
          aria-label={"Page " + pageNumber}
          onClick={() => onPageChange(pageNumber)}
        >
          {pageNumber}
        </Button>
      ))}
      <Button
        variant="secondary"
        size="sm"
        type="button"
        disabled={safePage >= pageCount}
        onClick={() => onPageChange(safePage + 1)}
        aria-label={"Page suivante"}
      >
        {"Suivant"}
      </Button>
    </nav>
  );
}

export interface RatingProps {
  value: number;
  max?: number;
  onChange?: (value: number) => void;
  label?: string;
  className?: string;
}

export function Rating({ value, max = 5, onChange, label = "Note", className }: RatingProps) {
  const safeMax = Math.max(1, Math.floor(max));
  const safeValue = Math.min(Math.max(0, value), safeMax);
  const roundedValue = Math.round(safeValue);

  if (!onChange) {
    return (
      <span className={joinClasses("tds-rating", className)} role="img" aria-label={safeValue +  " sur " + safeMax + " étoiles"}>
        {Array.from({ length: safeMax }, (_, index) => (
          <span className={index < roundedValue ? "tds-rating__star is-filled" : "tds-rating__star"} aria-hidden="true" key={index}>★</span>
        ))}
      </span>
    );
  }

  const radioRefs = useRef(new Map<number, HTMLButtonElement>());
  const selectedTabStop = roundedValue > 0 ? roundedValue : 1;

  return (
    <div className={joinClasses("tds-rating", className)} role="radiogroup" aria-label={label} aria-orientation="horizontal">
      {Array.from({ length: safeMax }, (_, index) => {
        const rating = index + 1;
        return (
          <button
            className={rating <= roundedValue ? "tds-rating__star is-filled" : "tds-rating__star"}
            type="button"
            role="radio"
            aria-checked={roundedValue === rating}
            tabIndex={selectedTabStop === rating ? 0 : -1}
            ref={(node) => {
              if (node) radioRefs.current.set(rating, node);
              else radioRefs.current.delete(rating);
            }}
            aria-label={rating +  " sur " + safeMax + " étoiles"}
            key={rating}
            onClick={() => onChange(rating)}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight" || event.key === "ArrowUp") {
                event.preventDefault();
                const nextRating = Math.min(safeMax, rating + 1);
                onChange(nextRating);
                radioRefs.current.get(nextRating)?.focus();
              } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
                event.preventDefault();
                const nextRating = Math.max(1, rating - 1);
                onChange(nextRating);
                radioRefs.current.get(nextRating)?.focus();
              }
            }}
          >
            ★
          </button>
        );
      })}
    </div>
  );
}
