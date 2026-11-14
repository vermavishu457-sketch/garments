'use client';

import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import { Button } from '@/components/ui/button';

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations('common');
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="container flex min-h-[60vh] flex-col items-start justify-center py-20">
      <h1 className="text-display-lg">{t('errorPage.title')}</h1>
      <p className="mt-4 max-w-md text-muted-foreground">{t('errorPage.text')}</p>
      <Button className="mt-8" onClick={reset}>
        {t('errorPage.retry')}
      </Button>
      {error.digest ? (
        <p className="mt-6 font-mono text-xs text-muted-foreground">Ref: {error.digest}</p>
      ) : null}
    </div>
  );
}
