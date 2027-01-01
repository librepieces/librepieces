import { t } from 'i18next';

import { SidebarItemType } from '@/app/components/sidebar/ap-sidebar-item';

import { PlatformAdminGroup } from '../sdk/web';

import { pagePropsFactory } from './page-props';
import { pluginRegistry } from './registry';

function withPluginItems({
  groups,
}: {
  groups: PlatformNavGroup[];
}): PlatformNavGroup[] {
  const items = pluginRegistry.list().flatMap((plugin) =>
    (plugin.menu ?? [])
      .filter((item) => item.placement === 'platform-admin')
      .map((item) => ({
        group: item.group ?? DEFAULT_GROUP,
        item: {
          to: pluginRegistry.pagePath({
            pluginId: plugin.id,
            path: item.path,
            placement: 'platform-admin',
          }),
          label: pagePropsFactory.translate({
            pluginId: plugin.id,
            key: item.label,
          }),
          icon: item.icon,
        },
      })),
  );
  if (items.length === 0) {
    return groups;
  }
  const placed = groups.map((group) => ({
    ...group,
    items: [
      ...group.items,
      ...items
        .filter((entry) => t(GROUP_LABELS[entry.group]) === group.label)
        .map((entry) => entry.item),
    ],
  }));
  const homeless = items.filter(
    (entry) =>
      !groups.some((group) => group.label === t(GROUP_LABELS[entry.group])),
  );
  return homeless.length === 0
    ? placed
    : [
        ...placed,
        { label: t('Plugins'), items: homeless.map((entry) => entry.item) },
      ];
}

export const pluginPlatformNav = { withPluginItems };

const DEFAULT_GROUP: PlatformAdminGroup = 'platform';

const GROUP_LABELS: Record<PlatformAdminGroup, string> = {
  platform: 'Platform',
  integrations: 'Integrations',
  resources: 'Resources',
  security: 'Security',
  developers: 'Developers',
  operations: 'Operations',
  account: 'Account',
};

type PlatformNavGroup = {
  label: string;
  items: Pick<
    SidebarItemType,
    'to' | 'label' | 'icon' | 'locked' | 'featureKey' | 'isActive' | 'subItems'
  >[];
};
