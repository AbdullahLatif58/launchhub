export interface FieldKeyboardHandlers {
  onConfirm?: () => void;
  onAdd?: () => void;
}

/**
 * Shared F1 / F2 keyboard handler used by all canonical form controls and repeatable fields.
 * - F1: Confirm / enter the current field.
 * - F2: Trigger the Add action for the current repeatable field.
 */
export function handleFieldKeyDown(
  event: { key: string; preventDefault?: () => void; stopPropagation?: () => void },
  handlers: FieldKeyboardHandlers,
): boolean {
  if (event.key === 'F1') {
    event.preventDefault?.();
    handlers.onConfirm?.();
    return true;
  }
  if (event.key === 'F2') {
    event.preventDefault?.();
    handlers.onAdd?.();
    return true;
  }
  return false;
}
