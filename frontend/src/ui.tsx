import { createContext, useContext, useEffect, useId, useRef, useState, type ComponentProps, type FormEventHandler, type ReactNode } from 'react';

const visibilityKey = 'finora.hideAmounts';
const AmountVisibility = createContext({ hidden: false, toggle() {} });

export function AmountVisibilityProvider({ children }: { children: ReactNode }) {
  const [hidden, setHidden] = useState(() => sessionStorage.getItem(visibilityKey) === 'true');

  function toggle() {
    const next = !hidden;
    sessionStorage.setItem(visibilityKey, String(next));
    setHidden(next);
  }

  return <AmountVisibility.Provider value={{ hidden, toggle }}>{children}</AmountVisibility.Provider>;
}

export function useAmountVisibility() {
  return useContext(AmountVisibility);
}

export function IconButton({ className = '', children, ...props }: ComponentProps<'button'> & { 'aria-label': string }) {
  return <button type="button" className={`icon-button ${className}`} {...props}>{children}</button>;
}

export function Skeleton({ label }: { label: string }) {
  return <div className="skeleton-panel panel" role="status">
    <span className="visually-hidden">{label}</span>
    <span aria-hidden="true" /><span aria-hidden="true" /><span aria-hidden="true" />
  </div>;
}

export function ConfirmDialog({ title, children, busy, error, confirm, onSubmit, onCancel }: {
  title: string; children: ReactNode; busy: boolean; error: string; confirm: string;
  onSubmit: FormEventHandler<HTMLFormElement>; onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (typeof element.showModal === 'function') element.showModal();
    else element.open = true;
    return () => { if (element.open && typeof element.close === 'function') element.close(); };
  }, []);

  return <dialog ref={dialog} className="confirm-dialog" aria-labelledby={titleId} aria-describedby={descriptionId}
    onCancel={event => { event.preventDefault(); if (!busy) onCancel(); }}>
    <form className="form-panel" onSubmit={onSubmit}>
      <h2 id={titleId}>{title}</h2>
      <p id={descriptionId} className="muted">{children}</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="actions">
        <button type="button" className="button secondary" disabled={busy} onClick={onCancel} autoFocus>Отмена</button>
        <button className="button danger" disabled={busy}>{confirm}</button>
      </div>
    </form>
  </dialog>;
}
