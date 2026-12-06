import {
  Children,
  cloneElement,
  forwardRef,
  isValidElement,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type RefObject,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { cn } from "../lib/utils";

type ButtonVariant = "primary" | "danger" | "ghost";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    { className, variant = "primary", loading = false, disabled, children, ...props },
    ref,
  ) {
    const { t } = useTranslation();
    const styles: Record<ButtonVariant, string> = {
      primary: "bg-accent text-white hover:bg-blue-800",
      danger: "bg-alert text-white hover:bg-alert-hover",
      ghost: "border border-border bg-page text-foreground hover:bg-surface",
    };

    return (
      <button
        {...props}
        ref={ref}
        disabled={disabled || loading}
        className={cn(
          "inline-flex min-h-12 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60",
          styles[variant],
          className,
        )}
      >
        {loading && <Spinner label={t("app.loading")} size="small" />}
        {children}
      </button>
    );
  },
);

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  variant?: ButtonVariant;
}

export function IconButton({
  label,
  variant = "ghost",
  className,
  children,
  ...props
}: IconButtonProps) {
  return (
    <Button
      {...props}
      variant={variant}
      aria-label={label}
      className={cn("h-12 w-12 p-0", className)}
    >
      {children}
    </Button>
  );
}

export type FormFieldProps = {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: ReactNode;
};

