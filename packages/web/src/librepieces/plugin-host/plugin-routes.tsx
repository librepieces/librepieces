import { ReactElement, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation } from 'react-router-dom';

import { PageTitle } from '@/app/components/page-title';
import { useIsPlatformAdmin } from '@/hooks/authorization-hooks';
import { RouteHandle, shellHandles } from '@/lib/shell-handle';

import { PageAccess, PluginPage } from '../sdk/web';

import { pagePropsFactory } from './page-props';
import { pluginRegistry } from './registry';

export const pluginRoutes = pluginRegistry
  .list()
  .flatMap((plugin) =>
    (plugin.pages ?? []).flatMap((page) =>
      pageRoutes({ pluginId: plugin.id, page }),
    ),
  );

export function usePluginAccess(): (access: PageAccess) => boolean {
  const isPlatformAdmin = useIsPlatformAdmin();
  return (access) => access === 'platform-user' || isPlatformAdmin;
}

function pageRoutes({
  pluginId,
  page,
}: {
  pluginId: string;
  page: PluginPage;
}): PluginRoute[] {
  const appPath = pluginRegistry.pagePath({ pluginId, path: page.path });
  const element = <PluginPageElement pluginId={pluginId} page={page} />;
  if (page.placement !== 'platform-admin') {
    return [{ path: appPath, element }];
  }
  return [
    {
      path: pluginRegistry.pagePath({
        pluginId,
        path: page.path,
        placement: 'platform-admin',
      }),
      element,
      handle: shellHandles.platform,
    },
    { path: appPath, element: <PlatformPageRedirect /> },
  ];
}

function PlatformPageRedirect() {
  const location = useLocation();
  return (
    <Navigate to={`/platform${location.pathname}${location.search}`} replace />
  );
}

function PluginPageElement({
  pluginId,
  page,
}: {
  pluginId: string;
  page: PluginPage;
}) {
  useTranslation();
  const hasAccess = usePluginAccess();
  const pageProps = useMemo(
    () => pagePropsFactory.create({ pluginId }),
    [pluginId],
  );
  const access =
    page.placement === 'platform-admin' ? 'platform-admin' : page.access;
  if (!hasAccess(access)) {
    return <Navigate to="/" replace />;
  }
  const Page = page.component;
  return (
    <PageTitle title={pageProps.t(page.title)}>
      <Page {...pageProps} />
    </PageTitle>
  );
}

type PluginRoute = {
  path: string;
  element: ReactElement;
  handle?: RouteHandle;
};
