import { getTranslations } from 'next-intl/server';
import { Button } from '@/components/ui/button';
import { Link } from '@/lib/i18n/navigation';

export default async function NotFound() {
  const t = await getTranslations('common');
  return (
    <div className="container flex min-h-[70vh] flex-col items-start justify-center py-20">
      <p className="eyebrow mb-4">404</p>
      <h1 className="text-display-xl">{t('notFound.title')}</h1>
      <p className="mt-4 max-w-md text-lg text-muted-foreground">{t('notFound.text')}</p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Button asChild variant="brand" size="lg">
          <Link href="/">{t('notFound.home')}</Link>
        </Button>
        <Button asChild variant="outline" size="lg">
          <Link href="/products">{t('notFound.catalog')}</Link>
        </Button>
      </div>
    </div>
  );
}
