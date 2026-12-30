import { SeekPage, tryCatch } from '@activepieces/core-utils';
import { OAuthApp } from '@activepieces/shared';
import { useQuery } from '@tanstack/react-query';
import { HttpStatusCode } from 'axios';

import { oauthAppsApi } from '@/features/connections/api/oauth-apps';
import { api } from '@/lib/api';

export function useOAuthAppsServed(): boolean {
  const { data } = useQuery({
    queryKey: ['librepieces-oauth-apps-served'],
    queryFn: async () => {
      const { error } = await tryCatch(() =>
        oauthAppsApi.listPlatformOAuth2Apps({ limit: 1 }),
      );
      return error === null;
    },
    staleTime: Infinity,
    retry: false,
  });
  return data ?? false;
}

async function listPlatformApps(): Promise<SeekPage<OAuthApp>> {
  const { data, error } = await tryCatch(() =>
    oauthAppsApi.listPlatformOAuth2Apps({ limit: 1000000, cursor: undefined }),
  );
  if (error === null) {
    return data;
  }
  if (
    api.isError(error) &&
    error.response?.status === HttpStatusCode.NotFound
  ) {
    return { data: [], next: null, previous: null };
  }
  throw error;
}

export const oauthAppsServed = { listPlatformApps };
