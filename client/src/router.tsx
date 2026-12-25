import {
  useCallback,
  useEffect,
  useState,
  type AnchorHTMLAttributes,
  type MouseEvent,
} from 'react';

interface AppLocation {
  pathname: string;
  search: string;
}

/** Small history router for the few routes this app needs. */
export function useRouter(): {
  pathname: string;
  search: string;
  navigate: (to: string) => void;
} {
  const [location, setLocation] = useState<AppLocation>(() => ({
    pathname: window.location.pathname,
    search: window.location.search,
  }));

  useEffect(() => {
    const onPopState = () => {
      setLocation({ pathname: window.location.pathname, search: window.location.search });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((to: string) => {
    const url = new URL(to, window.location.origin);
    const next = { pathname: url.pathname, search: url.search };
    const current = window.location.pathname + window.location.search;
    if (current !== next.pathname + next.search) {
      window.history.pushState(null, '', next.pathname + next.search);
    }
    setLocation(next);
    window.scrollTo(0, 0);
  }, []);

  return { pathname: location.pathname, search: location.search, navigate };
}

interface LinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  to: string;
  navigate: (to: string) => void;
}

export function Link({ to, navigate, onClick, children, ...rest }: LinkProps) {
  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    onClick?.(event);
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    navigate(to);
  }

  return (
    <a href={to} onClick={handleClick} {...rest}>
      {children}
    </a>
  );
}
