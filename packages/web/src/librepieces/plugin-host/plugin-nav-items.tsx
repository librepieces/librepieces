import { useTranslation } from 'react-i18next';

import { ApSidebarItem } from '@/app/components/sidebar/ap-sidebar-item';

import { pagePropsFactory } from './page-props';
import { usePluginAccess } from './plugin-routes';
import { pluginRegistry } from './registry';

export function PluginNavItems() {
  useTranslation();
  const hasAccess = usePluginAccess();
  const items = pluginRegistry
    .list()
    .flatMap((plugin) =>
      (plugin.menu ?? [])
        .filter(
          (item) =>
            item.placement !== 'platform-admin' && hasAccess(item.access),
        )
        .map((item) => ({ pluginId: plugin.id, item })),
    );
  return (
    <>
      {items.map(({ pluginId, item }) => (
        <ApSidebarItem
          key={`${pluginId}${item.path}`}
          type="link"
          to={pluginRegistry.pagePath({ pluginId, path: item.path })}
          icon={item.icon}
          label={pagePropsFactory.translate({ pluginId, key: item.label })}
        />
      ))}
    </>
  );
}
