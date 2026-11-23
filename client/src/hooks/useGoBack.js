import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';

// Back, one step: the previous screen in this tab's history, exactly as it was left (its filters,
// tab and page are in its URL). When there is no earlier screen in the app (a link opened in a new
// tab, a reload of the first page), it goes to `fallback` instead, the screen's parent.
// React Router numbers the entries it creates (history.state.idx); 0 is the first one in the app.
export function canGoBack() {
  return (window.history.state?.idx ?? 0) > 0;
}

export function useGoBack() {
  const navigate = useNavigate();
  return useCallback(
    (fallback) => {
      if (canGoBack()) navigate(-1);
      else if (fallback) navigate(fallback);
    },
    [navigate]
  );
}
