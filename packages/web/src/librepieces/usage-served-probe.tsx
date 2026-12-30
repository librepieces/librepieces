import { useEffect } from 'react';

import { billingQueries } from '@/features/billing';

export function UsageServedProbe({
  platformId,
  onServed,
}: UsageServedProbeProps) {
  const { isSuccess } = billingQueries.usePlatformSubscription(
    platformId,
    true,
  );
  useEffect(() => {
    if (isSuccess) {
      onServed();
    }
  }, [isSuccess, onServed]);
  return null;
}

type UsageServedProbeProps = {
  platformId: string;
  onServed: () => void;
};
