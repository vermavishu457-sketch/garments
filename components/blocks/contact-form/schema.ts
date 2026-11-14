import { z } from 'zod';
import { defineBlock } from '@/lib/pagebuilder/define';

export const contactFormSchema = z.object({
  eyebrow: z.string().default(''),
  title: z.string().default(''),
  intro: z.string().default(''),
  /** stored on the enquiry so the inbox can filter: general | bulk | custom | complaint | dealership | catalog */
  enquiryType: z.enum(['general', 'bulk', 'custom', 'complaint', 'dealership', 'catalog']).default('general'),
  /** extra fields for business leads */
  showBusinessFields: z.boolean().default(false),
  showContactDetails: z.boolean().default(true),
  submitLabel: z.string().default(''),
  successMessage: z.string().default(''),
  /** catalog lead capture: file (media URL) offered for download after the form is submitted */
  downloadUrl: z.string().default(''),
});
export type ContactFormProps = z.infer<typeof contactFormSchema>;

export const definition = defineBlock({
  type: 'contact-form',
  label: 'Contact / enquiry form',
  description:
    'Enquiry form saved to the admin inbox. Also used for dealership requests and catalog download (lead capture).',
  category: 'forms',
  thumb: 'form',
  schema: contactFormSchema,
  defaults: {
    eyebrow: 'Contact',
    title: 'Send us a message',
    enquiryType: 'general',
    showContactDetails: true,
  },
  fields: [
    { type: 'text', name: 'eyebrow', label: 'Eyebrow' },
    { type: 'text', name: 'title', label: 'Heading' },
    { type: 'textarea', name: 'intro', label: 'Intro' },
    {
      type: 'select',
      name: 'enquiryType',
      label: 'Enquiry type',
      options: [
        { value: 'general', label: 'General' },
        { value: 'bulk', label: 'Bulk order' },
        { value: 'custom', label: 'Custom / private label' },
        { value: 'complaint', label: 'Complaint' },
        { value: 'dealership', label: 'Dealership' },
        { value: 'catalog', label: 'Catalog download' },
      ],
    },
    { type: 'boolean', name: 'showBusinessFields', label: 'Ask for business name, city and GST number' },
    {
      type: 'boolean',
      name: 'showContactDetails',
      label: 'Show phone, WhatsApp, e-mail and address beside the form',
    },
    { type: 'text', name: 'submitLabel', label: 'Button label' },
    { type: 'textarea', name: 'successMessage', label: 'Message after sending' },
    {
      type: 'url',
      name: 'downloadUrl',
      label: 'File to download after sending (catalog PDF)',
      showIf: { field: 'enquiryType', in: ['catalog'] },
    },
  ],
  animations: ['none', 'fade-up'],
  defaultAnimation: 'fade-up',
});
