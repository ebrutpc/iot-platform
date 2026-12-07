import { useEffect, useState, type DependencyList } from 'react';

export interface AsyncState<T> {
  data: T | undefined;
  error: Error | undefined;
  loading: boolean;
  /** Replace the loaded data (e.g. with a live update). */
  setData: (update: (current: T | undefined) => T | undefined) => void;
}

/** Runs `load` when `deps` change; ignores results of superseded runs. */
export function useAsync<T>(load: () => Promise<T>, deps: DependencyList): AsyncState<T> {
  const [state, setState] = useState<{ data?: T; error?: Error; loading: boolean }>({
    loading: true,
  });

  useEffect(() => {
    let current = true;
    setState((s) => ({ ...s, loading: true, error: undefined }));
    load().then(
      (data) => current && setState({ data, loading: false }),
      (error: unknown) =>
        current &&
        setState({
          error: error instanceof Error ? error : new Error(String(error)),
          loading: false,
        }),
    );
    return () => {
      current = false;
    };
  }, deps);

  return {
    data: state.data,
    error: state.error,
    loading: state.loading,
    setData: (update) => setState((s) => ({ ...s, data: update(s.data) })),
  };
}
