import { ActionForm, FieldError, SubmitButton } from '@/components/forms/ActionForm';
import { Panel } from '@/components/admin/ui';
import { Textarea } from '@/components/ui/input';
import { addInternalNoteAction } from '@/lib/admin/orders-actions';
import type { NoteEntity, NoteView } from '@/lib/admin/orders';
import { formatDate } from '@/lib/utils';

/** Staff-only notes (table `internal_notes`, never visible to the customer). */
export function InternalNotes({
  entityType,
  entityId,
  notes,
}: {
  entityType: NoteEntity;
  entityId: string;
  notes: NoteView[];
}) {
  return (
    <Panel title="Internal notes" description="Only staff can see these.">
      <ActionForm action={addInternalNoteAction} resetOnSuccess className="space-y-2">
        <input type="hidden" name="entity_type" value={entityType} />
        <input type="hidden" name="entity_id" value={entityId} />
        <Textarea
          name="body"
          aria-label="New internal note"
          placeholder="Add a note for the team…"
          className="min-h-[72px]"
        />
        <FieldError name="body" />
        <SubmitButton size="sm" variant="secondary">
          Add note
        </SubmitButton>
      </ActionForm>
      {notes.length > 0 ? (
        <ul className="mt-4 space-y-3 border-t border-border pt-4">
          {notes.map((note) => (
            <li key={note.id} className="text-sm">
              <p className="whitespace-pre-wrap break-words">{note.body}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {note.author} · {formatDate(note.created_at, 'en', 'datetime')}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
    </Panel>
  );
}
