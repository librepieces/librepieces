import { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';

import { authenticationSession } from '@/lib/authentication-session';
import { FROM_QUERY_PARAM } from '@/lib/navigation-utils';

export function SignedInOnly({ children }: SignedInOnlyProps) {
  const location = useLocation();
  if (!authenticationSession.isLoggedIn()) {
    return (
      <Navigate
        to={`/sign-in?${FROM_QUERY_PARAM}=${location.pathname}${location.search}`}
        replace
      />
    );
  }
  return <>{children}</>;
}

type SignedInOnlyProps = {
  children: ReactNode;
};
