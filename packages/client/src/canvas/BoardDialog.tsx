import { useRef, type ReactNode, type RefObject } from "react";
import "./board-tools.css";

export function BoardDialog({ title, label = title, children, onOpen, dialogRef }: {
  title: string;
  label?: string;
  children: ReactNode;
  onOpen?: () => void;
  dialogRef?: RefObject<HTMLDialogElement | null>;
}) {
  const internalRef = useRef<HTMLDialogElement>(null);
  const dialog = dialogRef ?? internalRef;
  return <>
    <button type="button" className="board-tool" aria-label={title} onClick={() => {
      dialog.current?.showModal();
      onOpen?.();
    }}>{label}</button>
    <dialog ref={dialog} className="board-dialog" aria-label={title}
      onKeyDown={(event) => event.stopPropagation()}>
      <header><h2>{title}</h2><button type="button" onClick={() => dialog.current?.close()} aria-label={`Close ${title}`}>×</button></header>
      {children}
    </dialog>
  </>;
}