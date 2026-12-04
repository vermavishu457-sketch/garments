'use client';

/**
 * Screen wrappers: `<kind>.create`, `<kind>.alter` {id}, `<kind>.display` {id}
 * for every accounting master form.
 *
 * Create params (optional): { name?: string, defaults?: Record<string, unknown> }.
 * After a creation is accepted the form clears for the next master (TallyPrime).
 */
import { useMemo, useState, type ComponentType } from 'react';
import { useNav, useStoreVersion, useTally } from '../../core/app';
import type { ScreenProps } from '../../core/screens';
import type { MasterForm, MasterHost, MasterMode } from './common';
import { KIND_LABEL, type AccountingMasterKind } from './logic';

interface CreateParams {
  name?: string;
  defaults?: Record<string, unknown>;
}

function CreateScreen({ Form, params }: { Form: MasterForm; params: CreateParams }) {
  const nav = useNav();
  const [round, setRound] = useState(0);
  const host = useMemo<MasterHost>(
    () => ({
      mode: 'create',
      dialog: false,
      done: () => setRound((n) => n + 1),
      quit: () => nav.pop(),
    }),
    [nav],
  );
  return (
    <Form
      key={round}
      host={host}
      initialName={round === 0 ? params.name : undefined}
      defaults={round === 0 ? params.defaults : undefined}
    />
  );
}

function RecordScreen({
  Form,
  kind,
  mode,
  id,
}: {
  Form: MasterForm;
  kind: AccountingMasterKind;
  mode: Exclude<MasterMode, 'create'>;
  id: string;
}) {
  const app = useTally();
  const nav = useNav();
  useStoreVersion();
  const host = useMemo<MasterHost>(
    () => ({ mode, dialog: false, done: () => nav.pop(), quit: () => nav.pop() }),
    [mode, nav],
  );
  const record = app.store.get(id);
  if (!record || record.kind !== kind) {
    return (
      <div className="t-missing" data-testid="t-master-missing">
        <p>This {KIND_LABEL[kind].one.toLowerCase()} no longer exists.</p>
        <p className="t-muted">Press Esc to go back.</p>
      </div>
    );
  }
  return <Form key={id} host={host} id={id} />;
}

export interface KindScreens {
  create: ComponentType<ScreenProps<CreateParams>>;
  alter: ComponentType<ScreenProps<{ id: string }>>;
  display: ComponentType<ScreenProps<{ id: string }>>;
}

export function makeKindScreens(kind: AccountingMasterKind, Form: MasterForm): KindScreens {
  function Create({ params }: ScreenProps<CreateParams>) {
    return <CreateScreen Form={Form} params={params ?? {}} />;
  }
  function Alter({ params }: ScreenProps<{ id: string }>) {
    return <RecordScreen Form={Form} kind={kind} mode="alter" id={params.id} />;
  }
  function Display({ params }: ScreenProps<{ id: string }>) {
    return <RecordScreen Form={Form} kind={kind} mode="display" id={params.id} />;
  }
  Create.displayName = `${kind}.create`;
  Alter.displayName = `${kind}.alter`;
  Display.displayName = `${kind}.display`;
  return { create: Create, alter: Alter, display: Display };
}
