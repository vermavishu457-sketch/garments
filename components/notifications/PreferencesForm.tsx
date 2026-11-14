'use client';

import { Bell, Lock, Mail, Megaphone } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { WhatsAppIcon } from '@/components/blocks/shared/icons';
import { ActionForm, FieldError, SubmitButton } from '@/components/forms/ActionForm';
import { Switch } from '@/components/ui/controls';
import { Link } from '@/lib/i18n/navigation';
import { saveNotificationPreferences } from '@/lib/notifications/actions';
import { notificationCopy } from './copy';

export type PreferencesFormProps = {
  locale: 'en' | 'hi';
  /** address transactional mail goes to (null → none on file) */
  email: string | null;
  /** formatted mobile number WhatsApp messages go to (null → none on file) */
  phone: string | null;
  initial: { whatsapp: boolean; marketing: boolean; inApp: boolean };
};

/** One preference: icon, title, explanation and a switch (or a lock for the always-on row). */
function Row({
  icon,
  title,
  text,
  detail,
  control,
  labelId,
}: {
  icon: ReactNode;
  title: string;
  text: string;
  detail?: ReactNode;
  control: ReactNode;
  labelId: string;
}) {
  return (
    <li className="flex items-start gap-3.5 py-5 first:pt-0 last:pb-0">
      <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-full bg-foreground/5 text-foreground [&_svg]:size-4">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p id={labelId} className="text-sm font-semibold">
          {title}
        </p>
        <p id={`${labelId}-text`} className="mt-1 text-sm leading-relaxed text-muted-foreground">
          {text}
        </p>
        {detail ? <div className="mt-1.5 text-xs text-muted-foreground">{detail}</div> : null}
      </div>
      {/* 44px touch target around the switch */}
      <div className="flex min-h-11 shrink-0 items-center">{control}</div>
    </li>
  );
}

export function PreferencesForm({ locale, email, phone, initial }: PreferencesFormProps) {
  const t = notificationCopy[locale].prefs;
  const id = useId();
  const [whatsapp, setWhatsapp] = useState(initial.whatsapp);
  const [marketing, setMarketing] = useState(initial.marketing);
  const [inApp, setInApp] = useState(initial.inApp);
  const profileLink = (
    <Link
      href="/account/profile"
      className="font-medium text-brand-strong underline-offset-4 hover:underline"
    >
      {t.profileLink}
    </Link>
  );

  return (
    <ActionForm action={saveNotificationPreferences}>
      <input type="hidden" name="locale" value={locale} />
      <ul className="divide-y divide-border">
        <Row
          labelId={`${id}-email`}
          icon={<Mail aria-hidden="true" />}
          title={t.emailTitle}
          text={t.emailText}
          detail={
            email ? (
              t.emailTo(email)
            ) : (
              <>
                {t.emailMissing} {profileLink}
              </>
            )
          }
          control={
            <span className="inline-flex items-center gap-1.5 rounded-full bg-foreground/5 px-2.5 py-1 text-xs font-medium text-muted-foreground">
              <Lock className="size-3" aria-hidden="true" />
              {t.alwaysOn}
            </span>
          }
        />
        <Row
          labelId={`${id}-whatsapp`}
          icon={<WhatsAppIcon aria-hidden="true" />}
          title={t.whatsappTitle}
          text={t.whatsappText}
          detail={
            <>
              {phone ? (
                t.whatsappTo(phone)
              ) : (
                <>
                  {t.whatsappMissing} {profileLink}
                </>
              )}
              <FieldError name="whatsapp" />
            </>
          }
          control={
            <Switch
              name="whatsapp"
              checked={whatsapp}
              onCheckedChange={setWhatsapp}
              disabled={!phone && !whatsapp}
              aria-labelledby={`${id}-whatsapp`}
              aria-describedby={`${id}-whatsapp-text`}
            />
          }
        />
        <Row
          labelId={`${id}-marketing`}
          icon={<Megaphone aria-hidden="true" />}
          title={t.marketingTitle}
          text={t.marketingText}
          control={
            <Switch
              name="marketing"
              checked={marketing}
              onCheckedChange={setMarketing}
              aria-labelledby={`${id}-marketing`}
              aria-describedby={`${id}-marketing-text`}
            />
          }
        />
        <Row
          labelId={`${id}-inapp`}
          icon={<Bell aria-hidden="true" />}
          title={t.inAppTitle}
          text={t.inAppText}
          control={
            <Switch
              name="in_app"
              checked={inApp}
              onCheckedChange={setInApp}
              aria-labelledby={`${id}-inapp`}
              aria-describedby={`${id}-inapp-text`}
            />
          }
        />
      </ul>
      <div className="mt-6 border-t border-border pt-5">
        <SubmitButton variant="brand">{t.save}</SubmitButton>
      </div>
    </ActionForm>
  );
}
