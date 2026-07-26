'use client';

import { useActionState, useEffect, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { Plus } from 'lucide-react';
import { Modal } from '@/components/modal';
import { Button, Callout, Field, Input, Select } from '@/components/ui';
import {
  OUTFLOW_TYPES,
  TRANSACTION_TYPE_LABELS,
  TRANSACTION_TYPE_VALUES,
  type TransactionType,
} from '@/lib/enums';
import { createTransaction, type TransactionFormState } from './actions';

const CATEGORY_SUGGESTIONS = [
  'Inventory',
  'Supplies',
  'Shipping',
  'Subscriptions',
  'Mileage',
  'Equipment',
  'Fees',
  'Revenue',
];

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="primary" disabled={pending}>
      {pending ? 'Saving…' : 'Add entry'}
    </Button>
  );
}

export function NewTransactionForm() {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<TransactionType>('EXPENSE');
  const [state, formAction] = useActionState<TransactionFormState, FormData>(
    createTransaction,
    {},
  );

  useEffect(() => {
    if (state.ok) setOpen(false);
  }, [state.ok]);

  const isOutflow = OUTFLOW_TYPES.includes(type);

  return (
    <>
      <Button variant="primary" onClick={() => setOpen(true)}>
        <Plus className="size-4" />
        Add entry
      </Button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Add a transaction"
        description="For anything that isn't already captured by a sale — supplies, subscriptions, mileage."
      >
        <form action={formAction} className="space-y-4">
          {state.error ? <Callout tone="critical">{state.error}</Callout> : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Date" htmlFor="txn-date">
              <Input
                id="txn-date"
                name="date"
                type="date"
                required
                defaultValue={new Date().toISOString().slice(0, 10)}
              />
            </Field>

            <Field label="Type" htmlFor="txn-type">
              <Select
                id="txn-type"
                name="type"
                value={type}
                onChange={(e) => setType(e.target.value as TransactionType)}
              >
                {TRANSACTION_TYPE_VALUES.map((t) => (
                  <option key={t} value={t}>
                    {TRANSACTION_TYPE_LABELS[t]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <Field
            label="Amount"
            htmlFor="txn-amount"
            hint={
              isOutflow
                ? 'Enter a positive number — this type is recorded as money out.'
                : 'Recorded as money in.'
            }
          >
            <Input
              id="txn-amount"
              name="amount"
              type="number"
              step="0.01"
              min="0.01"
              required
              placeholder="0.00"
              className="tnum"
            />
          </Field>

          <Field label="Description" htmlFor="txn-description">
            <Input
              id="txn-description"
              name="description"
              required
              maxLength={200}
              placeholder="Poly mailers, 100ct"
            />
          </Field>

          <Field label="Category" htmlFor="txn-category" hint="Optional, but it makes tax time shorter.">
            <Input
              id="txn-category"
              name="category"
              list="txn-categories"
              maxLength={60}
              placeholder="Supplies"
            />
            <datalist id="txn-categories">
              {CATEGORY_SUGGESTIONS.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <SubmitButton />
          </div>
        </form>
      </Modal>
    </>
  );
}
