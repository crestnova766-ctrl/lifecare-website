import { useCallback, useEffect, useRef, useState } from "react";

// useAsync(fn, deps) -> { data, error, loading, reload, setData }
// - fn may be an inline arrow; only `deps` (and reload()) trigger a re-run.
// - data is whatever fn resolves to (for api calls: the raw body {data,total,...}).
// - responses from superseded runs are ignored.
export function useAsync(fn, deps = []) {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const runId = useRef(0);
  const [tick, setTick] = useState(0);
  const [state, setState] = useState({ data: undefined, error: null, loading: true });

  useEffect(() => {
    const id = ++runId.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    Promise.resolve()
      .then(() => fnRef.current())
      .then(
        (data) => {
          if (id === runId.current) setState({ data, error: null, loading: false });
        },
        (error) => {
          if (id === runId.current) setState((s) => ({ data: s.data, error, loading: false }));
        }
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  useEffect(
    () => () => {
      runId.current += 1;
    },
    []
  );

  const reload = useCallback(() => setTick((t) => t + 1), []);
  const setData = useCallback(
    (updater) =>
      setState((s) => ({ ...s, data: typeof updater === "function" ? updater(s.data) : updater })),
    []
  );

  return { data: state.data, error: state.error, loading: state.loading, reload, setData };
}

export default useAsync;
