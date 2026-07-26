'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import { CheckCircle2 } from 'lucide-react';
import { Button, Callout, Field, Input } from '@/components/ui';
import { SETTING_KEYS } from '@/lib/setting-keys';
import { saveSettings, type SettingsFormState } from './actions';

function SaveButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="primary" disabled={pending}>
      {pending ? 'Saving…' : 'Save settings'}
    </Button>
  );
}

export function SettingsForm({
  values,
}: {
  values: Partial<Record<string, string>>;
}) {
  const [state, formAction] = useActionState<SettingsFormState, FormData>(saveSettings, {});

  return (
    <form action={formAction} className="space-y-4 p-5">
      {state.error ? <Callout tone="critical">{state.error}</Callout> : null}
      {state.saved ? (
        <Callout tone="accent" icon={<CheckCircle2 className="size-4" />}>
          Settings saved.
        </Callout>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field
          label="eBay shipping policy ID"
          htmlFor="fulfillment"
          hint="From Account settings → Business policies on eBay."
        >
          <Input
            id="fulfillment"
            name={SETTING_KEYS.ebayFulfillmentPolicyId}
            defaultValue={values[SETTING_KEYS.ebayFulfillmentPolicyId] ?? ''}
            placeholder="6••••••••••"
          />
        </Field>

        <Field label="eBay payment policy ID" htmlFor="payment">
          <Input
            id="payment"
            name={SETTING_KEYS.ebayPaymentPolicyId}
            defaultValue={values[SETTING_KEYS.ebayPaymentPolicyId] ?? ''}
            placeholder="6••••••••••"
          />
        </Field>

        <Field label="eBay return policy ID" htmlFor="returns">
          <Input
            id="returns"
            name={SETTING_KEYS.ebayReturnPolicyId}
            defaultValue={values[SETTING_KEYS.ebayReturnPolicyId] ?? ''}
            placeholder="6••••••••••"
          />
        </Field>

        <Field
          label="eBay inventory location key"
          htmlFor="location"
          hint="The merchantLocationKey you created on eBay."
        >
          <Input
            id="location"
            name={SETTING_KEYS.ebayMerchantLocationKey}
            defaultValue={values[SETTING_KEYS.ebayMerchantLocationKey] ?? ''}
            placeholder="home-warehouse"
          />
        </Field>

        <Field label="Ship-from ZIP" htmlFor="zip" hint="Used for shipping estimates.">
          <Input
            id="zip"
            name={SETTING_KEYS.defaultShipFromPostalCode}
            defaultValue={values[SETTING_KEYS.defaultShipFromPostalCode] ?? ''}
            maxLength={16}
            placeholder="97202"
          />
        </Field>

        <Field label="Business name" htmlFor="business">
          <Input
            id="business"
            name={SETTING_KEYS.businessName}
            defaultValue={values[SETTING_KEYS.businessName] ?? ''}
            maxLength={120}
          />
        </Field>
      </div>

      <SaveButton />
    </form>
  );
}
