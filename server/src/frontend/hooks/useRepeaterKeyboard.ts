'use client';

import { useCallback } from 'react';
import type React from 'react';
import { handleFieldKeyDown, type FieldKeyboardHandlers } from '../lib/keyboard-controls';

export function useRepeaterKeyboard(handlers: FieldKeyboardHandlers) {
  return useCallback(
    (event: React.KeyboardEvent<HTMLElement>) => {
      handleFieldKeyDown(event, handlers);
    },
    [handlers],
  );
}
