import i18n from 'i18next';

import { PagePlacement, WebPlugin } from '../sdk/web';

const modules = import.meta.glob<unknown>(
  '../../../../librepieces/plugins/installed/*/web.js',
  { eager: true, import: 'default' },
);

const plugins: WebPlugin[] = Object.entries(modules).flatMap(
  ([file, candidate]) => {
    if (!isWebPlugin(candidate)) {
      console.error(`[pluginHost] ${file} does not export a web plugin`);
      return [];
    }
    return [candidate];
  },
);

let translationsAdded = false;

export const pluginRegistry = {
  list(): WebPlugin[] {
    if (!translationsAdded) {
      translationsAdded = true;
      addTranslations();
    }
    return plugins;
  },
  translationKey,
  basePath({ pluginId }: { pluginId: string }): string {
    return `/plugins/${pluginId}`;
  },
  pagePath({
    pluginId,
    path,
    placement,
  }: {
    pluginId: string;
    path: string;
    placement?: PagePlacement;
  }): string {
    const base = `/plugins/${pluginId}${path}`;
    return placement === 'platform-admin' ? `/platform${base}` : base;
  },
};

function addTranslations(): void {
  for (const plugin of plugins) {
    for (const [language, bundle] of Object.entries(
      plugin.translations ?? {},
    )) {
      i18n.addResourceBundle(
        language,
        'translation',
        Object.fromEntries(
          Object.entries(bundle).map(([key, value]) => [
            translationKey({ pluginId: plugin.id, key }),
            value,
          ]),
        ),
        true,
        true,
      );
    }
  }
}

function translationKey({
  pluginId,
  key,
}: {
  pluginId: string;
  key: string;
}): string {
  return `plugin:${pluginId}:${key}`;
}

function isWebPlugin(value: unknown): value is WebPlugin {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'string'
  );
}
