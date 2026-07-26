'use client';

import { useActionState, useEffect, useMemo, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { Receipt } from 'lucide-react';
import { Modal } from '@/components/modal';
import { Button, Callout, Field, Input, Select } from '@/components/ui';
import { MARKETPLACE_LABELS, MARKETPLACE_VALUES, type Marketplace } from '@/lib/enums';
import { computeSaleMoney, estimateFees, formatMoney, formatPercent } from '@/lib/money';
import { recordSale, type SaleFormState } from './sale-actions';

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="primary" disabled={pending}>
      {pending ? 'Saving…' : 'Record sale'}
    </Button>
  );
}

export function RecordSaleForm({
  itemId,
  costBasis,
  defaultPrice,
  remaining,
  listedOn,
}: {
  itemId: string;
  costBasis: number;
  defaultPrice: number;
  remaining: number;
  listedOn: Marketplace[];
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction] = useActionState<SaleFormState, FormData>(recordSale, {});

  const [marketplace, setMarketplace] = useState<Marketplace>(listedOn[0] ?? 'EBAY');
  const [salePrice, setSalePrice] = useState(defaultPrice > 0 ? String(defaultPrice) : '');
  const [shippingCharged, setShippingCharged] = useState('0');
  const [shippingCost, setShippingCost] = useState('0');

  // Fee fields start from the marketplace's standard rates and stay editable —
  // the payout report is the truth, this is just a head start.
  const [fees, setFees] = useState({ marketplaceFees: '0', paymentFees: '0' });
  const [feesTouched, setFeesTouched] = useState(false);

  const gross = (Number(salePrice) || 0) + (Number(shippingCharged) || 0);

  useEffect(() => {
    if (feesTouched) return;
    const est = estimateFees(marketplace, gross);
    setFees({
      marketplaceFees: est.marketplaceFees.toFixed(2),
      paymentFees: est.paymentFees.toFixed(2),
    });
  }, [marketplace, gross, feesTouched]);

  useEffect(() => {
    if (state.ok) setOpen(false);
  }, [state.ok]);

  const preview = useMemo(
    () =>
      computeSaleMoney({
        salePrice: Number(salePrice) || 0,
        shippingCharged: Number(shippingCharged) || 0,
        marketplaceFees: Number(fees.marketplaceFees) || 0,
        paymentFees: Number(fees.paymentFees) || 0,
        shippingCost: Number(shippingCost) || 0,
        costBasis,
      }),
    [salePrice, shippingCharged, fees, shippingCost, costBasis],
  );

  return (
    <>
      <Button variant="primary" onClick={() => setOpen(true)} disabled={remaining <= 0}>
        <Receipt className="size-4" />
        {remaining <= 0 ? 'Sold out' : 'Record sale'}
      </Button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Record a sale"
        description="Fee estimates are pre-filled. Overwrite them with the real numbers from your payout report when you have them."
      >
        <form action={formAction} className="space-y-4">
          <input type="hidden" name="itemId" value={itemId} />
          {state.error ? <Callout tone="critical">{state.error}</Callout> : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Marketplace" htmlFor="sale-marketplace">
              <Select
                id="sale-marketplace"
                name="marketplace"
                value={marketplace}
                onChange={(e) => setMarketplace(e.target.value as Marketplace)}
              >
                {MARKETPLACE_VALUES.map((m) => (
                  <option key={m} value={m}>
                    {MARKETPLACE_LABELS[m]}
                    {listedOn.includes(m) ? ' — listed' : ''}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Sold on" htmlFor="sale-date">
              <Input
                id="sale-date"
                name="soldAt"
                type="date"
                required
                defaultValue={new Date().toISOString().slice(0, 10)}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="Sale price" htmlFor="sale-price">
              <Input
                id="sale-price"
                name="salePrice"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={salePrice}
                onChange={(e) => setSalePrice(e.target.value)}
                className="tnum"
              />
            </Field>
            <Field label="Shipping charged" htmlFor="sale-ship-charged">
              <Input
                id="sale-ship-charged"
                name="shippingCharged"
                type="number"
                step="0.01"
                min="0"
                value={shippingCharged}
                onChange={(e) => setShippingCharged(e.target.value)}
                className="tnum"
              />
            </Field>
            <Field label="Quantity" htmlFor="sale-qty" hint={`${remaining} in stock`}>
              <Input
                id="sale-qty"
                name="quantity"
                type="number"
                min="1"
                max={remaining}
                defaultValue="1"
                className="tnum"
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="Marketplace fees" htmlFor="sale-fees">
              <Input
                id="sale-fees"
                name="marketplaceFees"
                type="number"
                step="0.01"
                min="0"
                value={fees.marketplaceFees}
                onChange={(e) => {
                  setFeesTouched(true);
                  setFees((f) => ({ ...f, marketplaceFees: e.target.value }));
                }}
                className="tnum"
              />
            </Field>
            <Field label="Payment fees" htmlFor="sale-payfees">
              <Input
                id="sale-payfees"
                name="paymentFees"
                type="number"
                step="0.01"
                min="0"
                value={fees.paymentFees}
                onChange={(e) => {
                  setFeesTouched(true);
                  setFees((f) => ({ ...f, paymentFees: e.target.value }));
                }}
                className="tnum"
              />
            </Field>
            <Field label="Postage paid" htmlFor="sale-ship-cost">
              <Input
                id="sale-ship-cost"
                name="shippingCost"
                type="number"
                step="0.01"
                min="0"
                value={shippingCost}
                onChange={(e) => setShippingCost(e.target.value)}
                className="tnum"
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Order number" htmlFor="sale-order" hint="Optional.">
              <Input id="sale-order" name="orderNumber" maxLength={60} />
            </Field>
            <Field label="Buyer location" htmlFor="sale-buyer" hint="Optional.">
              <Input id="sale-buyer" name="buyerLocation" maxLength={120} />
            </Field>
          </div>

          <div className="rounded-lg border border-line bg-sunken p-4">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-4">
              <div>
                <dt className="text-xs text-ink-muted">Gross</dt>
                <dd className="tnum">{formatMoney(preview.gross)}</dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Cost of goods</dt>
                <dd className="tnum">−{formatMoney(costBasis)}</dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Profit</dt>
                <dd
                  className={
                    preview.profit >= 0
                      ? 'font-medium text-good-text tnum'
                      : 'font-medium text-critical-text tnum'
                  }
                >
                  {formatMoney(preview.profit)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Margin</dt>
                <dd className="tnum">{formatPercent(preview.margin)}</dd>
              </div>
            </dl>
          </div>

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
