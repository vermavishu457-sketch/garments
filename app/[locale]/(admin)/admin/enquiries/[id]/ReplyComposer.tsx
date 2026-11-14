'use client';

import { Send } from 'lucide-react';
import { useState } from 'react';
import { ActionForm, FieldError, FormError, SubmitButton } from '@/components/forms/ActionForm';
import { Field } from '@/components/ui/field';
import { Input, NativeSelect, Textarea } from '@/components/ui/input';
import type { CannedReply } from '@/lib/admin/enquiries';
import { replyToEnquiry } from '@/lib/admin/enquiries-actions';
import { cn } from '@/lib/utils';

type Lang = 'en' | 'hi';

/**
 * E-mail reply box with canned templates (English / Hindi). A template only
 * fills the fields; staff edit before sending. Picking another template never
 * silently discards text that was typed by hand.
 */
export function ReplyComposer({
  enquiryId,
  to,
  templates,
  defaultLanguage,
  defaultSubject,
}: {
  enquiryId: string;
  to: string;
  templates: CannedReply[];
  defaultLanguage: Lang;
  defaultSubject: string;
}) {
  const [language, setLanguage] = useState<Lang>(defaultLanguage);
  const [templateId, setTemplateId] = useState('');
  const [subject, setSubject] = useState(defaultSubject);
  const [body, setBody] = useState('');
  // true while the body is exactly what a template produced (safe to replace)
  const [pristine, setPristine] = useState(true);

  function applyTemplate(id: string, lang: Lang) {
    const template = templates.find((t) => t.id === id);
    if (!template) return;
    if (
      !pristine &&
      body.trim() !== '' &&
      !window.confirm('Replace what you have written with this template?')
    ) {
      return;
    }
    setTemplateId(id);
    setSubject(template[lang].subject);
    setBody(template[lang].body);
    setPristine(true);
  }

  return (
    <ActionForm
      action={replyToEnquiry}
      className="space-y-4"
      onSuccess={() => {
        setTemplateId('');
        setBody('');
        setPristine(true);
      }}
    >
      <input type="hidden" name="enquiry_id" value={enquiryId} />
      <div className="flex flex-wrap items-end gap-3">
        <Field id="reply-template" label="Template" className="min-w-[14rem] flex-1">
          <NativeSelect
            id="reply-template"
            value={templateId}
            onChange={(event) => {
              if (event.target.value) applyTemplate(event.target.value, language);
              else setTemplateId('');
            }}
          >
            <option value="">Write from scratch</option>
            {templates.map((template) => (
              <option key={template.id} value={template.id}>
                {template.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <div
          role="group"
          aria-label="Reply language"
          className="inline-flex rounded-md border border-input p-0.5"
        >
          {(['en', 'hi'] as const).map((lang) => (
            <button
              key={lang}
              type="button"
              aria-pressed={language === lang}
              onClick={() => {
                setLanguage(lang);
                if (templateId) applyTemplate(templateId, lang);
              }}
              className={cn(
                'h-10 rounded px-3.5 text-sm font-semibold',
                language === lang ? 'bg-ink text-paper' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {lang === 'en' ? 'English' : 'हिन्दी'}
            </button>
          ))}
        </div>
      </div>

      <Field id="reply-subject" label="Subject" required>
        <Input
          id="reply-subject"
          name="subject"
          value={subject}
          onChange={(event) => setSubject(event.target.value)}
          maxLength={150}
          required
        />
        <FieldError name="subject" />
      </Field>
      <Field id="reply-body" label="Message" required hint="Plain text. Line breaks are kept in the e-mail.">
        <Textarea
          id="reply-body"
          name="body"
          value={body}
          onChange={(event) => {
            setBody(event.target.value);
            setPristine(false);
          }}
          rows={10}
          maxLength={5000}
          required
          lang={language}
        />
        <FieldError name="body" />
      </Field>
      <FormError />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          Sends from your business address to <span className="font-medium text-foreground">{to}</span> and
          marks the enquiry as replied.
        </p>
        <SubmitButton>
          <Send aria-hidden="true" />
          Send e-mail
        </SubmitButton>
      </div>
    </ActionForm>
  );
}
