import i18n from 'i18next';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';

import { PageProps, PluginApi, Translate, UiKit } from '../sdk/web';

import { pluginSocket } from './plugin-socket';
import { pluginRegistry } from './registry';

export const pagePropsFactory = {
  create({ pluginId }: { pluginId: string }): PageProps {
    return {
      plugin: { id: pluginId },
      ui: UI_KIT,
      api: pluginApi({ pluginId }),
      t: pluginTranslate({ pluginId }),
    };
  },
  translate({ pluginId, key }: { pluginId: string; key: string }): string {
    return pluginTranslate({ pluginId })(key);
  },
};

function pluginApi({ pluginId }: { pluginId: string }): PluginApi {
  const base = `/v1/plugins/${pluginId}`;
  return {
    get: (path, query) => api.get(`${base}${path}`, query),
    post: (path, body) => api.post(`${base}${path}`, body),
    delete: (path) => api.delete(`${base}${path}`),
    errorMessage: (error) => pluginErrorMessage({ error }),
    websocket: (path, options) =>
      pluginSocket.open({ pluginId, path, options }),
  };
}

function pluginErrorMessage({ error }: { error: unknown }): string | null {
  if (api.isError(error)) {
    const data: unknown = error.response?.data;
    if (
      typeof data === 'object' &&
      data !== null &&
      'message' in data &&
      typeof data.message === 'string'
    ) {
      return data.message;
    }
  }
  return api.serverErrorMessage(error) ?? null;
}

function pluginTranslate({ pluginId }: { pluginId: string }): Translate {
  return (key, values) =>
    i18n.t(pluginRegistry.translationKey({ pluginId, key }), {
      ...values,
      defaultValue: key,
    });
}

const UI_KIT: UiKit = {
  Button,
  Input,
  Textarea,
  Label,
  Switch,
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
  toast: {
    success: (message) => {
      toast.success(message);
    },
    error: (message) => {
      toast.error(message);
    },
  },
};
