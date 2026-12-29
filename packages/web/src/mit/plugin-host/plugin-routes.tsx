import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router-dom';

import { PageTitle } from '@/app/components/page-title';
import { useIsPlatformAdmin } from '@/hooks/authorization-hooks';

import { PageAccess, PluginPage } from '../sdk/web';

import { pagePropsFactory } from './page-props';
import { pluginRegistry } from './registry';

export const pluginRoutes = pluginRegistry.list().flatMap((plugin) =>
  (plugin.pages ?? []).map((page) => ({
    path: `${pluginRegistry.basePath({ pluginId: plugin.id })}${page.path}`,
    element: <PluginPageElement pluginId={plugin.id} page={page} />,
  })),
);

export function usePluginAccess(): (access: PageAccess) => boolean {
  const isPlatformAdmin = useIsPlatformAdmin();
  return (access) => access === 'platform-user' || isPlatformAdmin;
}

function PluginPageElement({
  pluginId,
  page,
}: {
  pluginId: string;
  page: PluginPage;
}) {
  const { i18n } = useTranslation();
  const hasAccess = usePluginAccess();
  const props = useMemo(
    () => pagePropsFactory.create({ pluginId }),
    [pluginId, i18n.language],
  );
  if (!hasAccess(page.access)) {
    return <Navigate to="/" replace />;
  }
  const Page = page.component;
  return (
    <PageTitle title={props.t(page.title)}>
      <Page {...props} />
    </PageTitle>
  );
}
