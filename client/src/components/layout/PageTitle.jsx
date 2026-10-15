import { createContext, useContext, useEffect } from 'react';

// Lets a details page name itself ("Farah Nabil", "CSEN 301") in the breadcrumb and the browser
// tab, instead of the generic "Details" the shell derives from the path.
export const PageTitleContext = createContext(() => {});

// usePageTitle(student?.fullName): nothing is shown until the name is known
export function usePageTitle(label) {
  const setLabel = useContext(PageTitleContext);
  useEffect(() => {
    if (!label) return undefined;
    setLabel(label);
    return () => setLabel(null);
  }, [label, setLabel]);
}