export function FormField({
  id,
  label,
  hint,
  error,
  required = false,
  children,
}: FormFieldProps) {
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  const control = Children.map(children, (child) => {
    if (!isValidElement(child)) return child;
    return cloneElement(
      child as ReactElement<{
        "aria-describedby"?: string;
        "aria-invalid"?: boolean;
        "aria-required"?: boolean;
        required?: boolean;
      }>,
      {
        "aria-describedby": describedBy,
        "aria-invalid": error ? true : undefined,
        "aria-required": required ? true : undefined,
        required: required ? true : undefined,
      },
    );
  });

  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold text-foreground">
        {label}
        {required && (
          <span aria-hidden="true" className="ml-1 text-alert">
            *
          </span>
        )}
      </label>
      {control}
      {hint && !error && (
        <p id={`${id}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-sm font-medium text-alert">
          {error}
        </p>
      )}
    </div>
  );
}

export const TextField = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement>
>(function TextField({ className, ...props }, ref) {
  return (
    <input
      {...props}
      ref={ref}
      className={cn(
        "min-h-12 w-full rounded-[10px] border border-border bg-page px-3 text-base text-foreground placeholder:text-muted focus:border-accent disabled:cursor-not-allowed disabled:bg-surface",
        className,
      )}
    />
  );
});

export function PasswordField(props: InputHTMLAttributes<HTMLInputElement>) {
  return <TextField {...props} type="password" autoComplete={props.autoComplete ?? "current-password"} />;
}

export function Select({
  className,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={cn(
        "min-h-12 w-full rounded-[10px] border border-border bg-page px-3 text-base text-foreground focus:border-accent disabled:cursor-not-allowed disabled:bg-surface",
        className,
      )}
    >
      {children}
    </select>
  );
}

export function Textarea({
  className,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={cn(
        "min-h-28 w-full rounded-[10px] border border-border bg-page p-3 text-base text-foreground placeholder:text-muted focus:border-accent",
        className,
      )}
    />
  );
}

export const AppButton = Button;
export const AppInput = TextField;
export const AppSelect = Select;
export const AppModal = Modal;

export function AppTable({
  columns,
  rows,
  rowKey,
  empty = "No records found.",
}: {
  columns: { key: string; label: string; render?: (row: Record<string, unknown>) => ReactNode }[];
  rows: Record<string, unknown>[];
  rowKey: string;
  empty?: string;
}) {
  return (
    <div className="overflow-x-auto rounded-xl shadow-sm ring-1 bg-page ring-border">
      <table className="w-full min-w-[560px] text-left text-sm">
        <thead className="text-xs bg-surface text-muted"><tr>{columns.map((column) => <th key={column.key} className="px-4 py-3 font-semibold">{column.label}</th>)}</tr></thead>
        <tbody className="divide-y divide-border">{rows.map((row) => <tr key={String(row[rowKey])} className="text-foreground hover:bg-surface/70">{columns.map((column) => <td key={column.key} className="px-4 py-3">{column.render ? column.render(row) : String(row[column.key] ?? "—")}</td>)}</tr>)}</tbody>
      </table>
      {!rows.length && <p className="px-4 py-8 text-center text-sm text-muted">{empty}</p>}
    </div>
  );
}

export function Checkbox({
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      type="checkbox"
      className={cn("h-5 w-5 accent-accent", className)}
    />
  );
}

export function Switch({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-8 w-14 shrink-0 items-center rounded-full p-1 transition-colors disabled:opacity-60",
        checked ? "bg-success" : "bg-muted",
      )}
    >
      <span
        className={cn(
          "h-6 w-6 rounded-full bg-page transition-transform",
          checked && "translate-x-6",
        )}
      />
    </button>
  );
}

export function Badge({
  children,
  tone = "neutral",
  className,
}: {
  children: ReactNode;
  tone?: "neutral" | "info" | "success" | "warning" | "critical";
  className?: string;
}) {
  const tones = {
    neutral: "bg-surface text-foreground",
    info: "bg-accent/10 text-accent",
    success: "bg-success/10 text-success",
    warning: "bg-warning/10 text-warning",
    critical: "bg-alert/10 text-alert",
  };
  return (
    <span
      className={cn(
        "inline-flex min-h-7 items-center rounded-full px-2.5 text-xs font-semibold",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Card({
  children,
  className,
  ...props
}: HTMLAttributes<HTMLElement>) {
  return (
    <section
      {...props}
      className={cn(
        "rounded-xl border border-border bg-page p-4 shadow-sm",
        className,
      )}
    >
      {children}
    </section>
  );
}

export function Spinner({
  label,
  size = "medium",
}: {
  label: string;
  size?: "small" | "medium";
}) {
  return (
    <span
      role="status"
      aria-label={label}
      className={cn(
        "inline-block animate-spin rounded-full border-2 border-current border-r-transparent",
        size === "small" ? "h-4 w-4" : "h-8 w-8",
      )}
    />
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("block animate-pulse rounded-md bg-border", className)}
    />
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="grid justify-items-center gap-2 py-10 text-center">
      <h2 className="text-lg font-bold text-foreground">{title}</h2>
      <p className="max-w-md text-sm text-muted">{description}</p>
      {action}
    </div>
  );
}

export function AppAlert({
  variant = "error",
  title,
  message,
  children,
  onRetry,
  onDismiss,
  className,
}: {
  variant?: "error" | "warning" | "info" | "success";
  title?: string;
  message?: string;
  children?: ReactNode;
  onRetry?: () => void;
  onDismiss?: () => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const isAssertive = variant === "error" || variant === "warning";
  const styles = {
    error: "border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] text-[var(--color-danger-text)]",
    warning: "border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] text-[var(--color-warning-text)]",
    info: "border-[var(--color-info-border)] bg-[var(--color-info-bg)] text-[var(--color-info-text)]",
    success: "border-[var(--color-ok-border)] bg-[var(--color-ok-bg)] text-[var(--color-ok-text)]",
  };
  const Icon = variant === "success" ? CheckCircle2 : variant === "info" ? Info : AlertTriangle;

  return (
    <div
      role={isAssertive ? "alert" : "status"}
      aria-live={isAssertive ? "assertive" : "polite"}
      className={cn(
        "flex items-start gap-3 rounded-xl border p-4 text-sm shadow-sm",
        styles[variant],
        className,
      )}
    >
      <Icon aria-hidden="true" size={18} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1 space-y-1">
        {title && <p className="font-bold">{title}</p>}
        {(message || children) && (
          <div className="text-sm leading-relaxed">{message ?? children}</div>
        )}
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="mt-2 inline-flex min-h-9 items-center rounded-lg border border-current/30 px-3 text-xs font-semibold hover:bg-current/10"
          >
            {t("app.retry")}
          </button>
        )}
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t("app.dismiss")}
          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg hover:bg-current/10"
        >
          <X size={15} />
        </button>
      )}
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div role="alert" className="grid justify-items-start gap-3 rounded-xl border border-alert/30 bg-alert/10 p-4">
      <p className="text-sm text-alert">{message}</p>
      {onRetry && (
        <Button variant="ghost" onClick={onRetry}>
          {t("app.retry")}
        </Button>
      )}
    </div>
  );
}

export function OfflineState({
  lastUpdated,
  children,
}: {
  lastUpdated: Date;
  children?: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  return (
    <section
      role="status"
      className="grid gap-2 rounded-xl border border-warning/30 bg-warning/10 p-4 text-warning"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">{t("errors.offline")}</p>
        <time dateTime={lastUpdated.toISOString()} className="text-sm">
          {t("app.lastUpdated", {
            time:             new Intl.DateTimeFormat(i18n.language, {
              dateStyle: "medium",
              timeStyle: "short",
            }).format(lastUpdated),
          })}
        </time>
      </div>
      {children}
    </section>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLElement>(null);
  useDialogFocus(open, onClose, dialogRef);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-foreground/20 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        ref={dialogRef}
        className="max-h-[90vh] w-full max-w-lg overflow-auto rounded-xl bg-page p-5 text-foreground shadow-xl"
      >
        <header className="mb-4 flex items-center justify-between gap-4">
          <h2 className="text-lg font-bold">{title}</h2>
          <IconButton label={t("app.close")} onClick={onClose}>
            ×
          </IconButton>
        </header>
        {children}
      </section>
    </div>
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <div className="grid gap-5">
        <div>{children}</div>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t("app.cancel")}
          </Button>
          <Button variant="danger" onClick={onConfirm}>
            {t("app.confirm")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function Drawer({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLElement>(null);
  useDialogFocus(open, onClose, dialogRef);
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 bg-foreground/20"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        ref={dialogRef}
        className="ml-auto h-full w-full max-w-lg overflow-auto bg-page p-5 text-foreground shadow-xl"
      >
        <header className="mb-5 flex items-center justify-between gap-4">
          <h2 className="text-lg font-bold">{title}</h2>
          <IconButton label={t("app.close")} onClick={onClose}>×</IconButton>
        </header>
        {children}
      </section>
    </div>
  );
}

export function BottomSheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLElement>(null);
  useDialogFocus(open, onClose, dialogRef);
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end bg-foreground/20 sm:items-center sm:justify-center sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        ref={dialogRef}
        className="max-h-[90vh] w-full overflow-auto rounded-t-2xl bg-page p-5 text-foreground sm:max-w-lg sm:rounded-2xl"
      >
        <header className="mb-4 flex items-center justify-between">
          <h2 className="font-bold">{title}</h2>
          <IconButton label={t("app.close")} onClick={onClose}>×</IconButton>
        </header>
        {children}
      </section>
    </div>
  );
}

function useDialogFocus(
  open: boolean,
  onClose: () => void,
  dialogRef: RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement;
    dialogRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, [dialogRef, onClose, open]);
}

export function Tabs({
  tabs,
  value,
  onChange,
}: {
  tabs: Array<{ value: string; label: string; content: ReactNode }>;
  value: string;
  onChange: (value: string) => void;
}) {
  const active = tabs.find((tab) => tab.value === value) ?? tabs[0];
  return (
    <div>
      <div role="tablist" className="flex gap-1 border-b border-border">
        {tabs.map((tab) => (
          <button
            key={tab.value}
            id={`tab-${tab.value}`}
            type="button"
            role="tab"
            aria-selected={tab.value === value}
            aria-controls={`panel-${tab.value}`}
            onClick={() => onChange(tab.value)}
            className={cn(
              "min-h-12 border-b-2 px-4 text-sm font-semibold",
              tab.value === value
                ? "border-accent text-accent"
                : "border-transparent text-muted",
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {active && (
        <div
          id={`panel-${active.value}`}
          role="tabpanel"
          aria-labelledby={`tab-${active.value}`}
          tabIndex={0}
          className="py-4"
        >
          {active.content}
        </div>
      )}
    </div>
  );
}

export function Toast({
  message,
  onDismiss,
  tone = "info",
}: {
  message: string;
  onDismiss?: () => void;
  tone?: "info" | "success" | "error";
}) {
  const { t } = useTranslation();
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      aria-live={tone === "error" ? "assertive" : "polite"}
      className={cn(
        "flex items-center justify-between gap-3 rounded-xl border p-3 text-sm",
        tone === "error"
          ? "border-alert/30 bg-alert/10 text-alert"
          : tone === "success"
            ? "border-success/30 bg-success/10 text-success"
            : "border-accent/30 bg-accent/10 text-accent",
      )}
    >
      <span>{message}</span>
      {onDismiss && (
        <button type="button" className="min-h-12 min-w-12" aria-label={t("app.dismiss")} onClick={onDismiss}>
          ×
        </button>
      )}
    </div>
  );
}

export interface TableColumn<T> {
  key: keyof T & string;
  label: string;
  render?: (row: T) => ReactNode;
}

export function Table<T extends Record<string, unknown>>({
  columns,
  rows,
  emptyTitle,
  emptyDescription,
}: {
  columns: Array<TableColumn<T>>;
  rows: T[];
  emptyTitle: string;
  emptyDescription: string;
}) {
  const [sortKey, setSortKey] = useState<keyof T & string | null>(null);
  const [ascending, setAscending] = useState(true);
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(0);
  const pageSize = 5;
  const { t } = useTranslation();

  const filteredRows = useMemo(() => {
    const normalizedFilter = filter.trim().toLocaleLowerCase();
    const filtered = normalizedFilter
      ? rows.filter((row) =>
          Object.values(row).some((value) =>
            String(value ?? "").toLocaleLowerCase().includes(normalizedFilter),
          ),
        )
      : [...rows];
    if (!sortKey) return filtered;
    return filtered.sort((left, right) => {
      const a = String(left[sortKey] ?? "");
      const b = String(right[sortKey] ?? "");
      return (ascending ? 1 : -1) * a.localeCompare(b, undefined, { numeric: true });
    });
  }, [ascending, filter, rows, sortKey]);

  const pageCount = Math.ceil(filteredRows.length / pageSize);
  const pageRows = filteredRows.slice(page * pageSize, (page + 1) * pageSize);

  return (
    <div className="grid gap-3">
      <TextField
        type="search"
        aria-label={t("table.filter")}
        placeholder={t("table.filterPlaceholder")}
        value={filter}
        onChange={(event) => {
          setFilter(event.target.value);
          setPage(0);
        }}
        className="max-w-xs"
      />
      {pageRows.length === 0 ? (
        <EmptyState title={emptyTitle} description={emptyDescription} />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="bg-surface text-muted">
              <tr>
                {columns.map((column) => (
                  <th key={column.key} scope="col" className="p-3">
                    <button
                      type="button"
                      className="font-semibold"
                      aria-label={t("table.sortBy", { label: column.label })}
                      onClick={() => {
                        if (sortKey === column.key) setAscending((current) => !current);
                        else {
                          setSortKey(column.key);
                          setAscending(true);
                        }
                      }}
                    >
                      {column.label}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pageRows.map((row, index) => (
                <tr key={String(row.id ?? row._id ?? index)} className="border-t border-border">
                  {columns.map((column) => (
                    <td key={column.key} className="p-3">
                      {column.render ? column.render(row) : String(row[column.key] ?? "")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pageCount > 1 && (
        <div className="flex items-center justify-end gap-3 text-sm">
          <Button variant="ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>
            {t("table.previous")}
          </Button>
          <span aria-live="polite">
            {t("table.page", { current: page + 1, total: pageCount })}
          </span>
          <Button
            variant="ghost"
            disabled={page + 1 >= pageCount}
            onClick={() => setPage(page + 1)}
          >
            {t("table.next")}
          </Button>
        </div>
      )}
    </div>
  );
}

export function StatCard({
  label,
  value,
  detail,
}: {
  label: string;
  value: ReactNode;
  detail?: string;
}) {
  return (
    <Card>
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 text-2xl font-bold text-foreground">{value}</p>
      {detail && <p className="mt-1 text-xs text-muted">{detail}</p>}
    </Card>
  );
}

export function Tooltip({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const child = Children.only(children);
  if (!isValidElement(child)) return child;
  return cloneElement(child, {
    title: label,
    "aria-label": label,
  } as HTMLAttributes<HTMLElement>);
}

export function ChartCard({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <Card>
      <h2 className="mb-4 text-base font-bold">{title}</h2>
      <div role="figure" aria-label={title} className="min-h-40">
        {children}
      </div>
    </Card>
  );
}
