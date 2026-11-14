'use client';

import dynamic from 'next/dynamic';

/** Own chunk: only pages that contain an enquiry form download it (still server-rendered there). */
export const EnquiryFormLazy = dynamic(() => import('./EnquiryForm').then((mod) => mod.EnquiryForm));
