import { useState, useEffect, useCallback } from 'react';
import { getState, subscribe, AppState } from '../store/appStore';

export function useStore(): AppState {
  const [, forceUpdate] = useState(0);
  
  useEffect(() => {
    return subscribe(() => forceUpdate(n => n + 1));
  }, []);
  
  return getState();
}

export function useStoreSelector<T>(selector: (s: AppState) => T): T {
  const [value, setValue] = useState(() => selector(getState()));
  
  useEffect(() => {
    return subscribe(() => {
      const next = selector(getState());
      setValue(prev => {
        // Simple shallow comparison
        if (prev === next) return prev;
        return next;
      });
    });
  }, [selector]);
  
  return value;
}
