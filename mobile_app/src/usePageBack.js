import { useEffect } from 'react';

// The visible page gets first chance to close a dialog or editor.
export function usePageBack(register, handleBack) {
  useEffect(() => {
    register(handleBack);
    return () => register(null);
  }, [register, handleBack]);
}
