'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { NativeSelect } from '@/components/ui/input';
import { toast } from '@/components/ui/toaster';
import type { StaffOption } from '@/lib/admin/enquiries';
import { assignEnquiry } from '@/lib/admin/enquiries-actions';

/** Assign on change. Optimistic: the select shows the new owner at once and rolls back if the server refuses. */
export function AssignSelect({
  enquiryId,
  assignedTo,
  staff,
}: {
  enquiryId: string;
  assignedTo: string | null;
  staff: StaffOption[];
}) {
  const router = useRouter();
  const [value, setValue] = useState(assignedTo ?? '');
  const [pending, startTransition] = useTransition();

  function onChange(next: string) {
    const previous = value;
    setValue(next);
    startTransition(async () => {
      const result = await assignEnquiry(enquiryId, next || null).catch(() => null);
      if (result?.ok) {
        if (result.message) toast.success(result.message);
        router.refresh();
      } else {
        setValue(previous);
        toast.error(result?.error ?? 'Could not assign. Please try again.');
      }
    });
  }

  return (
    <NativeSelect
      aria-label="Assigned to"
      value={value}
      disabled={pending}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">Unassigned</option>
      {staff.map((member) => (
        <option key={member.id} value={member.id}>
          {member.name}
        </option>
      ))}
    </NativeSelect>
  );
}
